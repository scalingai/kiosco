import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cobrosMp, sucursales, ventas } from "@/db/schema";
import { QUIENES, avisarAlAsistente } from "@/lib/asistente";
import { itemsNuevosDeConciliacion, textoDeAviso } from "@/lib/aviso-conciliacion";
import { avisarA, type AvisoAMandar } from "@/lib/avisos";
import { anotarEnPantalla } from "@/lib/avisos-en-pantalla";
import { intentarCobrarTransferencia, ventasEsperandoTransferencia } from "@/lib/cobros";
import { leerPagoMp, type CobroLeido } from "@/lib/conciliacion";
import { buscarPagosRecientes } from "@/lib/mercadopago";
import { jornadaDe } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";

/**
 * El vigía de la plata (Agus, 08/12): cada 20 segundos, desde el reloj de
 * `instrumentation.ts`,
 *
 * 1. cobra las transferencias que quedaron esperando con la pantalla del
 *    mostrador cerrada —mismo criterio que el mostrador, monto exacto y hora
 *    (`intentarCobrarTransferencia`)—;
 * 2. avisa al celular de P y de D cada cobro que entra a Mercado Pago (QR,
 *    transferencia, tarjeta), diciendo si ya tiene su venta;
 * 3. avisa cada venta nueva, con lo que va del día;
 * 4. hace la Factura C de cada cobro que ya tiene su venta, si la facturación
 *    electrónica está prendida (`src/lib/arca/facturacion.ts`).
 *
 * Lo ya avisado se recuerda EN MEMORIA y no en una tabla: al arrancar, la
 * primera vuelta sólo toma nota de lo que ya había, sin avisar. Lo peor que
 * pasa en un reinicio es que no se avise lo que entró en ese minuto; con una
 * tabla, lo peor sería una migración más para algo que no es un dato del
 * negocio. Lo que no cruzó solo se lo avisa al asistente (`avisarConciliacion`).
 */

/** Cuánto para atrás se mira en cada vuelta. */
const VENTANA_MS = 2 * 60 * 60_000;
/** Las transferencias que esperan, hasta cuándo se siguen buscando. */
const ESPERA_MAXIMA_MS = 24 * 60 * 60_000;

/** Cada cuánto, como mucho, se mira la conciliación del día para avisar al asistente. */
const INTERVALO_CONCILIACION_MS = 5 * 60_000;

type Estado = {
  /** cuándo se miró por última vez la conciliación (ver `avisarConciliacion`) */
  conciliadoEn: number;
  /** claves ya avisadas al asistente (`cobro:`, `venta:`, `cruzada:`) */
  avisadosAlAsistente: Set<string>;
  arrancado: boolean;
  corriendo: boolean;
  cobros: Map<string, number>;
  ventas: Map<string, number>;
};

function estado(): Estado {
  const g = globalThis as unknown as { __vigiaCobros?: Estado };
  g.__vigiaCobros ??= { conciliadoEn: 0, avisadosAlAsistente: new Set(), arrancado: false, corriendo: false, cobros: new Map(), ventas: new Map() };
  return g.__vigiaCobros;
}

function podar(vistos: Map<string, number>, ahora: number) {
  for (const [id, cuando] of vistos) if (ahora - cuando > VENTANA_MS * 2) vistos.delete(id);
}

/** La jornada del kiosco (corta a las 6), sin depender del TZ del servidor. */
const diaArgentino = jornadaDe;

function horaArgentina(momento: Date): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
  }).format(momento);
}

/** Cómo se dice el cobro: QR, transferencia, tarjeta o, si no se sabe, MP. */
export function comoEntro(c: Pick<CobroLeido, "tipo" | "medio" | "referenciaExterna">): string {
  // El método va antes que la referencia: el posnet también trae referencia
  // externa y su débito salía como «QR».
  if (c.tipo === "money_transfer" || c.tipo === "account_fund" || c.medio === "cvu") {
    return "transferencia";
  }
  if (c.medio?.includes("card") || c.medio?.startsWith("deb") || c.medio === "visa" || c.medio === "master") {
    return c.tipo === "pos_payment" ? "posnet" : "tarjeta";
  }
  if (c.referenciaExterna) return "QR";
  if (c.medio === "account_money") return "transferencia";
  return "Mercado Pago";
}

