import "server-only";

import { and, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cobrosMp, sucursales } from "@/db/schema";
import {
  conciliarDia,
  leerPagoMp,
  type CobroLeido,
  type Conciliacion,
} from "@/lib/conciliacion";
import { buscarPagosEntre } from "@/lib/mercadopago";
import { jornadaDe, limitesDeJornada, type Rango } from "@/lib/periodo";
import { listarVentas, type FilaVenta } from "@/lib/ventas";

export type VentaCruzada = FilaVenta & { montoCentavos: number };

export type ConciliacionDia = Conciliacion<VentaCruzada> & {
  /**
   * Para cada cobro sin venta, la venta EN EFECTIVO del mismo monto más
   * cercana (±15 min): casi siempre es una transferencia que se cargó como
   * efectivo. Es una sospecha para que la mire una persona, no se corrige sola.
   */
  posibles: Map<string, FilaVenta>;
  /**
   * Cobros marcados «no es venta» (un pase de caja, plata de un socio, un
   * reintegro): entraron a la cuenta pero no se cruzan con ventas, no se
   * preguntan y no se facturan.
   */
  noSonVenta: (CobroLeido & { motivo: string | null })[];
  entroCentavos: number;
  cargadoCentavos: number;
  /** sucursales que no se pudieron leer, con el motivo */
  errores: string[];
  conectadas: number;
};

/**
 * Las ventas del día cobradas por Mercado Pago o banco, contra lo que de
 * verdad entró a las cuentas de Mercado Pago conectadas. Sólo lee: no da por
 * cobrada ninguna venta ni toca `cobros_mp`.
 */
export async function leerConciliacionDia(rango: Rango): Promise<ConciliacionDia> {
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id, nombre: sucursales.nombre })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));

  // La jornada entera: de las 6:00 a las 5:59 del día siguiente (lo de la
  // madrugada es del día que se abrió).
  const { desde, hasta } = limitesDeJornada(rango.fecha);

  const errores: string[] = [];
  const porId = new Map<string, CobroLeido>();
  await Promise.all(
    conectadas.map(async (s) => {
      try {
        for (const crudo of await buscarPagosEntre(s.id, desde, hasta)) {
          const cobro = leerPagoMp(crudo);
          // Dos sucursales con la misma cuenta devuelven los mismos pagos.
          if (cobro) porId.set(cobro.mpId, cobro);
        }
      } catch (e) {
        errores.push(`${s.nombre}: ${e instanceof Error ? e.message : "no respondió"}`);
      }
    }),
  );
  const leidos = [...porId.values()];
  // Los que alguien ya dijo que no son venta quedan afuera del cruce: si no,
  // un pase de $5.000 se pegaría a la primera venta de $5.000 que aparezca.
  const ignorados = new Map<string, string | null>();
  if (leidos.length) {
    const filas = await db
      .select({ mpId: cobrosMp.mpId, motivo: cobrosMp.motivo })
      .from(cobrosMp)
      .where(and(inArray(cobrosMp.mpId, leidos.map((c) => c.mpId)), isNotNull(cobrosMp.ignoradoEn)));
    for (const f of filas) ignorados.set(f.mpId, f.motivo);
  }
  const cobros = leidos.filter((c) => !ignorados.has(c.mpId));
  const noSonVenta = leidos
    .filter((c) => ignorados.has(c.mpId))
    .map((c) => ({ ...c, motivo: ignorados.get(c.mpId) ?? null }));

  const todas = await listarVentas(rango);
  const ventas: VentaCruzada[] = todas
    .filter((v) => !v.anulada && !v.pendiente)
    .map((v) => ({
      ...v,
      montoCentavos: (v.porMedio.mercadopago ?? 0) + (v.porMedio.banco ?? 0),
    }))
    .filter((v) => v.montoCentavos > 0);

  const vinculos = new Map<string, string>();
  if (ventas.length) {
    const filas = await db
      .select()
      .from(cobrosMp)
      .where(inArray(cobrosMp.ventaId, ventas.map((v) => v.id)));
    for (const f of filas) {
      if (!f.ventaId) continue;
      vinculos.set(f.ventaId, f.mpId);
      // La búsqueda de Mercado Pago se come los del posnet de a ratos (22/12:
      // un débito y una prepaga, aprobados y ya vinculados, salían «sin
      // cobro»). Si ya lo vimos entrar y quedó guardado, cuenta. Si la búsqueda
      // SÍ lo trae —por ejemplo devuelto—, manda lo que dice ahora.
      if (porId.has(f.mpId) || f.ignoradoEn) continue;
      const guardado: CobroLeido = {
        mpId: f.mpId,
        fechaEn: f.fechaEn,
        montoCentavos: f.montoCentavos,
        netoCentavos: f.netoCentavos,
        tipo: f.tipo,
        medio: f.medio,
        estado: f.estado,
        pagadorNombre: f.pagadorNombre,
        pagadorDocumento: f.pagadorDocumento,
        descripcion: f.descripcion,
        referenciaExterna: f.referenciaExterna,
      };
      leidos.push(guardado);
      cobros.push(guardado);
    }
  }

  const resultado = conciliarDia(ventas, cobros, vinculos);

  const efectivo = todas.filter(
    (v) =>
      !v.anulada &&
      !v.pendiente &&
      Object.keys(v.porMedio).length === 1 &&
      (v.porMedio.efectivo ?? 0) === v.totalCentavos,
  );
  const posibles = new Map<string, FilaVenta>();
  const tomadas = new Set<string>();
  for (const c of [...resultado.cobrosSinVenta].sort((a, b) => a.fechaEn.getTime() - b.fechaEn.getTime())) {
    let mejor: FilaVenta | null = null;
    let distancia = Infinity;
    for (const v of efectivo) {
      if (tomadas.has(v.id) || v.totalCentavos !== c.montoCentavos) continue;
      const d = Math.abs(v.cuando.getTime() - c.fechaEn.getTime());
      if (d <= 15 * 60_000 && d < distancia) {
        mejor = v;
        distancia = d;
      }
    }
    if (mejor) {
      tomadas.add(mejor.id);
      posibles.set(c.mpId, mejor);
    }
  }

  return {
    ...resultado,
    posibles,
    noSonVenta,
    entroCentavos: leidos
      .filter((c) => c.estado === "approved" && c.montoCentavos > 0)
      .reduce((t, c) => t + c.montoCentavos, 0),
    cargadoCentavos: ventas.reduce((t, v) => t + v.montoCentavos, 0),
    errores,
    conectadas: conectadas.length,
  };
}

