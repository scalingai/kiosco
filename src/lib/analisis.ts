import "server-only";

import { and, gte, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { categorias, productos, ventas, ventasItems, ventasPagos } from "@/db/schema";
import { MEDIOS, type MedioPago } from "@/lib/negocio";
import { correrPeriodo, resolverRango, type Rango } from "@/lib/periodo";
import { listarStock, type FilaStock } from "@/lib/stock";

/**
 * Las cuentas de la solapa «Análisis» de Ventas.
 *
 * Todo sale de consultas agregadas, nunca de sumar filas dibujadas, y todo
 * cuenta sólo lo COBRADO: una venta anulada o esperando el QR no es plata.
 *
 * La ganancia sale del costo CONGELADO en cada renglón al vender
 * (`ventas_items.costo_unitario_centavos`), no del costo de hoy: si no, cada
 * cambio de precio reescribiría la historia. Y lo que no tiene costo no suma
 * como cero ni como ganancia entera: se dice sobre qué parte está calculada.
 */

/** La hora del kiosco. La base guarda UTC; el mostrador vive en Argentina. */
const ZONA = "America/Argentina/Buenos_Aires";

/** Seis horas: el corte de la jornada (`CORTE_JORNADA_HORAS` en periodo.ts). */
const CORTE_SQL = sql.raw("interval '6 hours'");

function condicion(rango: Rango) {
  return and(
    isNull(ventas.anuladoEn),
    isNull(ventas.pendienteEn),
    rango.desde ? gte(ventas.fecha, rango.desde) : undefined,
    rango.hasta ? lte(ventas.fecha, rango.hasta) : undefined,
  );
}

/**
 * El período de antes, del mismo largo: la semana pasada, el mes pasado. Un
 * día se compara con el MISMO día de la semana anterior (un sábado con otro
 * sábado), no con el de ayer: un lunes y un sábado no se parecen.
 */
export function rangoAnterior(rango: Rango): Rango | null {
  if (rango.periodo === "dia") {
    const f = new Date(Date.parse(`${rango.fecha}T12:00:00Z`) - 7 * 86_400_000);
    return resolverRango("dia", f.toISOString().slice(0, 10));
  }
  const fecha = correrPeriodo(rango.periodo, rango.fecha, -1);
  return fecha ? resolverRango(rango.periodo, fecha) : null;
}

/* ── Resumen ─────────────────────────────────────────────────────────────── */

export type Resumen = {
  ventas: number;
  cobradoCentavos: number;
  /** lo vendido en renglones con costo conocido, a precio de venta */
  conCostoCentavos: number;
  /** lo que costó eso mismo */
  costoCentavos: number;
  porMedio: Record<MedioPago, number>;
};

export async function resumen(rango: Rango): Promise<Resumen> {
  const db = await getDb();
  const [totales, items, pagos, sinReparto] = await Promise.all([
    db
      .select({
        ventas: sql<string>`count(*)`,
        cobrado: sql<string>`coalesce(sum(${ventas.montoCentavos}), 0)`,
      })
      .from(ventas)
      .where(condicion(rango)),
    db
      .select({
        conCosto: sql<string>`coalesce(sum(${ventasItems.precioUnitarioCentavos} * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null), 0)`,
        costo: sql<string>`coalesce(sum(${ventasItems.costoUnitarioCentavos} * ${ventasItems.cantidad}), 0)`,
      })
      .from(ventasItems)
      .innerJoin(ventas, sql`${ventas.id} = ${ventasItems.ventaId}`)
      .where(condicion(rango)),
    // Las que se cobraron repartidas: una fila por medio.
    db
      .select({
        medio: ventasPagos.medio,
        total: sql<string>`sum(${ventasPagos.importeCentavos})`,
      })
      .from(ventasPagos)
      .innerJoin(ventas, sql`${ventas.id} = ${ventasPagos.ventaId}`)
      .where(condicion(rango))
      .groupBy(ventasPagos.medio),
    // Las viejas, sin filas de pago: todo el total fue por su único medio.
    db
      .select({
        medio: ventas.medio,
        total: sql<string>`sum(${ventas.montoCentavos})`,
      })
      .from(ventas)
      .where(
        and(
          condicion(rango),
          sql`not exists (select 1 from ${ventasPagos} where ${ventasPagos.ventaId} = ${ventas.id})`,
        ),
      )
      .groupBy(ventas.medio),
  ]);

  const porMedio = Object.fromEntries(MEDIOS.map((m) => [m, 0])) as Record<
    MedioPago,
    number
  >;
  for (const fila of [...pagos, ...sinReparto]) {
    porMedio[fila.medio] += Number(fila.total);
  }

  return {
    ventas: Number(totales[0]?.ventas ?? 0),
    cobradoCentavos: Number(totales[0]?.cobrado ?? 0),
    conCostoCentavos: Number(items[0]?.conCosto ?? 0),
    costoCentavos: Number(items[0]?.costo ?? 0),
    porMedio,
  };
}

/* ── Día por día ─────────────────────────────────────────────────────────── */

export type Dia = { fecha: string; ventas: number; cobradoCentavos: number };

export async function porDia(rango: Rango): Promise<Dia[]> {
  const db = await getDb();
  const filas = await db
    .select({
      fecha: ventas.fecha,
      ventas: sql<string>`count(*)`,
      cobrado: sql<string>`sum(${ventas.montoCentavos})`,
    })
    .from(ventas)
    .where(condicion(rango))
    .groupBy(ventas.fecha)
    .orderBy(ventas.fecha);
  return filas.map((f) => ({
    fecha: f.fecha,
    ventas: Number(f.ventas),
    cobradoCentavos: Number(f.cobrado),
  }));
}

/* ── Horas de movimiento ─────────────────────────────────────────────────── */

export type Celda = {
  /** 0 = lunes … 6 = domingo */
  dia: number;
  hora: number;
  ventas: number;
  cobradoCentavos: number;
};

/**
 * Cuántas ventas hubo en cada día de la semana × hora.
 *
 * Sólo las que tienen renglones, o sea las que pasaron por el mostrador. Una
 * venta cargada como total suelto ("vendí $40.000 en la mañana") tiene la
 * hora en que alguien la ANOTÓ, no la hora en que se vendió: meterla acá
 * pintaría un pico falso a la hora de cerrar la caja.
 */
export async function porHora(rango: Rango): Promise<Celda[]> {
  const db = await getDb();
  const local = sql`(${ventas.creadoEn} at time zone ${sql.raw(`'${ZONA}'`)})`;
  const filas = await db
    .select({
      // isodow: 1 = lunes … 7 = domingo. Del día de la JORNADA: lo vendido a
      // las 2:00 del sábado es del viernes.
      dia: sql<string>`extract(isodow from ${local} - ${CORTE_SQL})`,
      hora: sql<string>`extract(hour from ${local})`,
      ventas: sql<string>`count(*)`,
      cobrado: sql<string>`sum(${ventas.montoCentavos})`,
    })
    .from(ventas)
    .where(
      and(
        condicion(rango),
        sql`exists (select 1 from ${ventasItems} where ${ventasItems.ventaId} = ${ventas.id})`,
      ),
    )
    .groupBy(sql`1`, sql`2`);
  return filas.map((f) => ({
    dia: Number(f.dia) - 1,
    hora: Number(f.hora),
    ventas: Number(f.ventas),
    cobradoCentavos: Number(f.cobrado),
  }));
}

/* ── Productos ───────────────────────────────────────────────────────────── */

export type ProductoVendido = {
  clave: string;
  productoId: string | null;
  nombre: string;
  unidades: number;
  /** a precio de venta del renglón */
  vendidoCentavos: number;
  /** null cuando NINGÚN renglón de este producto tenía costo */
  gananciaCentavos: number | null;
  /** unidades del período anterior, para la tendencia */
  unidadesAntes: number | null;
  /** lo que costó lo vendido CON costo congelado (la base del «% arriba del costo») */
  costoCentavos: number;
  /** unidades de los renglones con costo */
  unidadesConCosto: number;
  /** el rubro chico del producto; «Sin rubro» si no tiene */
  rubro: string;
  /** cuánto hay ahora (calculado); null = no se sabe, nunca cero */
  hay: number | null;
};

export const SIN_RUBRO = "Sin rubro";

async function vendidos(rango: Rango) {
  const db = await getDb();
  // Por producto cuando lo hay; si no, por lo que se escribió en el renglón.
  const clave = sql<string>`coalesce(${ventasItems.productoId}::text, lower(trim(${ventasItems.descripcion})), 'sin nombre')`;
  return db
    .select({
      clave,
      productoId: ventasItems.productoId,
      nombre: sql<string>`coalesce(max(${productos.nombre}), max(${ventasItems.descripcion}), 'Sin nombre')`,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
      vendido: sql<string>`sum(${ventasItems.precioUnitarioCentavos} * ${ventasItems.cantidad})`,
      conCosto: sql<string>`count(*) filter (where ${ventasItems.costoUnitarioCentavos} is not null)`,
      costo: sql<string>`coalesce(sum(${ventasItems.costoUnitarioCentavos} * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null), 0)`,
      unidadesConCosto: sql<string>`coalesce(sum(${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null), 0)`,
      rubro: sql<string>`coalesce(max(${categorias.nombre}), ${SIN_RUBRO})`,
      ganancia: sql<string>`sum((${ventasItems.precioUnitarioCentavos} - ${ventasItems.costoUnitarioCentavos}) * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null)`,
    })
    .from(ventasItems)
    .innerJoin(ventas, sql`${ventas.id} = ${ventasItems.ventaId}`)
    .leftJoin(productos, sql`${productos.id} = ${ventasItems.productoId}`)
    .leftJoin(categorias, sql`${categorias.id} = ${productos.categoriaId}`)
    .where(condicion(rango))
    .groupBy(clave, ventasItems.productoId);
}

export async function productosVendidos(
  rango: Rango,
  /** el stock ya leído, para no armarlo dos veces en la misma pantalla */
  yaLeido?: Promise<FilaStock[]>,
): Promise<ProductoVendido[]> {
  const anterior = rangoAnterior(rango);
  const [ahora, antes, stock] = await Promise.all([
    vendidos(rango),
    anterior ? vendidos(anterior) : Promise.resolve(null),
    yaLeido ?? listarStock(),
  ]);
  const hayDe = new Map(stock.map((f) => [f.id, f.hay]));
  const previas = new Map(antes?.map((f) => [f.clave, Number(f.unidades)]));
  return ahora
    .map((f) => ({
      clave: f.clave,
      productoId: f.productoId,
      nombre: f.nombre,
      unidades: Number(f.unidades),
      vendidoCentavos: Number(f.vendido),
      gananciaCentavos: Number(f.conCosto) > 0 ? Number(f.ganancia) : null,
      unidadesAntes: antes ? (previas.get(f.clave) ?? 0) : null,
      costoCentavos: Number(f.costo),
      unidadesConCosto: Number(f.unidadesConCosto),
      rubro: f.rubro,
      hay: f.productoId ? (hayDe.get(f.productoId) ?? null) : null,
    }))
    .sort((a, b) => b.vendidoCentavos - a.vendidoCentavos);
}

/* ── Por rubro ───────────────────────────────────────────────────────────── */

export type RubroVendido = {
  rubro: string;
  unidades: number;
  vendidoCentavos: number;
  /** null cuando NINGÚN renglón del rubro tenía costo */
  gananciaCentavos: number | null;
  /** lo que costó lo vendido con costo congelado */
  costoCentavos: number;
};

/** Una fila por rubro, de una consulta agregada propia (no suma filas dibujadas). */
export async function ventasPorRubro(rango: Rango): Promise<RubroVendido[]> {
  const db = await getDb();
  const rubro = sql<string>`coalesce(${categorias.nombre}, ${SIN_RUBRO})`;
  const filas = await db
    .select({
      rubro,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
      vendido: sql<string>`sum(${ventasItems.precioUnitarioCentavos} * ${ventasItems.cantidad})`,
      conCosto: sql<string>`count(*) filter (where ${ventasItems.costoUnitarioCentavos} is not null)`,
      costo: sql<string>`coalesce(sum(${ventasItems.costoUnitarioCentavos} * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null), 0)`,
      ganancia: sql<string>`sum((${ventasItems.precioUnitarioCentavos} - ${ventasItems.costoUnitarioCentavos}) * ${ventasItems.cantidad}) filter (where ${ventasItems.costoUnitarioCentavos} is not null)`,
    })
    .from(ventasItems)
    .innerJoin(ventas, sql`${ventas.id} = ${ventasItems.ventaId}`)
    .leftJoin(productos, sql`${productos.id} = ${ventasItems.productoId}`)
    .leftJoin(categorias, sql`${categorias.id} = ${productos.categoriaId}`)
    .where(condicion(rango))
    .groupBy(sql`1`);
  return filas
    .map((f) => ({
      rubro: f.rubro,
      unidades: Number(f.unidades),
      vendidoCentavos: Number(f.vendido),
      gananciaCentavos: Number(f.conCosto) > 0 ? Number(f.ganancia) : null,
      costoCentavos: Number(f.costo),
    }))
    .sort((a, b) => b.vendidoCentavos - a.vendidoCentavos);
}

/* ── Plata dormida ───────────────────────────────────────────────────────── */

export type Dormido = {
  id: string;
  nombre: string;
  rubro: string;
  hay: number;
  /** el costo de referencia de UNA unidad; null si no se sabe */
  costoCentavos: number | null;
  /** hay × costo; null si no hay costo (no suma como cero) */
  paradaCentavos: number | null;
};

/**
 * Productos activos con stock que no se vendieron en los últimos `dias` días.
 * El stock se calcula (`listarStock`); los fraccionados no tienen stock propio
 * (es el del origen) y quedan afuera para no contar dos veces. Ordenado por
 * plata parada; los que no tienen costo, al final.
 */
export async function plataDormida(hoyIso: string, dias = 14, yaLeido?: Promise<FilaStock[]>): Promise<Dormido[]> {
  const db = await getDb();
  const desde = new Date(Date.parse(`${hoyIso}T12:00:00Z`) - (dias - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const [stock, vendidosRecien] = await Promise.all([
    yaLeido ?? listarStock(),
    db
      .selectDistinct({ productoId: ventasItems.productoId })
      .from(ventasItems)
      .innerJoin(ventas, sql`${ventas.id} = ${ventasItems.ventaId}`)
      .where(
        and(isNull(ventas.anuladoEn), isNull(ventas.pendienteEn), gte(ventas.fecha, desde)),
      ),
  ]);
  const vendidos = new Set(vendidosRecien.map((v) => v.productoId));
  return stock
    .filter((f) => !f.fraccion && f.hay != null && f.hay > 0 && !vendidos.has(f.id))
    .map((f) => ({
      id: f.id,
      nombre: f.nombre,
      rubro: f.subcategoria ?? f.categoria ?? SIN_RUBRO,
      hay: f.hay!,
      costoCentavos: f.costoRealCentavos,
      paradaCentavos:
        f.costoRealCentavos != null ? Math.round(f.hay! * f.costoRealCentavos) : null,
    }))
    .sort((a, b) => (b.paradaCentavos ?? -1) - (a.paradaCentavos ?? -1));
}

/* ── Demanda ─────────────────────────────────────────────────────────────── */

export type Demanda = {
  productoId: string;
  nombre: string;
  /** unidades por semana, promedio de las últimas cuatro */
  porSemana: number;
  /** las cuatro semanas, de la más vieja a la más nueva */
  semanas: number[];
  /** en cuántos días distintos se vendió: menos de 4 es «pocos datos» */
  diasConVenta: number;
  falta: boolean;
};

/**
 * Lo que se viene vendiendo de cada producto, para saber cuánto reponer.
 *
 * Es un promedio de las últimas cuatro semanas y NADA más, a propósito. Con
 * la historia de un kiosco —meses, no años— un modelo más fino no predice
 * mejor: produce un número con más decimales y la misma incertidumbre, y lo
 * peor que puede hacer esta pantalla es parecer más segura de lo que es. Las
 * cuatro semanas van al lado para que se vea si viene subiendo o bajando, y lo
 * que se vendió en pocos días se marca como «pocos datos».
 *
 * Mira siempre las cuatro semanas que terminan HOY, no el período elegido
 * arriba: la pregunta es qué pedir ahora.
 */
export async function demanda(hoyIso: string): Promise<Demanda[]> {
  const db = await getDb();
  const hasta = hoyIso;
  const desde = new Date(Date.parse(`${hoyIso}T12:00:00Z`) - 27 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // 0 = la semana más vieja (días 0–6 desde `desde`) … 3 = la que termina hoy
  const semana = sql<string>`least(3, floor((${ventas.fecha} - ${desde}::date) / 7))`;
  const filas = await db
    .select({
      productoId: ventasItems.productoId,
      nombre: sql<string>`max(${productos.nombre})`,
      falta: sql<boolean>`bool_or(${productos.falta})`,
      semana,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
      dias: sql<string>`count(distinct ${ventas.fecha})`,
    })
    .from(ventasItems)
    .innerJoin(ventas, sql`${ventas.id} = ${ventasItems.ventaId}`)
    .innerJoin(productos, sql`${productos.id} = ${ventasItems.productoId}`)
    .where(
      and(
        isNull(ventas.anuladoEn),
        isNull(ventas.pendienteEn),
        gte(ventas.fecha, desde),
        lte(ventas.fecha, hasta),
      ),
    )
    // Por posición: la semana lleva la fecha como parámetro, y Postgres no
    // reconoce como la misma expresión dos copias con parámetros distintos.
    .groupBy(sql`1`, sql`4`);

  const porProducto = new Map<string, Demanda>();
  for (const f of filas) {
    if (!f.productoId) continue;
    const d = porProducto.get(f.productoId) ?? {
      productoId: f.productoId,
      nombre: f.nombre,
      porSemana: 0,
      semanas: [0, 0, 0, 0],
      diasConVenta: 0,
      falta: !!f.falta,
    };
    d.semanas[Number(f.semana)] += Number(f.unidades);
    d.diasConVenta += Number(f.dias);
    porProducto.set(f.productoId, d);
  }
  return [...porProducto.values()]
    .map((d) => ({
      ...d,
      porSemana: d.semanas.reduce((t, n) => t + n, 0) / 4,
    }))
    .sort((a, b) => b.porSemana - a.porSemana);
}
