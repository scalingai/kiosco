import "server-only";

import { and, asc, eq, gte, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  consignacionMovimientos,
  productos,
  proveedores,
  ventas,
  ventasItems,
} from "@/db/schema";
import { fechaArgentina } from "@/lib/existencias";
import { MEDIOS, type MedioPago } from "@/lib/negocio";

/**
 * Mercadería en consignación (2026-12-11): alguien deja cosas en el kiosco, no
 * se le paga al recibirlas, se le debe el costo pactado por cada unidad que SE
 * VENDE y lo que sobra se le devuelve. Ver `consignacion_movimientos` en el
 * esquema.
 *
 * Lo que se debe no se guarda: sale de sumar entregas, devoluciones, ventas y
 * pagos. El stock lo cuenta `leerExistencias()` (la entrega suma como una
 * compra y la devolución resta como un ajuste) y el costo de lo que se vende
 * lo congela `costosPorTanda()` (la entrega es una tanda más).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_UNIDADES = 100_000;

function validarFecha(fecha: string | undefined): string {
  if (!fecha) return fechaArgentina(new Date());
  if (!FECHA.test(fecha)) throw new Error("La fecha no es válida.");
  return fecha;
}

function validarUnidades(cantidad: number) {
  if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > MAX_UNIDADES) {
    throw new Error("Decí cuántas unidades: un número entero mayor a cero.");
  }
}

function validarCentavos(valor: number, campo: string, permitirCero = false) {
  const ok = Number.isSafeInteger(valor) && (permitirCero ? valor >= 0 : valor > 0);
  if (!ok) throw new Error(`${campo} tiene que ser un monto en centavos enteros.`);
}

/* ── La cuenta (pura) ─────────────────────────────────────────────────────── */

export type Entrega = { proveedorId: string; productoId: string; cantidad: number; costo: number; creadoEn: Date };
export type Devolucion = { proveedorId: string; productoId: string; cantidad: number };
export type VentaDeProducto = { productoId: string; cantidad: number; en: Date };

export type CuentaDeProducto = {
  proveedorId: string;
  productoId: string;
  dejadas: number;
  devueltas: number;
  /** vendidas que salieron de lo que dejó ESTE consignante */
  vendidas: number;
  quedan: number;
  /** lo que se le debe por esas vendidas, sin descontar pagos */
  debeCentavos: number;
  /** el costo de la última entrega: lo que se le pagaría por la próxima */
  costoUnitarioCentavos: number;
};

/**
 * Reparte las ventas entre las entregas. Primero entra, primero sale: lo
 * vendido sale de la entrega más vieja que todavía tenga unidades, y se paga a
 * lo que costó ESA. Las devoluciones se descuentan de las entregas más nuevas
 * de ese consignante (lo que se devuelve es lo que no se vendió, y lo que no
 * se vendió es lo último que llegó).
 *
 * Las ventas anteriores a la primera entrega de un producto no cuentan, y lo
 * que se vendió de más (stock que el kiosco tenía por su cuenta) tampoco
 * genera deuda: no hay de qué entrega descontarlo.
 */