/**
 * La conciliación de un día en JSON plano, para el asistente (`/api/carga`):
 * lo que no cruzó solo, para revisarlo y, si se valida, asociarlo con la
 * acción `asociarCobro` o cargarlo con `cargarVentaDesdeCobro`.
 */
export async function resumenConciliacion(fecha?: string) {
  const dia =
    fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)
      ? fecha
      : jornadaDe(new Date());
  const c = await leerConciliacionDia({
    periodo: "dia",
    fecha: dia,
    desde: dia,
    hasta: dia,
    titulo: dia,
    esActual: false,
  });
  const cobro = (x: CobroLeido) => ({
    mpId: x.mpId,
    cuando: x.fechaEn,
    montoCentavos: x.montoCentavos,
    tipo: x.tipo,
    medio: x.medio,
    pagador: x.pagadorNombre,
    esQr: !!x.referenciaExterna,
  });
  const venta = (v: FilaVenta) => ({
    id: v.id,
    cuando: v.cuando,
    totalCentavos: v.totalCentavos,
    porMedio: v.porMedio,
    detalle: v.detalle,
    pendiente: v.pendiente,
  });
  return {
    fecha: dia,
    conectadas: c.conectadas,
    errores: c.errores,
    entroCentavos: c.entroCentavos,
    cargadoCentavos: c.cargadoCentavos,
    pareadas: c.pareadas.length,
    /** cruzadas por monto y hora pero SIN vínculo guardado: se pueden asociar */
    cruzadasSinVinculo: c.pareadas
      .filter((p) => !p.porVinculo)
      .map((p) => ({ venta: venta(p.venta), cobro: cobro(p.cobro) })),
    cobrosSinVenta: c.cobrosSinVenta.map((x) => ({
      ...cobro(x),
      /** venta EN EFECTIVO del mismo monto a ±15 min: sospecha, no certeza */
      posibleEnEfectivo: c.posibles.has(x.mpId) ? venta(c.posibles.get(x.mpId)!) : null,
    })),
    ventasSinCobro: c.ventasSinCobro.map(venta),
    /** los marcados «no es venta», con el motivo: ya no se preguntan */
    noSonVenta: c.noSonVenta.map((x) => ({ ...cobro(x), motivo: x.motivo })),
  };
}

