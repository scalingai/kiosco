import "server-only";

import { and, between, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  cobrosMp,
  compras,
  comprasPagos,
  consignacionMovimientos,
  gastos,
  proveedores,
  socios,
} from "@/db/schema";
import { diasDeCaja } from "@/lib/bitacora";
import { comisionesDelPeriodo, pagosHechos } from "@/lib/cobros";
import type { CobroLeido } from "@/lib/conciliacion";
import { leerConciliacionDia, type ConciliacionDia, type VentaCruzada } from "@/lib/conciliacion-dia";
import {
  clasificarSalidas,
  esDeAppGenda,
  progresoAlquiler,
  cicloAlquiler,
  sumarDias,
  type ProgresoAlquiler,
  type Registro,
  type SalidaClasificada,
} from "@/lib/mp-cuenta-cuentas";
import { hoy, jornadaDe, limitesDeJornada, type Rango } from "@/lib/periodo";
import type { FilaVenta } from "@/lib/ventas";

export type DiaDeCuenta = { dia: string; entro: number; salio: number };

export type CuentaMp = {
  /** hasta qué día se miró (nunca el futuro) */
  hasta: string;
  entroCentavos: number;
  /** lo que salió según lo cargado + lo que salió de verdad y nadie cargó */
  salioCentavos: number;
  /** de lo que salió, lo que no está cargado en ningún lado */
  sinExplicarCentavos: number;
  comisionesCentavos: number;
  netoCentavos: number;
  dias: DiaDeCuenta[];
  salidas: SalidaClasificada[];
  /** null si el período no incluye hoy: el alquiler es del ciclo en curso */
  alquiler: (ProgresoAlquiler & { incompleto: boolean }) | null;
  cobrosSinVenta: CobroLeido[];
  posibles: Map<string, FilaVenta>;
  appgenda: { cantidad: number; totalCentavos: number; cobros: { mpId: string; cuando: Date; montoCentavos: number; descripcion: string | null; marcado: boolean }[] };
  /** la conciliación de siempre, de los últimos días mirados */
  ventana: { desde: string; hasta: string; pareadas: ConciliacionDia["pareadas"]; ventasSinCobro: VentaCruzada[] };
  /** sucursales conectadas a Mercado Pago */
  conectadas: number;
  errores: string[];
  avisos: string[];
};

const VENTANA_DIAS = 7;

function diasDe(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let d = desde; d <= hasta && dias.length < 62; d = sumarDias(d, 1)) dias.push(d);
  return dias;
}

/**
 * Todo lo de «Tu cuenta de Mercado Pago» para un período. Sólo lee.
 *
 * De dónde sale cada cosa:
 * - Entró / Salió / gráfico: la bitácora de la caja (`diasDeCaja`), columna
 *   Mercado Pago: lo que el kiosco tiene cargado. A lo que salió se le suma lo
 *   que Mercado Pago dice que salió y nadie cargó («sin explicar»).
 * - Comisiones: `comisionesDelPeriodo`.
 * - Salidas: `pagosHechos` (pagos y transferencias a bancos), cruzadas por monto
 *   y fecha con compras y gastos pagados por MP.
 * - Para revisar (cobros sin venta, conciliación): sólo los últimos 7 días del
 *   período; un mes entero de cobros pasa el tope de la búsqueda de MP.
 * - Un período sin tope («todo») mira lo vivo de MP sólo los últimos 31 días.
 */