export function cuentaDeConsignacion(hechos: {
  entregas: Entrega[];
  devoluciones: Devolucion[];
  ventas: VentaDeProducto[];
}): CuentaDeProducto[] {
  type Lote = { entrega: Entrega; disponibles: number; vendidas: number };
  const lotesPorProducto = new Map<string, Lote[]>();
  const claves = new Map<string, CuentaDeProducto>();
  const clave = (p: string, d: string) => `${p}|${d}`;

  const ordenadas = [...hechos.entregas].sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime());
  for (const e of ordenadas) {
    const lote: Lote = { entrega: e, disponibles: e.cantidad, vendidas: 0 };
    const lista = lotesPorProducto.get(e.productoId) ?? [];
    lista.push(lote);
    lotesPorProducto.set(e.productoId, lista);
    const k = clave(e.proveedorId, e.productoId);
    const cuenta = claves.get(k) ?? {
      proveedorId: e.proveedorId,
      productoId: e.productoId,
      dejadas: 0,
      devueltas: 0,
      vendidas: 0,
      quedan: 0,
      debeCentavos: 0,
      costoUnitarioCentavos: e.costo,
    };
    cuenta.dejadas += e.cantidad;
    cuenta.costoUnitarioCentavos = e.costo;
    claves.set(k, cuenta);
  }

  // Devoluciones: de las entregas más nuevas de ese consignante hacia atrás.
  for (const d of hechos.devoluciones) {
    const cuenta = claves.get(clave(d.proveedorId, d.productoId));
    if (!cuenta) continue;
    cuenta.devueltas += d.cantidad;
    let falta = d.cantidad;
    const suyos = (lotesPorProducto.get(d.productoId) ?? []).filter((l) => l.entrega.proveedorId === d.proveedorId);
    for (let i = suyos.length - 1; i >= 0 && falta > 0; i--) {
      const saco = Math.min(falta, suyos[i].disponibles);
      suyos[i].disponibles -= saco;
      falta -= saco;
    }
  }

  // Ventas: desde la primera entrega de cada producto, de la entrega más vieja.
  const ventasOrdenadas = [...hechos.ventas].sort((a, b) => a.en.getTime() - b.en.getTime());
  for (const v of ventasOrdenadas) {
    const lotes = lotesPorProducto.get(v.productoId);
    if (!lotes?.length) continue;
    // Una venta anterior a la entrega no pudo salir de ella.
    let falta = v.cantidad;
    for (const lote of lotes) {
      if (falta <= 0) break;
      if (lote.entrega.creadoEn.getTime() > v.en.getTime()) continue;
      const tomo = Math.min(falta, lote.disponibles - lote.vendidas);
      if (tomo <= 0) continue;
      lote.vendidas += tomo;
      falta -= tomo;
    }
  }

  for (const lotes of lotesPorProducto.values()) {
    for (const l of lotes) {
      const cuenta = claves.get(clave(l.entrega.proveedorId, l.entrega.productoId))!;
      cuenta.vendidas += l.vendidas;
      cuenta.debeCentavos += l.vendidas * l.entrega.costo;
    }
  }
  for (const c of claves.values()) c.quedan = c.dejadas - c.devueltas - c.vendidas;
  return [...claves.values()];
}

/* ── Lectura ──────────────────────────────────────────────────────────────── */

export type ProductoEnConsignacion = CuentaDeProducto & { producto: string };

export type EstadoDeConsignante = {
  proveedorId: string;
  proveedor: string;
  productos: ProductoEnConsignacion[];
  /** suma de lo que se le debe por lo vendido, sin descontar pagos */
  debeCentavos: number;
  pagadoCentavos: number;
  /** lo que falta pagarle: debe − pagado (negativo = se le pagó de más) */
  seLeDebeCentavos: number;
};

/**
 * El estado de la consignación, por consignante y producto. Sin
 * `proveedorId`, de todos los que tengan algo en consignación.
 *
 * Los movimientos anulados no cuentan. `quedan` es la cuenta de la
 * consignación (dejadas − devueltas − vendidas): si no coincide con el stock
 * de la app, falta un conteo.
 */
