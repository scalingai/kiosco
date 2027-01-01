import "server-only";

import { and, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { gastos, productos, ventas, ventasItems } from "@/db/schema";
import { pagosHechos } from "@/lib/cobros";
import type { GastoCargado } from "@/lib/compromisos";
import { cicloAlquiler, clasificarSalidas } from "@/lib/mp-cuenta-cuentas";
import type { HoraDeVenta, UnidadesPorHora } from "@/lib/lotes-cuentas";

/** Las consultas de los lotes de gente y de lo que hay que pagar. Sólo leen; las cuentas están en `lotes-cuentas.ts` y `compromisos.ts`. */

const LOCAL = sql`(${ventas.creadoEn} at time zone 'America/Argentina/Buenos_Aires')`;
const hora = sql<string>`extract(hour from ${LOCAL})`;

const cobradas = (desde: string, hasta: string) =>
  and(
    isNull(ventas.anuladoEn),
    isNull(ventas.pendienteEn),
    gte(ventas.fecha, desde),
    lte(ventas.fecha, hasta),
    // Una venta cargada otro día no dice a qué hora vino esa gente.
    sql`(${LOCAL} - interval '6 hours')::date = ${ventas.fecha}`,
  );

/** Lo vendido y lo ganado en cada hora de cada jornada. */
export async function ventasPorFechaYHora(desde: string, hasta: string): Promise<HoraDeVenta[]> {
  const db = await getDb();
  const [totales, ganancias] = await Promise.all([
    db
      .select({ fecha: ventas.fecha, hora, ventas: sql<string>`count(*)`, cobrado: sql<string>`sum(${ventas.montoCentavos})` })
      .from(ventas)
      .where(cobradas(desde, hasta))
      .groupBy(sql`1`, sql`2`),
    db
      .select({ fecha: ventas.fecha, hora, ganancia: sql<string>`sum((${ventasItems.precioUnitarioCentavos} - ${ventasItems.costoUnitarioCentavos}) * ${ventasItems.cantidad})` })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(and(cobradas(desde, hasta), isNotNull(ventasItems.costoUnitarioCentavos)))
      .groupBy(sql`1`, sql`2`),
  ]);
  const de = new Map(ganancias.map((g) => [`${g.fecha} ${Number(g.hora)}`, Number(g.ganancia)]));
  return totales.map((t) => ({
    fecha: t.fecha,
    hora: Number(t.hora),
    ventas: Number(t.ventas),
    cobradoCentavos: Number(t.cobrado),
    gananciaCentavos: de.get(`${t.fecha} ${Number(t.hora)}`) ?? 0,
  }));
}

/** Las unidades de cada producto en cada hora de cada jornada: de ahí sale la demanda. */
export async function unidadesPorFechaYHora(desde: string, hasta: string): Promise<UnidadesPorHora[]> {
  const db = await getDb();
  const filas = await db
    .select({
      fecha: ventas.fecha,
      hora,
      productoId: productos.id,
      nombre: productos.nombre,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
    })
    .from(ventasItems)
    .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
    .innerJoin(productos, eq(productos.id, ventasItems.productoId))
    .where(cobradas(desde, hasta))
    .groupBy(sql`1`, sql`2`, productos.id, productos.nombre);
  return filas.map((f) => ({ ...f, hora: Number(f.hora), unidades: Number(f.unidades) }));
}

export async function gastosDesde(desde: string): Promise<GastoCargado[]> {
  const db = await getDb();
  return db
    .select({ fecha: gastos.fecha, categoria: gastos.categoria, descripcion: gastos.descripcion, montoCentavos: gastos.montoCentavos })
    .from(gastos)
    .where(and(isNull(gastos.anuladoEn), gte(gastos.fecha, desde)));
}

/** El pase diario ronda los $35.000. Uno enorme puede ser plata que se SACÓ de la reserva: no se suma a ciegas. */
const PASE_MAXIMO = 200_000_00;
const FRESCO_MS = 10 * 60_000;
let guardada: { vence: string; en: number; centavos: number } | null = null;

/**
 * Lo separado para el alquiler en la reserva de Mercado Pago, según los pases de
 * la cuenta desde el último 5. Es una estimación: MP no da el saldo de la reserva.
 * null = Mercado Pago no contestó. Se guarda diez minutos porque es lento.
 */
export async function reservaDelAlquiler(hoy: string): Promise<number | null> {
  const ciclo = cicloAlquiler(hoy);
  if (guardada?.vence === ciclo.vence && Date.now() - guardada.en < FRESCO_MS) return guardada.centavos;
  const vieja = guardada?.vence === ciclo.vence ? guardada.centavos : null;
  try {
    const { reservas, avisos } = clasificarSalidas(await pagosHechos({ desde: ciclo.desde, hasta: hoy }), []);
    if (avisos.length) return vieja;
    const centavos = reservas.filter((r) => r.montoCentavos <= PASE_MAXIMO).reduce((t, r) => t + r.montoCentavos, 0);
    guardada = { vence: ciclo.vence, en: Date.now(), centavos };
    return centavos;
  } catch {
    return vieja;
  }
}