const MEDIO: Record<string, string> = {
  efectivo: "efectivo",
  mercadopago: "Mercado Pago",
  banco: "banco",
};

async function avisarATodos(aviso: AvisoAMandar) {
  // También como cartelito adentro de la app abierta en la compu.
  anotarEnPantalla(aviso);
  for (const q of QUIENES) {
    await avisarA(q, aviso).catch((e) => console.error("[vigía] aviso fallido:", e));
  }
}

/** Una vuelta del vigía. Nunca tira: lo que falla se anota y sigue. */
export async function vueltaDelVigia(): Promise<void> {
  const e = estado();
  if (e.corriendo) return;
  e.corriendo = true;
  try {
    await vuelta(e);
  } catch (error) {
    console.error("[vigía] vuelta fallida:", error);
  }
  try {
    // 4. Factura C de cada cobro con venta, si la facturación está prendida.
    const { facturarPendientes } = await import("@/lib/arca/facturacion");
    await facturarPendientes();
  } catch (error) {
    console.error("[vigía] no pude facturar:", error);
  }
  try {
    await avisarConciliacion(e);
  } catch (error) {
    console.error("[vigía] no pude avisar la conciliación:", error);
  } finally {
    e.corriendo = false;
  }
}

/**
 * Le avisa al asistente de P lo que la conciliación del día no pudo resolver
 * sola (cobros sin venta, ventas MP sin cobro de más de 30 min, cruzadas que
 * no se vincularon), así él no tiene que mirarla por reloj. Como mucho cada
 * 5 minutos, porque leer la conciliación le pregunta a Mercado Pago. Un solo
 * mensaje por tanda, y cada ítem se avisa una vez.
 *
 * Las claves avisadas viven EN MEMORIA del proceso (hay una sola réplica):
 * si el server se reinicia se vuelve a avisar, como mucho una vez, lo que siga
 * sin resolver. Está bien: mejor repetir una vez que guardar esto en una tabla.
 * Sin KIOSCO_AGENTS_SECRETO no se hace ni la consulta.
 */
async function avisarConciliacion(e: Estado) {
  if (!process.env.KIOSCO_AGENTS_SECRETO?.trim()) return;
  const ahora = Date.now();
  if (ahora - e.conciliadoEn < INTERVALO_CONCILIACION_MS) return;
  e.conciliadoEn = ahora;
  const { resumenConciliacion } = await import("@/lib/conciliacion-dia");
  const nuevos = itemsNuevosDeConciliacion(await resumenConciliacion(), e.avisadosAlAsistente, new Date(ahora));
  if (nuevos.length === 0) return;
  if (await avisarAlAsistente(textoDeAviso(nuevos), "vigía")) {
    for (const i of nuevos) e.avisadosAlAsistente.add(i.clave);
  }
}

