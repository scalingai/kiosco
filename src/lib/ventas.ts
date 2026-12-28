import { esRecargoPosnet } from "@/lib/carrito";
import "server-only";

import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  categorias,
  clientes,
  cobrosMp,
  movimientos,
  productos,
  ventas,
  ventasItems,
  ventasPagos,
} from "@/db/schema";
import { comisionDelCobro } from "@/lib/conciliacion";
import type { MedioPago } from "@/lib/negocio";
import type { Rango } from "@/lib/periodo";

/**
 * Las consultas de la sección Ventas (ventas, fiado, historial).
 *
 * Viven acá y no en `caja.ts` porque las tres solapas comparten el mismo
 * período y las mismas reglas, y juntas se leen mejor que repartidas.
 *
 * Todas filtran por el rango con fechas locales `YYYY-MM-DD`, extremos
 * incluidos —la misma forma en que se guardan en la base—, así que no hay
 * zonas horarias que pensar.
 */

/**
 * Tope de filas que dibuja una planilla. "Todo" puede traer miles de cargas y
 * una tabla de ese tamaño no se lee: los KPIs se calculan aparte, en SQL, sobre
 * el período entero, así que el tope sólo recorta lo que se ve.
 */
export const TOPE_FILAS = 1000;

export type PorMedio = Partial<Record<MedioPago, number>>;

export type FilaVenta = {
  id: string;
  cuando: Date;
  cliente: { id: string; nombre: string } | null;
  /** los ítems resumidos, ej "2 × Coca 2,25 + 3 más" */
  detalle: string | null;
  totalCentavos: number;
  /** lo que valían los ítems de más respecto de lo cobrado; 0 si no hubo */
  descuentoCentavos: number;
  porMedio: PorMedio;
  pendiente: boolean;
  /** pendiente sin orden de QR: espera una transferencia al alias */
  esperaTransferencia: boolean;
  anulada: boolean;
  nota: string | null;
  /**
   * El cobro de Mercado Pago que le corresponde ya está vinculado (Agus,
   * 14/12): «cobrada» con MP quiere decir que la plata se vio entrar, no sólo
   * que alguien tocó el botón. Sólo importa si la venta tiene parte en MP.
   */
  cobroMpVinculado: boolean;
  /**
   * Por dónde entró lo de Mercado Pago, según el cobro vinculado: todo cae en
   * la misma cuenta, pero Agus quiere ver la diferencia (14/12). null = no hay
   * cobro vinculado, no se sabe.
   */
  viaMp: ViaMp | null;
  /**
   * Se cobró con el aparato: tiene el recargo del 5% o el cobro fue con tarjeta.
   * La plata igual está en `porMedio.mercadopago`, que es donde cae.
   */
  conPosnet: boolean;
  /**
   * Lo que se quedó Mercado Pago de ese cobro —comisión y retenciones—: lo que
   * pagó el cliente menos lo que se acreditó (Agus, 22/12: «los costos de
   * cobrar con el posnet»). null = no hay cobro vinculado o MP no informó el
   * neto: no se sabe, no es cero.
   */
  comisionMpCentavos: number | null;
  /** cada ítem con su foto: la del producto o, si no tiene, la del rubro */
  items: ItemVenta[];
};

/** Cómo pagó el cliente lo que cayó en Mercado Pago. */
export type ViaMp = "transferencia" | "qr" | "debito" | "credito";

/**
 * De lo que guarda el cobro a cómo pagó el cliente. Las transferencias (al
 * alias o al CVU desde un banco) llegan como `money_transfer` o `account_fund`;
 * las tarjetas del posnet traen el método (`debvisa`, `debmaster`, `visa`…); lo
 * demás (dinero en cuenta, con o sin referencia externa) es un QR, del posnet o
 * de la caja.
 */