function diasEntre(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let d = new Date(`${desde}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d = new Date(d.getTime() + 86_400_000)) {
    dias.push(d.toISOString().slice(0, 10));
  }
  return dias.slice(0, 62);
}

function hoyAr(): string {
  return jornadaDe(new Date());
}

function rangoDia(dia: string): Rango {
  return { periodo: "dia", fecha: dia, desde: dia, hasta: dia, titulo: dia, esActual: false };
}

/**
 * Antes de facturar para atrás: cuántos cobros de Mercado Pago son ventas, día
 * por día. Sólo lee.
 *
 * - `conVenta`: el cobro ya está vinculado a su venta → sale factura.
 * - `cruzadasSinVinculo`: cruza por monto y hora con una venta pero nunca se
 *   guardó el vínculo (los primeros días no se guardaba) → sale factura si se
 *   asocian (`asociarCruzadasDelPeriodo`).
 * - `sinVenta`: entró plata que no es de ninguna venta → NO se factura.
 * - `ventasSinCobro`: ventas cargadas como MP sin cobro que cruce → tampoco,
 *   hasta que se aclare.
 */
export async function previaFacturacion(desde: string, hasta?: string) {
  const fin = hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta) ? hasta : hoyAr();
  const suma = () => ({ cantidad: 0, centavos: 0 });
  const total = { conVenta: suma(), cruzadasSinVinculo: suma(), sinVenta: suma(), ventasSinCobro: suma() };
  const dias = [];
  const errores: string[] = [];
  for (const dia of diasEntre(desde, fin)) {
    const c = await leerConciliacionDia(rangoDia(dia));
    errores.push(...c.errores.map((e) => `${dia}: ${e}`));
    const fila = { dia, conVenta: suma(), cruzadasSinVinculo: suma(), sinVenta: suma(), ventasSinCobro: suma() };
    for (const p of c.pareadas) {
      const k = p.porVinculo ? "conVenta" : "cruzadasSinVinculo";
      fila[k].cantidad++;
      fila[k].centavos += p.cobro.montoCentavos;
    }
    for (const x of c.cobrosSinVenta) {
      fila.sinVenta.cantidad++;
      fila.sinVenta.centavos += x.montoCentavos;
    }
    for (const v of c.ventasSinCobro) {
      fila.ventasSinCobro.cantidad++;
      fila.ventasSinCobro.centavos += v.montoCentavos;
    }
    for (const k of ["conVenta", "cruzadasSinVinculo", "sinVenta", "ventasSinCobro"] as const) {
      total[k].cantidad += fila[k].cantidad;
      total[k].centavos += fila[k].centavos;
    }
    dias.push(fila);
  }
  return { desde, hasta: fin, total, dias, errores };
}

/**
 * Guarda el vínculo de las cruzadas por monto y hora de un período (las que
 * `previaFacturacion` cuenta como `cruzadasSinVinculo`). Cada una es un par
 * único: el cruce no repite ni cobro ni venta. Lo que falla se informa y sigue.
 */
export async function asociarCruzadasDelPeriodo(desde: string, hasta?: string) {
  const { asociarCobroConVenta } = await import("@/lib/cobros");
  const fin = hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta) ? hasta : hoyAr();
  let asociadas = 0;
  const fallas: { dia: string; mpId: string; ventaId: string; error: string }[] = [];
  for (const dia of diasEntre(desde, fin)) {
    const c = await leerConciliacionDia(rangoDia(dia));
    for (const p of c.pareadas.filter((x) => !x.porVinculo)) {
      try {
        await asociarCobroConVenta(p.cobro.mpId, p.venta.id);
        asociadas++;
      } catch (e) {
        fallas.push({ dia, mpId: p.cobro.mpId, ventaId: p.venta.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return { asociadas, fallas };
}
