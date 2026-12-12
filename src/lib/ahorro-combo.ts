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
