import "server-only";

import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { productos, ventas, ventasItems } from "@/db/schema";
import type { Rango } from "@/lib/periodo";
import type { DiaVendido } from "@/lib/tablero-cuentas";

/**
 * Las consultas propias del Inicio; el resto sale de `analisis.ts`. Mismas
 * reglas: agregadas en la base, sólo lo cobrado, y la ganancia con el costo
 * congelado al vender (lo que no tiene costo no cuenta como ganancia).
 */

const ZONA = "America/Argentina/Buenos_Aires";

const cobradas = (desde: string | null, hasta: string | null) =>
  and(
    isNull(ventas.anuladoEn),
    isNull(ventas.pendienteEn),
    desde ? gte(ventas.fecha, desde) : undefined,
    hasta ? lte(ventas.fecha, hasta) : undefined,
  );

/** Lo cobrado en cada hora del reloj (24 lugares) de cada una de esas jornadas. */
export async function cobradoPorHora(fechas: string[]): Promise<Map<string, number[]>> {
  const db = await getDb();
  const filas = await db
    .select({
      fecha: ventas.fecha,
      hora: sql<string>`extract(hour from ${ventas.creadoEn} at time zone ${sql.raw(`'${ZONA}'`)})`,
      cobrado: sql<string>`sum(${ventas.montoCentavos})`,
    })
    .from(ventas)
    .where(and(cobradas(null, null), inArray(ventas.fecha, fechas)))
    .groupBy(sql`1`, sql`2`);
  const out = new Map(fechas.map((f) => [f, Array<number>(24).fill(0)]));
  for (const f of filas) out.get(f.fecha)![Number(f.hora)] += Number(f.cobrado);
  return out;
}

export type DiaConGanancia = DiaVendido & { gananciaCentavos: number };

/** Cada día con lo cobrado y lo que dejó lo que tenía costo. */
export async function diasConGanancia(desde: string, hasta: string): Promise<DiaConGanancia[]> {
  const db = await getDb();
  const [totales, ganancias] = await Promise.all([
    db
      .select({ fecha: ventas.fecha, ventas: sql<string>`count(*)`, cobrado: sql<string>`sum(${ventas.montoCentavos})` })
      .from(ventas)
      .where(cobradas(desde, hasta))
      .groupBy(ventas.fecha),
    db
      .select({
        fecha: ventas.fecha,
        ganancia: sql<string>`coalesce(sum((${ventasItems.precioUnitarioCentavos} - ${ventasItems.costoUnitarioCentavos}) * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null), 0)`,
      })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(cobradas(desde, hasta))
      .groupBy(ventas.fecha),
  ]);
  const de = new Map(ganancias.map((g) => [g.fecha, Number(g.ganancia)]));
  return totales.map((t) => ({
    fecha: t.fecha,
    ventas: Number(t.ventas),
    cobradoCentavos: Number(t.cobrado),
    gananciaCentavos: de.get(t.fecha) ?? 0,
  }));
}

export type Tramo = { etiqueta: string; ventas: number; cobradoCentavos: number };

const TRAMOS: [string, number][] = [
  ["Hasta $2.000", 200_000],
  ["$2.000 a $5.000", 500_000],
  ["$5.000 a $10.000", 1_000_000],
  ["$10.000 a $20.000", 2_000_000],
  ["Más de $20.000", Infinity],
];

/** De qué tamaño son las ventas. Sólo las de carrito: un total suelto no es UNA venta. */
export async function ventasPorTamano(rango: Rango): Promise<Tramo[]> {
  const db = await getDb();
  const topes = TRAMOS.slice(0, -1).map(([, tope]) => tope);
  const tramo = sql<string>`case ${sql.join(topes.map((t, i) => sql`when ${ventas.montoCentavos} <= ${sql.raw(String(t))} then ${sql.raw(String(i))}`), sql` `)} else ${sql.raw(String(topes.length))} end`;
  const filas = await db
    .select({ tramo, ventas: sql<string>`count(*)`, cobrado: sql<string>`sum(${ventas.montoCentavos})` })
    .from(ventas)
    .where(and(cobradas(rango.desde, rango.hasta), eq(ventas.totalDeclarado, false)))
    .groupBy(sql`1`);
  const de = new Map(filas.map((f) => [Number(f.tramo), f]));
  return TRAMOS.map(([etiqueta], i) => ({
    etiqueta,
    ventas: Number(de.get(i)?.ventas ?? 0),
    cobradoCentavos: Number(de.get(i)?.cobrado ?? 0),
  }));
}

export type Pareja = { a: string; b: string; veces: number };

/** Qué dos productos se llevan juntos más veces: de ahí salen los combos. */
export async function seLlevanJuntos(rango: Rango, cuantos = 8): Promise<Pareja[]> {
  const db = await getDb();
  const i1 = alias(ventasItems, "i1");
  const i2 = alias(ventasItems, "i2");
  const p1 = alias(productos, "p1");
  const p2 = alias(productos, "p2");
  const veces = sql<string>`count(distinct ${ventas.id})`;
  const filas = await db
    .select({ a: sql<string>`max(${p1.nombre})`, b: sql<string>`max(${p2.nombre})`, veces })
    .from(ventas)
    .innerJoin(i1, eq(i1.ventaId, ventas.id))
    // El menor id primero: así cada par aparece una vez y no de ida y vuelta.
    .innerJoin(i2, and(eq(i2.ventaId, ventas.id), sql`${i1.productoId} < ${i2.productoId}`))
    .innerJoin(p1, eq(p1.id, i1.productoId))
    .innerJoin(p2, eq(p2.id, i2.productoId))
    .where(cobradas(rango.desde, rango.hasta))
    .groupBy(i1.productoId, i2.productoId)
    .having(sql`count(distinct ${ventas.id}) >= 2`)
    .orderBy(sql`3 desc`)
    .limit(cuantos);
  return filas.map((f) => ({ a: f.a, b: f.b, veces: Number(f.veces) }));
}

/** Por qué hora de la jornada vamos: 0 = las 6 de la mañana, y cuánto pasó de esa hora (0 a 1). */
export function horaDeJornada(ahora = new Date()): { indice: number; avance: number } {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(ahora)
    .split(":")
    .map(Number);
  return { indice: (h - 6 + 24) % 24, avance: m / 60 };
}