export function viaDelCobro(c: { tipo: string; medio: string | null; referenciaExterna: string | null }): ViaMp {
  const medio = (c.medio ?? "").toLowerCase();
  // El método va primero: el débito del posnet TAMBIÉN trae referencia externa
  // (pos_payment + debvisa con external_reference, 14/12), y mirando la
  // referencia antes salía «QR».
  if (c.tipo === "money_transfer" || c.tipo === "account_fund" || medio === "cvu") return "transferencia";
  if (medio.startsWith("deb") || medio === "maestro" || medio === "debit_card") return "debito";
  if (medio && medio !== "account_money" && medio !== "consumer_credits") return "credito";
  return "qr";
}

export type ItemVenta = {
  /** null cuando se vendió algo que no está en el catálogo */
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  /** null = no se sabe, no cero */
  precioCentavos: number | null;
  /** el costo congelado al vender; lo necesita «Modificar» para no reescribirlo */
  costoCentavos: number | null;
  imagen: string | null;
  /** plan B si la del producto no está o no carga */
  imagenRubro: string | null;
};

export type ResumenVentas = {
  /** ventas que cuentan: ni anuladas ni esperando el QR */
  cobradas: number;
  cobradoCentavos: number;
  pendientes: number;
  anuladas: number;
};

function condicionVentas(rango: Rango) {
  const condiciones = [];
  if (rango.desde) condiciones.push(gte(ventas.fecha, rango.desde));
  if (rango.hasta) condiciones.push(lte(ventas.fecha, rango.hasta));
  return condiciones.length ? and(...condiciones) : undefined;
}

function condicionMovimientos(rango: Rango) {
  const condiciones = [];
  if (rango.desde) condiciones.push(gte(movimientos.fecha, rango.desde));
  if (rango.hasta) condiciones.push(lte(movimientos.fecha, rango.hasta));
  return condiciones.length ? and(...condiciones) : undefined;
}

export async function resumenDeVentas(rango: Rango): Promise<ResumenVentas> {
  const db = await getDb();
  const [fila] = await db
    .select({
      cobradas: sql<string>`count(*) filter (where ${ventas.anuladoEn} is null and ${ventas.pendienteEn} is null)`,
      cobrado: sql<string>`coalesce(sum(${ventas.montoCentavos}) filter (where ${ventas.anuladoEn} is null and ${ventas.pendienteEn} is null), 0)`,
      pendientes: sql<string>`count(*) filter (where ${ventas.anuladoEn} is null and ${ventas.pendienteEn} is not null)`,
      anuladas: sql<string>`count(*) filter (where ${ventas.anuladoEn} is not null)`,
    })
    .from(ventas)
    .where(condicionVentas(rango));

  return {
    cobradas: Number(fila?.cobradas ?? 0),
    cobradoCentavos: Number(fila?.cobrado ?? 0),
    pendientes: Number(fila?.pendientes ?? 0),
    anuladas: Number(fila?.anuladas ?? 0),
  };
}

/** "2 × Coca 2,25 + 3 más": el primer ítem y cuántos más hubo. */
function resumirItems(
  items: { descripcion: string; cantidad: number }[],
): string | null {
  if (items.length === 0) return null;
  const [primero, ...resto] = items;
  const cabeza =
    primero.cantidad > 1
      ? `${primero.cantidad} × ${primero.descripcion}`
      : primero.descripcion;
  return resto.length ? `${cabeza} + ${resto.length} más` : cabeza;
}

