import type { ProductoVendible } from "@/lib/stock";
import type { FilaVenta } from "@/lib/ventas";

/**
 * Lo que viaja al navegador del empleado, sin lo que no tiene que ver. Se saca
 * en el servidor: esconderlo en la pantalla igual lo mandaría.
 */
export function productosSinCostos(productos: ProductoVendible[]): ProductoVendible[] {
  return productos.map((p) => ({ ...p, costoRealCentavos: null, multiplicadorMilesimas: null }));
}

export function ventasSinCostos(filas: FilaVenta[]): FilaVenta[] {
  return filas.map((f) => ({
    ...f,
    cliente: null,
    comisionMpCentavos: null,
    items: f.items.map((i) => ({ ...i, costoCentavos: null })),
  }));
}
