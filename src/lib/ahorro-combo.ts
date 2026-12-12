/**
 * Cuánto se ahorra comprando un combo en vez de cada cosa suelta. Función pura,
 * plata en centavos enteros.
 *
 * Si a algún producto le falta precio no se sabe: devuelve null, nunca cero
 * ni una cuenta con el hueco como si valiera nada. Y si el combo no sale más
 * barato que lo suelto, tampoco hay ahorro que mostrar.
 */
export function ahorroDelCombo(
  combo: { precioCentavos: number; items: { productoId: string; cantidad: number }[] },
  precioDe: (productoId: string) => number | null | undefined,
): number | null {
  let suelto = 0;
  for (const item of combo.items) {
    const precio = precioDe(item.productoId);
    if (precio == null) return null;
    suelto += precio * item.cantidad;
  }
  const ahorro = suelto - combo.precioCentavos;
  return ahorro > 0 ? ahorro : null;
}

/** Un color suave y estable derivado del nombre, para los que no tienen foto. */
export function tonoDelNombre(nombre: string): number {
  let h = 0;
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/**
 * De qué es un combo, para no mezclar en la misma fila los panchos con la
 * previa y las golosinas (pedido de Agus, 12/12). El combo no tiene rubro
 * propio: se deduce de lo que trae. Manda la parte más "fuerte": si trae un
 * pancho es de panchos aunque venga con una Coca; si trae alcohol es de la
 * previa aunque venga con jugo. Se mira el rubro y, como muchos productos
 * todavía no tienen rubro, también el nombre.
 */
export const TIPOS_DE_COMBO = [
  "Combos de panchos",
  "Combos para la previa",
  "Combos de golosinas",
  "Otros combos",
] as const;
export type TipoDeCombo = (typeof TIPOS_DE_COMBO)[number];

const PANCHO = /\b(pancho|alem[aá]n|salchicha)/i;
const ALCOHOL =
  /\b(alcohol|cerveza|vino|vodka|fernet|gancia|smirnoff|skyy|sky|gin|whisky|champa[ñn]a|aperitivo|federico de alvear|j[aä]ger|schneider|heineken|brahma|isenbeck|quilmes|stella|frizze|cosecha)/i;
const GOLOSINA =
  /\b(golosina|chocolate|alfajor|caramelo|chicle|chupet[ií]n|gomita|bon o bon|turr[oó]n|galletita|snack|papas|mogul|kinder)/i;

export function tipoDeCombo(
  combo: { items: { productoId: string }[] },
  textoDe: (productoId: string) => string,
): TipoDeCombo {
  const textos = combo.items.map((i) => textoDe(i.productoId));
  if (textos.some((t) => PANCHO.test(t))) return "Combos de panchos";
  if (textos.some((t) => ALCOHOL.test(t))) return "Combos para la previa";
  if (textos.some((t) => GOLOSINA.test(t))) return "Combos de golosinas";
  return "Otros combos";
}
