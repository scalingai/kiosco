/**
 * Deja el catálogo vacío para volver a cargarlo de cero.
 *
 *   npm run db:vaciar-catalogo                          # muestra qué haría
 *   npm run db:vaciar-catalogo -- --aplicar             # contra la base local
 *   npm run db:vaciar-catalogo -- --aplicar --prod      # contra producción
 *
 * Saca TODOS los productos activos, no un rubro. Mismo criterio que
 * `db:limpiar`:
 *
 * - Sin historia (ninguna compra, venta, pedido ni conteo lo menciona): se
 *   borra.
 * - Con historia: se ARCHIVA. Borrarlo dejaría esas ventas y compras con
 *   `producto_id` en null, o sea plata que ya no se puede explicar.
 *
 * Ojo: los renglones de `reposiciones_items` (pedidos al proveedor) se borran
 * en cascada con el producto. El script los cuenta antes.
 *
 * Al final saca las marcas que quedaron sin ningún producto. Los rubros
 * (`categorias`) quedan: son la estructura, no el stock.
 */
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { abrirBase } from "./lib/base.ts";
import {
  comprasItems,
  marcas,
  pedidosItems,
  productos,
  reposicionesItems,
  stockAjustes,
  ventasItems,
} from "../src/db/schema.ts";

async function main() {
  const aplicar = process.argv.includes("--aplicar");
  const base = await abrirBase(aplicar);
  const db = base.db;

  console.log(
    aplicar
      ? "Vaciando el catálogo de verdad.\n"
      : "Mostrando qué haría. Para hacerlo: npm run db:vaciar-catalogo -- --aplicar\n",
  );

  const activos = await db
    .select({ id: productos.id, nombre: productos.nombre })
    .from(productos)
    .where(isNull(productos.archivadoEn));

  const ids = activos.map((p) => p.id);
  const conHistoria = new Set<string>();

  if (ids.length) {
    for (const tabla of [comprasItems, ventasItems, pedidosItems, stockAjustes]) {
      const filas = await db
        .selectDistinct({ id: tabla.productoId })
        .from(tabla)
        .where(inArray(tabla.productoId, ids));
      for (const f of filas) if (f.id) conHistoria.add(f.id);
    }
  }

  const aBorrar = ids.filter((id) => !conHistoria.has(id));
  const aArchivar = ids.filter((id) => conHistoria.has(id));

  const [reposiciones] = aBorrar.length
    ? await db
        .select({ n: count() })
        .from(reposicionesItems)
        .where(inArray(reposicionesItems.productoId, aBorrar))
    : [{ n: 0 }];

  console.log(`Productos activos: ${ids.length}`);
  console.log(`  se borran (sin historia): ${aBorrar.length}`);
  console.log(`  se archivan (con compras, ventas o fiado): ${aArchivar.length}`);
  console.log(
    `  renglones de pedidos al proveedor que se van en cascada: ${reposiciones.n}`,
  );

  if (aplicar && ids.length) {
    await db.transaction(async (tx) => {
      // De a tandas: un IN con miles de uuids pasa el límite de parámetros.
      for (let i = 0; i < aArchivar.length; i += 1000) {
        await tx
          .update(productos)
          .set({ archivadoEn: new Date() })
          .where(inArray(productos.id, aArchivar.slice(i, i + 1000)));
      }
      for (let i = 0; i < aBorrar.length; i += 1000) {
        await tx
          .delete(productos)
          .where(inArray(productos.id, aBorrar.slice(i, i + 1000)));
      }
    });

    // Marcas que no tienen ningún producto (ni archivado) colgado.
    const todas = await db.select({ id: marcas.id }).from(marcas);
    let sacadas = 0;
    for (const marca of todas) {
      const [usada] = await db
        .select({ n: count() })
        .from(productos)
        .where(and(eq(productos.marcaId, marca.id)));
      if (usada.n > 0) continue;
      await db.delete(marcas).where(eq(marcas.id, marca.id));
      sacadas += 1;
    }
    console.log(`\n${sacadas} marcas quedaron vacías y se sacaron.`);
    console.log("Listo. El catálogo activo quedó vacío.");
  } else if (!aplicar) {
    console.log("\nNo se tocó nada.");
  }

  await base.cerrar();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