async function vuelta(e: Estado) {
  const ahora = Date.now();
  const desde = new Date(ahora - VENTANA_MS);
  const primera = !e.arrancado;
  const db = await getDb();

  // 1. Las transferencias que esperan. Se cobran antes de mirar los cobros,
  //    así el aviso del cobro ya puede decir «con su venta».
  for (const v of await ventasEsperandoTransferencia(new Date(ahora - ESPERA_MAXIMA_MS))) {
    try {
      await intentarCobrarTransferencia(v.id);
    } catch (error) {
      console.error("[vigía] no pude revisar la transferencia:", error);
    }
  }

  // 2. Lo que entró a Mercado Pago.
  const conectadas = await db
    .select({ id: sucursales.id })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));
  const porId = new Map<string, CobroLeido>();
  for (const s of conectadas) {
    try {
      for (const crudo of await buscarPagosRecientes(s.id, desde)) {
        const c = leerPagoMp(crudo);
        if (c && c.estado === "approved" && c.montoCentavos > 0) porId.set(c.mpId, c);
      }
    } catch (error) {
      console.error("[vigía] Mercado Pago no respondió:", error);
    }
  }
  const nuevos = [...porId.values()]
    .filter((c) => !e.cobros.has(c.mpId))
    .sort((a, b) => a.fechaEn.getTime() - b.fechaEn.getTime());
  for (const c of nuevos) e.cobros.set(c.mpId, ahora);

  // Las ventas nuevas (las que esperan un cobro, recién cuando se cobran).
  const recientes = await db
    .select({ id: ventas.id, monto: ventas.montoCentavos, medio: ventas.medio })
    .from(ventas)
    .where(and(gte(ventas.creadoEn, desde), isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)))
    .orderBy(ventas.creadoEn);
  const nuevas = recientes.filter((v) => !e.ventas.has(v.id));
  for (const v of nuevas) e.ventas.set(v.id, ahora);

  // 2b. Vincular solo cada cobro con su venta cuando cruzan por monto exacto y
  //     hora (Agus, 14/12): la venta marcada «Mercado Pago» en el mostrador y
  //     la transferencia que entró. Antes lo hacía el asistente cada 30 min, a
  //     mano; ahora sale en la misma vuelta, así el aviso ya dice «con su
  //     venta» y la planilla muestra «Cobrada · MP ✓». Sólo cuando apareció
  //     algo nuevo: leer la conciliación del día le pregunta a Mercado Pago.
  //     Lo dudoso (efectivo con una transferencia del mismo monto, cobros sin
  //     venta) no se toca: eso lo sigue preguntando el asistente.
  if (nuevos.length || nuevas.some((v) => v.medio === "mercadopago")) {
    try {
      const { asociarCruzadasDelPeriodo } = await import("@/lib/conciliacion-dia");
      const hoy = diaArgentino(new Date(ahora));
      const r = await asociarCruzadasDelPeriodo(hoy, hoy);
      for (const f of r.fallas) console.error("[vigía] no pude vincular", f.mpId, "con", f.ventaId, f.error);
    } catch (error) {
      console.error("[vigía] no pude vincular cobros:", error);
    }
  }

  if (!primera && nuevos.length) {
    const conVenta = new Set(
      (
        await db
          .select({ mpId: cobrosMp.mpId })
          .from(cobrosMp)
          .where(and(inArray(cobrosMp.mpId, nuevos.map((c) => c.mpId)), isNotNull(cobrosMp.ventaId)))
      ).map((f) => f.mpId),
    );
    for (const c of nuevos) {
      const quien = c.pagadorNombre ? ` de ${c.pagadorNombre}` : "";
      await avisarATodos({
        titulo: `Entró ${formatearCentavos(c.montoCentavos)} por ${comoEntro(c)}`,
        texto: `${horaArgentina(c.fechaEn)}${quien}. ${
          conVenta.has(c.mpId) ? "Ya quedó con su venta." : "Todavía sin venta: lo reviso."
        }`,
        url: "/ventas/conciliacion",
        etiqueta: `cobro-${c.mpId}`,
      });
    }
  }

  // 3. Las ventas nuevas: avisarlas.
  if (!primera && nuevas.length) {
    const hoy = diaArgentino(new Date(ahora));
    const [dia] = await db
      .select({
        total: sql<string>`coalesce(sum(${ventas.montoCentavos}), 0)`,
        cuantas: sql<string>`count(*)`,
      })
      .from(ventas)
      .where(and(eq(ventas.fecha, hoy), isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)));
    const cuantas = Number(dia?.cuantas ?? 0);
    const suma = nuevas.reduce((t, v) => t + v.monto, 0);
    const titulo =
      nuevas.length === 1
        ? `Venta ${formatearCentavos(suma)} · ${MEDIO[nuevas[0].medio] ?? nuevas[0].medio}`
        : `${nuevas.length} ventas · ${formatearCentavos(suma)}`;
    await avisarATodos({
      titulo,
      texto: `Hoy van ${formatearCentavos(Number(dia?.total ?? 0))} en ${cuantas} ${
        cuantas === 1 ? "venta" : "ventas"
      }.`,
      url: "/ventas",
      // Se reemplazan: en la pantalla queda la última con el total del día.
      etiqueta: "ventas",
    });
  }

  podar(e.cobros, ahora);
  podar(e.ventas, ahora);
  e.arrancado = true;
}