export async function leerCuentaMp(rango: Rango): Promise<CuentaMp> {
  const db = await getDb();
  const hoyDia = hoy();
  const hasta = rango.hasta && rango.hasta < hoyDia ? rango.hasta : hoyDia;
  const desdeLibros = rango.desde;
  const desde = desdeLibros ?? sumarDias(hasta, -30);

  const ciclo = cicloAlquiler(hoyDia);
  const conAlquiler = rango.esActual && hasta === hoyDia;
  // Lo vivo de MP (31 días como mucho: es el tope del reporte).
  const vivoDesde = (() => {
    const d = conAlquiler && ciclo.desde < desde ? ciclo.desde : desde;
    const tope = sumarDias(hasta, -30);
    return d < tope ? tope : d;
  })();

  const errores: string[] = [];
  const avisos: string[] = [];

  // La ventana de revisión: últimos días del período.
  const ventanaDesde = (() => {
    const d = sumarDias(hasta, -(VENTANA_DIAS - 1));
    return d < desde ? desde : d;
  })();

  const [libros, comisiones, vivas, conciliaciones, registros, appgendaGuardados] = await Promise.all([
    diasDeCaja(desdeLibros, hasta),
    comisionesDelPeriodo({ desde: desdeLibros ?? "2020-01-01", hasta }).catch(() => null),
    pagosHechos({ desde: vivoDesde, hasta }).catch((e) => {
      errores.push(`No pude leer las salidas de Mercado Pago: ${e instanceof Error ? e.message : "error"}`);
      return [];
    }),
    Promise.all(
      diasDe(ventanaDesde, hasta).map((dia) =>
        leerConciliacionDia({ periodo: "dia", fecha: dia, desde: dia, hasta: dia, titulo: dia, esActual: false }),
      ),
    ),
    registrosPagadosPorMp(sumarDias(vivoDesde, -2), sumarDias(hasta, 2)),
    db
      .select({
        mpId: cobrosMp.mpId,
        cuando: cobrosMp.fechaEn,
        montoCentavos: cobrosMp.montoCentavos,
        descripcion: cobrosMp.descripcion,
        marcado: sql<boolean>`${cobrosMp.ignoradoEn} is not null`,
      })
      .from(cobrosMp)
      .where(
        and(
          eq(cobrosMp.estado, "approved"),
          gte(cobrosMp.fechaEn, limitesDeJornada(desde).desde),
          lte(cobrosMp.fechaEn, limitesDeJornada(hasta).hasta),
          or(eq(cobrosMp.tipo, "recurring_payment"), sql`${cobrosMp.descripcion} ilike 'appgenda%'`),
        ),
      ),
  ]);

  // ── Lo cargado en la caja, columna Mercado Pago
  const porDia = new Map<string, DiaDeCuenta>();
  const dia = (d: string) => {
    let x = porDia.get(d);
    if (!x) porDia.set(d, (x = { dia: d, entro: 0, salio: 0 }));
    return x;
  };
  let entro = 0;
  let salio = 0;
  for (const l of libros) {
    const e = l.entroPorMedio.mercadopago;
    const s = l.salioPorMedio.mercadopago;
    entro += e;
    salio += s;
    dia(l.fecha).entro += e;
    dia(l.fecha).salio += s;
  }

  // ── Lo que Mercado Pago dice que salió
  const { salidas: todas, reservas, avisos: avisosMp } = clasificarSalidas(vivas, registros);
  avisos.push(...avisosMp);
  const salidas = todas.filter((s) => s.dia >= desde && s.dia <= hasta);
  const sinExplicar = salidas.filter((s) => s.clase === "sin_explicar");
  const sinExplicarCentavos = sinExplicar.reduce((t, s) => t + s.montoCentavos, 0);
  for (const s of sinExplicar) dia(jornadaDe(new Date(s.cuando))).salio += s.montoCentavos;
  salio += sinExplicarCentavos;

  const comisionesCentavos = comisiones?.comisionCentavos ?? 0;

  // ── Alquiler. SUPUESTO: lo que va a la reserva son las filas del reporte de
  // liberaciones que NO son `payout` ni están en la búsqueda de pagos (pases
  // cuenta → reserva). No hay forma cierta de distinguir un pase de ida de uno
  // de vuelta (sacar la plata de la reserva), así que se suma todo lo del ciclo
  // (desde el último 5) y, si el alquiler se pagó de la reserva, el ciclo nuevo
  // arranca de cero porque empieza el día 5.
  const alquiler = conAlquiler
    ? {
        ...progresoAlquiler({
          separadoCentavos: reservas.filter((r) => r.dia >= ciclo.desde).reduce((t, r) => t + r.montoCentavos, 0),
          hoy: hoyDia,
        }),
        // Sin el reporte, lo separado puede estar de menos.
        incompleto: avisos.length > 0 || errores.length > 0 || vivoDesde > ciclo.desde,
      }
    : null;

  // ── La conciliación de los últimos días
  const cobrosSinVentaTodos = new Map<string, CobroLeido>();
  const posibles = new Map<string, FilaVenta>();
  const pareadas: ConciliacionDia["pareadas"] = [];
  const ventasSinCobro: VentaCruzada[] = [];
  const appgenda = new Map<string, CuentaMp["appgenda"]["cobros"][number]>();
  for (const a of appgendaGuardados) appgenda.set(a.mpId, { ...a, descripcion: a.descripcion });
  let conectadas = 0;
  for (const c of conciliaciones) {
    conectadas = Math.max(conectadas, c.conectadas);
    errores.push(...c.errores);
    pareadas.push(...c.pareadas);
    ventasSinCobro.push(...c.ventasSinCobro);
    for (const x of c.cobrosSinVenta) cobrosSinVentaTodos.set(x.mpId, x);
    for (const [k, v] of c.posibles) posibles.set(k, v);
    for (const x of c.noSonVenta) {
      if (esDeAppGenda(x) && !appgenda.has(x.mpId)) {
        appgenda.set(x.mpId, { mpId: x.mpId, cuando: x.fechaEn, montoCentavos: x.montoCentavos, descripcion: x.descripcion, marcado: true });
      }
    }
  }
  const cobrosSinVenta: CobroLeido[] = [];
  for (const x of cobrosSinVentaTodos.values()) {
    if (esDeAppGenda(x)) {
      appgenda.set(x.mpId, { mpId: x.mpId, cuando: x.fechaEn, montoCentavos: x.montoCentavos, descripcion: x.descripcion, marcado: false });
    } else cobrosSinVenta.push(x);
  }
  cobrosSinVenta.sort((a, b) => b.fechaEn.getTime() - a.fechaEn.getTime());
  const cobrosAppgenda = [...appgenda.values()].sort((a, b) => b.cuando.getTime() - a.cuando.getTime());

  return {
    hasta,
    entroCentavos: entro,
    salioCentavos: salio,
    sinExplicarCentavos,
    comisionesCentavos,
    netoCentavos: entro - salio - comisionesCentavos,
    dias: [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
    salidas,
    alquiler,
    cobrosSinVenta,
    posibles,
    appgenda: {
      cantidad: cobrosAppgenda.length,
      totalCentavos: cobrosAppgenda.reduce((t, a) => t + a.montoCentavos, 0),
      cobros: cobrosAppgenda,
    },
    ventana: { desde: ventanaDesde, hasta, pareadas, ventasSinCobro },
    conectadas,
    errores: [...new Set(errores)],
    avisos: [...new Set(avisos)],
  };
}

/**
 * Compras, gastos, retiros y pagos de consignación cargados como pagados por
 * Mercado Pago entre dos fechas: lo que explica una salida de la cuenta.
 */
async function registrosPagadosPorMp(desde: string, hasta: string): Promise<Registro[]> {
  const db = await getDb();
  const medioCompra = sql<string>`coalesce(${comprasPagos.medio}, ${compras.medio})`;
  const [dc, dg, dk] = await Promise.all([
    db
      .select({
        id: compras.id,
        proveedor: proveedores.nombre,
        fecha: sql<string>`${compras.pagadoEn}`,
        monto: sql<number>`coalesce(${comprasPagos.importeCentavos}, ${compras.montoCentavos})`,
      })
      .from(compras)
      .innerJoin(proveedores, eq(proveedores.id, compras.proveedorId))
      .leftJoin(comprasPagos, eq(comprasPagos.compraId, compras.id))
      .where(
        and(
          isNull(compras.anuladoEn),
          isNotNull(compras.pagadoEn),
          between(compras.pagadoEn, desde, hasta),
          sql`${medioCompra} = 'mercadopago'`,
        ),
      ),
    db
      .select({
        id: gastos.id,
        categoria: gastos.categoria,
        descripcion: gastos.descripcion,
        socio: socios.nombre,
        fecha: gastos.fecha,
        monto: gastos.montoCentavos,
      })
      .from(gastos)
      .leftJoin(socios, eq(socios.id, gastos.socioId))
      .where(and(isNull(gastos.anuladoEn), eq(gastos.medio, "mercadopago"), between(gastos.fecha, desde, hasta))),
    db
      .select({ id: consignacionMovimientos.id, fecha: consignacionMovimientos.fecha, monto: consignacionMovimientos.montoCentavos })
      .from(consignacionMovimientos)
      .where(
        and(
          eq(consignacionMovimientos.tipo, "pago"),
          eq(consignacionMovimientos.medio, "mercadopago"),
          isNull(consignacionMovimientos.anuladoEn),
          between(consignacionMovimientos.fecha, desde, hasta),
        ),
      ),
  ]);
  const registros: Registro[] = [];
  for (const c of dc) registros.push({ id: `c:${c.id}`, clase: "compra", etiqueta: c.proveedor, fecha: c.fecha, montoCentavos: Number(c.monto) });
  for (const g of dg) {
    const retiro = g.categoria === "retiro";
    registros.push({
      id: `g:${g.id}`,
      clase: retiro ? "retiro" : "gasto",
      etiqueta: retiro ? (g.socio ?? "socio") : `${g.categoria}${g.descripcion ? ` · ${g.descripcion}` : ""}`,
      fecha: g.fecha,
      montoCentavos: g.monto,
    });
  }
  for (const k of dk) {
    if (k.monto) registros.push({ id: `k:${k.id}`, clase: "consignacion", etiqueta: "consignación", fecha: k.fecha, montoCentavos: k.monto });
  }
  return registros;
}