export async function estadoConsignacion(proveedorId?: string): Promise<EstadoDeConsignante[]> {
  if (proveedorId !== undefined && !UUID.test(proveedorId)) throw new Error("Ese proveedor no existe.");
  const db = await getDb();

  const filas = await db
    .select()
    .from(consignacionMovimientos)
    .where(
      and(
        isNull(consignacionMovimientos.anuladoEn),
        proveedorId ? eq(consignacionMovimientos.proveedorId, proveedorId) : undefined,
      ),
    )
    .orderBy(asc(consignacionMovimientos.creadoEn));
  if (!filas.length) return [];

  const entregas: Entrega[] = filas
    .filter((f) => f.tipo === "entrega")
    .map((f) => ({
      proveedorId: f.proveedorId,
      productoId: f.productoId!,
      cantidad: f.cantidad!,
      costo: f.costoUnitarioCentavos!,
      creadoEn: f.creadoEn,
    }));
  const devoluciones: Devolucion[] = filas
    .filter((f) => f.tipo === "devolucion")
    .map((f) => ({ proveedorId: f.proveedorId, productoId: f.productoId!, cantidad: f.cantidad! }));

  const idsProducto = [...new Set(entregas.map((e) => e.productoId))];
  const primera = entregas.reduce<Date | null>(
    (m, e) => (!m || e.creadoEn.getTime() < m.getTime() ? e.creadoEn : m),
    null,
  );
  const [ventasLeidas, nombres] = idsProducto.length && primera
    ? await Promise.all([
        db
          .select({ productoId: ventasItems.productoId, cantidad: ventasItems.cantidad, en: ventas.creadoEn })
          .from(ventasItems)
          .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
          .where(
            and(
              inArray(ventasItems.productoId, idsProducto),
              isNull(ventas.anuladoEn),
              gte(ventas.creadoEn, primera),
            ),
          ),
        db.select({ id: productos.id, nombre: productos.nombre }).from(productos).where(inArray(productos.id, idsProducto)),
      ])
    : [[], []];

  const cuentas = cuentaDeConsignacion({
    entregas,
    devoluciones,
    ventas: ventasLeidas.map((v) => ({ productoId: v.productoId!, cantidad: v.cantidad, en: v.en })),
  });
  const nombreDe = new Map(nombres.map((n) => [n.id, n.nombre]));

  const idsProveedor = [...new Set(filas.map((f) => f.proveedorId))];
  const proveedoresLeidos = await db
    .select({ id: proveedores.id, nombre: proveedores.nombre })
    .from(proveedores)
    .where(inArray(proveedores.id, idsProveedor));
  const proveedorDe = new Map(proveedoresLeidos.map((p) => [p.id, p.nombre]));

  return idsProveedor
    .map((id) => {
      const suyos = cuentas
        .filter((c) => c.proveedorId === id)
        .map((c) => ({ ...c, producto: nombreDe.get(c.productoId) ?? "(producto)" }));
      const debeCentavos = suyos.reduce((s, c) => s + c.debeCentavos, 0);
      const pagadoCentavos = filas
        .filter((f) => f.tipo === "pago" && f.proveedorId === id)
        .reduce((s, f) => s + (f.montoCentavos ?? 0), 0);
      return {
        proveedorId: id,
        proveedor: proveedorDe.get(id) ?? "(proveedor)",
        productos: suyos,
        debeCentavos,
        pagadoCentavos,
        seLeDebeCentavos: debeCentavos - pagadoCentavos,
      };
    })
    .sort((a, b) => a.proveedor.localeCompare(b.proveedor));
}

/* ── Escritura ────────────────────────────────────────────────────────────── */

async function validarProveedorYProducto(proveedorId: string, productoId: string) {
  if (!UUID.test(proveedorId)) throw new Error("Ese proveedor no existe.");
  if (!UUID.test(productoId)) throw new Error("Ese producto no existe.");
  const db = await getDb();
  const [[prov], [prod]] = await Promise.all([
    db.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, proveedorId)).limit(1),
    db
      .select({ id: productos.id, nombre: productos.nombre, origen: productos.fraccionDeId })
      .from(productos)
      .where(eq(productos.id, productoId))
      .limit(1),
  ]);
  if (!prov) throw new Error("Ese proveedor no existe.");
  if (!prod) throw new Error("Ese producto no existe.");
  // Un fraccionado no tiene stock propio: lo que se deja es el origen.
  if (prod.origen) throw new Error(`«${prod.nombre}» se arma de otro producto: la consignación va con ese, no con éste.`);
}

