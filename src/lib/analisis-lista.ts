/** Las cuentas y los órdenes de la lista de productos de Análisis. Puras, con test. */
import type { ProductoVendido } from "./analisis.ts";
import { gananciaPorUnidad, porcentajeArribaDelCosto } from "./analisis-cuentas.ts";

export type Orden = "vendido" | "ganancia" | "unidades" | "menosMargen" | "termina" | "suben" | "bajan";

export type ProductoCompleto = ProductoVendido & {
  pct: number | null;
  porUnidad: number | null;
  /** días de stock al ritmo del período; null = no se sabe (ni contado, o falta un conteo) */
  dura: number | null;
  /** contra el período anterior: 0,5 = 50% más; null = no hay con qué comparar */
  tendencia: number | null;
};

export function completarProducto(p: ProductoVendido, diasDelRango: number): ProductoCompleto {
  const ritmo = diasDelRango > 0 ? p.unidades / diasDelRango : 0;
  return {
    ...p,
    pct: porcentajeArribaDelCosto(p.gananciaCentavos, p.costoCentavos),
    porUnidad: gananciaPorUnidad(p.gananciaCentavos, p.unidadesConCosto),
    dura: p.hay != null && p.hay >= 0 && ritmo > 0 ? p.hay / ritmo : null,
    tendencia: p.unidadesAntes ? (p.unidades - p.unidadesAntes) / p.unidadesAntes : null,
  };
}

/** Con menos ventas que esto, «subió 200%» es haber vendido tres en vez de uno. */
const MINIMO = 5;

/** Ordena y deja afuera los que no tienen el dato: lo que no se sabe no se ordena. */
export function ordenarProductos(productos: ProductoCompleto[], orden: Orden): ProductoCompleto[] {
  const mayor = (valor: (p: ProductoCompleto) => number) => (a: ProductoCompleto, b: ProductoCompleto) => valor(b) - valor(a);
  const movido = (p: ProductoCompleto) => p.tendencia != null && Math.max(p.unidades, p.unidadesAntes ?? 0) >= MINIMO;
  switch (orden) {
    case "ganancia":
      return productos.filter((p) => p.gananciaCentavos != null).sort(mayor((p) => p.gananciaCentavos!));
    case "unidades":
      return [...productos].sort(mayor((p) => p.unidades));
    case "menosMargen":
      return productos.filter((p) => p.pct != null && p.unidades >= MINIMO).sort(mayor((p) => -p.pct!));
    case "termina":
      return productos.filter((p) => p.dura != null).sort((a, b) => a.dura! - b.dura! || b.unidades - a.unidades);
    case "suben":
      return productos.filter((p) => movido(p) && p.tendencia! > 0).sort(mayor((p) => p.tendencia!));
    case "bajan":
      return productos.filter((p) => movido(p) && p.tendencia! < 0).sort(mayor((p) => -p.tendencia!));
    default:
      return [...productos].sort(mayor((p) => p.vendidoCentavos));
  }
}
