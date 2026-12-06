import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { combos, combosItems, productos } from "@/db/schema";
import type { Combo } from "@/lib/carrito";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Los combos vigentes, con sus partes: lo que el mostrador necesita para
 * armarlos solo. Uno con alguna parte archivada no se puede vender completo,
 * así que no se ofrece.
 */
export async function listarCombos(): Promise<Combo[]> {
  const db = await getDb();
  const filas = await db
    .select({
      id: combos.id,
      nombre: combos.nombre,
      precioCentavos: combos.precioCentavos,
      productoId: combosItems.productoId,
      cantidad: combosItems.cantidad,
      archivado: productos.archivadoEn,
    })
    .from(combos)
    .innerJoin(combosItems, eq(combosItems.comboId, combos.id))
    .innerJoin(productos, eq(productos.id, combosItems.productoId))
    .where(isNull(combos.archivadoEn))
    .orderBy(asc(combos.nombre));

  const porId = new Map<string, Combo & { roto: boolean }>();
  for (const f of filas) {
    const c = porId.get(f.id) ?? {
      id: f.id,
      nombre: f.nombre,
      precioCentavos: f.precioCentavos,
      items: [],
      roto: false,
    };
    c.items.push({ productoId: f.productoId, cantidad: f.cantidad });
    if (f.archivado) c.roto = true;
    porId.set(f.id, c);
  }
  return [...porId.values()]
    .filter((c) => !c.roto)
    .map((c) => ({ id: c.id, nombre: c.nombre, precioCentavos: c.precioCentavos, items: c.items }));
}

export type ComboACrear = {
  nombre: string;
  precioCentavos: number;
  items: { productoId: string; cantidad?: number }[];
};

export async function crearCombo(entrada: ComboACrear): Promise<{ id: string }> {
  const nombre = entrada.nombre?.trim();
  if (!nombre) throw new Error("El combo necesita un nombre");
  if (!Number.isInteger(entrada.precioCentavos) || entrada.precioCentavos <= 0) {
    throw new Error("El precio del combo tiene que ser un entero de centavos mayor a cero");
  }
  const items = entrada.items ?? [];
  if (items.length < 2) throw new Error("Un combo lleva por lo menos dos productos");
  const ids = items.map((i) => i.productoId);
  if (ids.some((id) => !UUID.test(id))) throw new Error("Hay un producto con id inválido");
  if (new Set(ids).size !== ids.length) {
    throw new Error("Un producto va una sola vez: usá la cantidad");
  }
  if (items.some((i) => i.cantidad != null && (!Number.isInteger(i.cantidad) || i.cantidad < 1))) {
    throw new Error("La cantidad de cada producto es un entero desde 1");
  }

  const db = await getDb();
  return db.transaction(async (tx) => {
    const activos = await tx
      .select({ id: productos.id })
      .from(productos)
      .where(and(inArray(productos.id, ids), isNull(productos.archivadoEn)));
    if (activos.length !== ids.length) {
      throw new Error("Algún producto del combo no existe o está archivado");
    }
    const [combo] = await tx
      .insert(combos)
      .values({ nombre, precioCentavos: entrada.precioCentavos })
      .returning({ id: combos.id });
    await tx.insert(combosItems).values(
      items.map((i) => ({ comboId: combo.id, productoId: i.productoId, cantidad: i.cantidad ?? 1 })),
    );
    return combo;
  });
}

export async function archivarCombo(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const db = await getDb();
  const filas = await db
    .update(combos)
    .set({ archivadoEn: new Date() })
    .where(and(eq(combos.id, id), isNull(combos.archivadoEn)))
    .returning({ id: combos.id });
  return filas.length > 0;
}