export type EntregaACargar = {
  proveedorId: string;
  productoId: string;
  cantidad: number;
  /** lo que se le paga por cada unidad vendida, en centavos */
  costoUnitarioCentavos: number;
  fecha?: string;
  nota?: string | null;
};

export async function registrarEntrega(e: EntregaACargar) {
  validarUnidades(e.cantidad);
  validarCentavos(e.costoUnitarioCentavos, "El costo", true);
  const fecha = validarFecha(e.fecha);
  await validarProveedorYProducto(e.proveedorId, e.productoId);
  const db = await getDb();
  const [fila] = await db
    .insert(consignacionMovimientos)
    .values({
      tipo: "entrega",
      proveedorId: e.proveedorId,
      productoId: e.productoId,
      cantidad: e.cantidad,
      costoUnitarioCentavos: e.costoUnitarioCentavos,
      fecha,
      nota: e.nota?.trim() || null,
    })
    .returning();
  return fila;
}

export type DevolucionACargar = {
  proveedorId: string;
  productoId: string;
  cantidad: number;
  fecha?: string;
  nota?: string | null;
};

/** Devolver no puede ser más de lo que quedaba: lo vendido ya no se devuelve. */
export async function registrarDevolucion(d: DevolucionACargar) {
  validarUnidades(d.cantidad);
  const fecha = validarFecha(d.fecha);
  await validarProveedorYProducto(d.proveedorId, d.productoId);
  const [estado] = await estadoConsignacion(d.proveedorId);
  const cuenta = estado?.productos.find((p) => p.productoId === d.productoId);
  if (!cuenta) throw new Error("Esa persona no dejó ese producto en consignación.");
  if (d.cantidad > cuenta.quedan) {
    throw new Error(`Quedan ${cuenta.quedan} en consignación: no se pueden devolver ${d.cantidad}.`);
  }
  const db = await getDb();
  const [fila] = await db
    .insert(consignacionMovimientos)
    .values({
      tipo: "devolucion",
      proveedorId: d.proveedorId,
      productoId: d.productoId,
      cantidad: d.cantidad,
      fecha,
      nota: d.nota?.trim() || null,
    })
    .returning();
  return fila;
}

export type PagoACargar = {
  proveedorId: string;
  montoCentavos: number;
  medio: MedioPago;
  fecha?: string;
  nota?: string | null;
};

/** El pago sale de la caja el día `fecha` y por el `medio`: lo cuenta el balance del día. */
export async function registrarPago(p: PagoACargar) {
  validarCentavos(p.montoCentavos, "El monto");
  if (!(MEDIOS as readonly string[]).includes(p.medio)) throw new Error("Ese medio de pago no existe.");
  const fecha = validarFecha(p.fecha);
  if (!UUID.test(p.proveedorId)) throw new Error("Ese proveedor no existe.");
  const db = await getDb();
  const [prov] = await db.select({ id: proveedores.id }).from(proveedores).where(eq(proveedores.id, p.proveedorId)).limit(1);
  if (!prov) throw new Error("Ese proveedor no existe.");
  const [fila] = await db
    .insert(consignacionMovimientos)
    .values({
      tipo: "pago",
      proveedorId: p.proveedorId,
      montoCentavos: p.montoCentavos,
      medio: p.medio,
      fecha,
      nota: p.nota?.trim() || null,
    })
    .returning();
  return fila;
}

/** Nada se borra: se le pone fecha de baja y deja de sumar. */
export async function anularMovimientoDeConsignacion(id: string) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(consignacionMovimientos)
    .set({ anuladoEn: new Date() })
    .where(and(eq(consignacionMovimientos.id, id), isNull(consignacionMovimientos.anuladoEn)))
    .returning();
  return fila ?? null;
}