export async function listarVentas(rango: Rango): Promise<FilaVenta[]> {
  return filasDeVentas(condicionVentas(rango));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Una sola venta, con sus renglones, aunque esté anulada. Es para el
 * asistente: el listado de un día largo se recorta antes de llegar a las
 * ventas de la madrugada, y para corregir una hay que ver qué llevó.
 */
export async function obtenerVenta(id: string): Promise<FilaVenta | null> {
  if (!UUID.test(String(id))) return null;
  const [fila] = await filasDeVentas(eq(ventas.id, String(id)));
  return fila ?? null;
}

async function filasDeVentas(
  condicion: ReturnType<typeof condicionVentas> | ReturnType<typeof eq>,
): Promise<FilaVenta[]> {
  const db = await getDb();

  const base = await db
    .select({
      id: ventas.id,
      cuando: ventas.creadoEn,
      monto: ventas.montoCentavos,
      medio: ventas.medio,
      nota: ventas.nota,
      pendienteEn: ventas.pendienteEn,
      anuladoEn: ventas.anuladoEn,
      mpOrderId: ventas.mpOrderId,
      clienteId: clientes.id,
      clienteNombre: clientes.nombre,
    })
    .from(ventas)
    .leftJoin(clientes, eq(clientes.id, ventas.clienteId))
    .where(condicion)
    .orderBy(desc(ventas.creadoEn))
    .limit(TOPE_FILAS);

  if (base.length === 0) return [];
  const ids = base.map((v) => v.id);

  const [pagos, items, vinculados] = await Promise.all([
    db
      .select({
        ventaId: ventasPagos.ventaId,
        medio: ventasPagos.medio,
        importe: ventasPagos.importeCentavos,
      })
      .from(ventasPagos)
      .where(inArray(ventasPagos.ventaId, ids)),
    db
      .select({
        ventaId: ventasItems.ventaId,
        productoId: ventasItems.productoId,
        costo: ventasItems.costoUnitarioCentavos,
        descripcion: ventasItems.descripcion,
        producto: productos.nombre,
        cantidad: ventasItems.cantidad,
        precio: ventasItems.precioUnitarioCentavos,
        imagen: productos.imagenUrl,
        imagenRubro: categorias.imagenUrl,
      })
      .from(ventasItems)
      .leftJoin(productos, eq(productos.id, ventasItems.productoId))
      .leftJoin(categorias, eq(categorias.id, productos.categoriaId))
      .where(inArray(ventasItems.ventaId, ids))
      .orderBy(asc(ventasItems.posicion)),
    db
      .select({
        ventaId: cobrosMp.ventaId,
        tipo: cobrosMp.tipo,
        medio: cobrosMp.medio,
        referenciaExterna: cobrosMp.referenciaExterna,
        montoCentavos: cobrosMp.montoCentavos,
        netoCentavos: cobrosMp.netoCentavos,
      })
      .from(cobrosMp)
      .where(inArray(cobrosMp.ventaId, ids)),
  ]);
  const viaDe = new Map<string, ViaMp>();
  const comisionDeVenta = new Map<string, number | null>();
  for (const c of vinculados) {
    if (!c.ventaId) continue;
    viaDe.set(c.ventaId, viaDelCobro(c));
    comisionDeVenta.set(c.ventaId, comisionDelCobro(c));
  }

  const pagosDe = new Map<string, PorMedio>();
  for (const p of pagos) {
    const actual = pagosDe.get(p.ventaId) ?? {};
    actual[p.medio] = (actual[p.medio] ?? 0) + Number(p.importe);
    pagosDe.set(p.ventaId, actual);
  }

  const itemsDe = new Map<
    string,
    (ItemVenta & { precio: number })[]
  >();
  for (const i of items) {
    const lista = itemsDe.get(i.ventaId) ?? [];
    lista.push({
      productoId: i.productoId,
      costoCentavos: i.costo === null ? null : Number(i.costo),
      descripcion: i.descripcion?.trim() || i.producto || "Sin nombre",
      cantidad: i.cantidad,
      precio: Number(i.precio),
      precioCentavos: i.precio === null ? null : Number(i.precio),
      imagen: i.imagen || null,
      imagenRubro: i.imagenRubro || null,
    });
    itemsDe.set(i.ventaId, lista);
  }

  return base.map((v) => {
    const suyos = itemsDe.get(v.id) ?? [];
    const valorDeItems = suyos.reduce((s, i) => s + i.cantidad * i.precio, 0);
    const total = Number(v.monto);
    return {
      id: v.id,
      cuando: v.cuando,
      cliente: v.clienteId
        ? { id: v.clienteId, nombre: v.clienteNombre ?? "—" }
        : null,
      // Una venta cargada como "vendí $40.000 en la mañana" no tiene ítems: lo
      // único que la describe es la nota.
      detalle: resumirItems(suyos) ?? (v.nota?.trim() || null),
      totalCentavos: total,
      descuentoCentavos:
        suyos.length > 0 && valorDeItems > total ? valorDeItems - total : 0,
      // Las ventas viejas no tienen filas en `ventas_pagos`: tienen un solo
      // medio, el de la propia venta, y ese medio se llevó todo el total.
      porMedio: pagosDe.get(v.id) ?? { [v.medio]: total },
      pendiente: v.pendienteEn !== null,
      esperaTransferencia: v.pendienteEn !== null && v.mpOrderId === null,
      anulada: v.anuladoEn !== null,
      nota: v.nota?.trim() || null,
      cobroMpVinculado: viaDe.has(v.id),
      viaMp: viaDe.get(v.id) ?? null,
      conPosnet: suyos.some(esRecargoPosnet) || ["debito", "credito"].includes(viaDe.get(v.id) ?? ""),
      comisionMpCentavos: comisionDeVenta.get(v.id) ?? null,
      items: suyos.map((i) => ({
        productoId: i.productoId,
        costoCentavos: i.costoCentavos,
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioCentavos: i.precioCentavos,
        imagen: i.imagen,
        imagenRubro: i.imagenRubro,
      })),
    };
  });
}

export type ResumenFiado = {
  /** lo fiado en el período, sin las anuladas */
  fiadoCentavos: number;
  /** lo que pagaron en el período, sin las anuladas */
  pagadoCentavos: number;
  movimientos: number;
};

export async function resumenDeMovimientos(rango: Rango): Promise<ResumenFiado> {
  const db = await getDb();
  const [fila] = await db
    .select({
      fiado: sql<string>`coalesce(sum(${movimientos.montoCentavos}) filter (where ${movimientos.tipo} = 'fiado' and ${movimientos.anuladoEn} is null), 0)`,
      pagado: sql<string>`coalesce(sum(${movimientos.montoCentavos}) filter (where ${movimientos.tipo} = 'pago' and ${movimientos.anuladoEn} is null), 0)`,
      cuantos: sql<string>`count(*)`,
    })
    .from(movimientos)
    .where(condicionMovimientos(rango));

  return {
    fiadoCentavos: Number(fila?.fiado ?? 0),
    pagadoCentavos: Number(fila?.pagado ?? 0),
    movimientos: Number(fila?.cuantos ?? 0),
  };
}

export type FilaMovimiento = {
  id: string;
  cuando: Date;
  fecha: string;
  clienteId: string;
  cliente: string;
  tipo: "fiado" | "pago";
  montoCentavos: number;
  /** sólo significa algo en un pago: el fiado no mueve plata */
  medio: MedioPago;
  nota: string | null;
  anulado: boolean;
};

export async function listarMovimientos(rango: Rango): Promise<FilaMovimiento[]> {
  const db = await getDb();
  const filas = await db
    .select({
      id: movimientos.id,
      cuando: movimientos.creadoEn,
      fecha: movimientos.fecha,
      clienteId: clientes.id,
      cliente: clientes.nombre,
      tipo: movimientos.tipo,
      monto: movimientos.montoCentavos,
      medio: movimientos.medio,
      nota: movimientos.nota,
      anuladoEn: movimientos.anuladoEn,
    })
    .from(movimientos)
    .innerJoin(clientes, eq(clientes.id, movimientos.clienteId))
    .where(condicionMovimientos(rango))
    .orderBy(desc(movimientos.creadoEn))
    .limit(TOPE_FILAS);

  return filas.map((f) => ({
    id: f.id,
    cuando: f.cuando,
    fecha: f.fecha,
    clienteId: f.clienteId,
    cliente: f.cliente,
    tipo: f.tipo,
    montoCentavos: Number(f.monto),
    medio: f.medio,
    nota: f.nota?.trim() || null,
    anulado: f.anuladoEn !== null,
  }));
}

/**
 * Cuántos clientes tienen deuda abierta. Es el número de la solapa Fiado, y va
 * en las tres páginas, así que se cuenta en la base y no trayendo la lista.
 * El saldo se calcula igual que en `listarClientes`: fiado suma, pago resta,
 * los anulados no cuentan.
 */
export async function contarDeudores(): Promise<number> {
  const db = await getDb();
  const filas = await db
    .select({ id: clientes.id })
    .from(clientes)
    .innerJoin(movimientos, eq(movimientos.clienteId, clientes.id))
    .where(and(isNull(clientes.archivadoEn), isNull(movimientos.anuladoEn)))
    .groupBy(clientes.id)
    .having(
      sql`sum(case when ${movimientos.tipo} = 'fiado' then ${movimientos.montoCentavos} else -${movimientos.montoCentavos} end) > 0`,
    );
  return filas.length;
}

/**
 * Para armar el pedido: cuántas unidades de cada producto se vendieron en el
 * rango (ventas cobradas, sin anuladas), con lo que queda según el stock
 * calculado. Corto a propósito: es lo que lee el asistente, y la lista de
 * ventas completa no le entra.
 */
export async function vendidoParaReponer(rango: Rango) {
  const db = await getDb();
  const filas = await db
    .select({
      productoId: ventasItems.productoId,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
    })
    .from(ventasItems)
    .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
    .where(and(condicionVentas(rango), isNull(ventas.anuladoEn)))
    .groupBy(ventasItems.productoId);

  const vendidas = new Map<string, number>();
  for (const f of filas) if (f.productoId) vendidas.set(f.productoId, Number(f.unidades));

  const { listarStock } = await import("@/lib/stock");
  const stock = await listarStock();
  return stock
    .filter((p) => vendidas.has(p.id))
    .map((p) => ({
      nombre: p.nombre,
      vendidas: vendidas.get(p.id)!,
      hay: p.hay,
      minimo: p.stockMinimo,
      proveedor: p.proveedor,
      rubro: p.subcategoria ?? p.categoria,
    }))
    .sort((a, b) => b.vendidas - a.vendidas);
}

/**
 * Cuándo se vende: la plata y la cantidad de ventas por hora del día y por
 * día de la semana (hora argentina), en el rango. Para decidir turnos y cuándo
 * reponer con datos. Cuenta ventas cobradas (no anuladas ni esperando cobro);
 * `dias` dice cuántos días de cada uno entran en el rango, para promediar.
 */
export async function ventasPorHora(rango: Rango) {
  const db = await getDb();
  const filas = await db
    .select({
      hora: sql<number>`extract(hour from ${ventas.creadoEn} at time zone 'America/Argentina/Buenos_Aires')::int`,
      // 0 = domingo … 6 = sábado
      dia: sql<number>`extract(dow from ${ventas.creadoEn} at time zone 'America/Argentina/Buenos_Aires')::int`,
      cantidad: sql<string>`count(*)`,
      centavos: sql<string>`coalesce(sum(${ventas.montoCentavos}), 0)`,
    })
    .from(ventas)
    .where(and(condicionVentas(rango), isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)))
    .groupBy(sql`1`, sql`2`);

  const NOMBRES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const porHora = Array.from({ length: 24 }, (_, hora) => ({ hora, ventas: 0, centavos: 0 }));
  const porDia = NOMBRES.map((nombre, dia) => ({ dia, nombre, ventas: 0, centavos: 0, dias: 0 }));
  for (const f of filas) {
    const n = Number(f.cantidad), c = Number(f.centavos);
    porHora[f.hora].ventas += n;
    porHora[f.hora].centavos += c;
    porDia[f.dia].ventas += n;
    porDia[f.dia].centavos += c;
  }
  if (rango.desde && rango.hasta) {
    for (let t = Date.parse(`${rango.desde}T12:00:00Z`); t <= Date.parse(`${rango.hasta}T12:00:00Z`); t += 86_400_000) {
      porDia[new Date(t).getUTCDay()].dias++;
    }
  }
  return { desde: rango.desde, hasta: rango.hasta, porHora: porHora.filter((h) => h.ventas > 0), porDia };
}
