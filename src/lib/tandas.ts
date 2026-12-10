/**
 * El costo de lo que se vende, por TANDA (primero entra, primero sale).
 *
 * Pedido de Agus (2026-12-10): si había 10 Speed a $1.000 y llegan 24 a
 * $1.279, las 10 de antes se siguen vendiendo a $1.000 de costo, y recién
 * después empiezan las de $1.279. Con el costo de la última compra, las 10
 * viejas pasaban a costar $1.279 y la ganancia del día salía mal.
 *
 * Función pura, como `existencias.ts`: le entran las tandas (de la más vieja a
 * la más nueva) y cuánto hay hoy, y sale cuánto costaron las próximas que se
 * van. Las que ya se fueron son las más viejas: `consumidas = total − hay`.
 *
 * Lo que no se sabe se dice: sin tandas o sin saber cuánto hay, `null` (y la
 * venta usa el costo de siempre, el de la última compra).
 */

import { entroDespues } from "@/lib/existencias";

export type Tanda = {
  unidades: number;
  /** lo que salió UNA unidad, con IVA; null = esa tanda no dice cuánto costó */
  costo: number | null;
};

export type CompraDeTanda = {
  unidades: number;
  costo: number | null;
  /** fecha de la factura (AAAA-MM-DD) */
  fecha: string;
  creadoEn: Date;
};

/**
 * Las tandas de UN producto (la raíz, la que se compra), de la más vieja a la
 * más nueva.
 *
 * Sin conteo, son las compras en orden. Con conteo, el conteo pisa la cuenta:
 * lo que había contado son las unidades MÁS NUEVAS de las compras anteriores
 * (las viejas se vendieron primero), así que se reparten de la última compra
 * para atrás. Si se contó más de lo que se compró antes —el stock que ya
 * estaba, lo de Karina—, ese resto va al costo a mano.
 */
export function armarTandas(hechos: {
  conteo: { cantidad: number; en: Date } | null;
  /** ordenadas por fecha de factura y, a igual fecha, por cuándo se cargaron */
  compras: CompraDeTanda[];
  costoManual: number | null;
}): Tanda[] {
  const { conteo, compras, costoManual } = hechos;
  const validas = compras.filter((c) => c.unidades > 0);
  if (!conteo) return validas.map(({ unidades, costo }) => ({ unidades, costo }));

  const antes = validas.filter((c) => !entroDespues(c, conteo));
  const despues = validas.filter((c) => entroDespues(c, conteo));

  const base: Tanda[] = [];
  let falta = Math.max(0, conteo.cantidad);
  for (let i = antes.length - 1; i >= 0 && falta > 0; i--) {
    const tomo = Math.min(falta, antes[i].unidades);
    base.unshift({ unidades: tomo, costo: antes[i].costo });
    falta -= tomo;
  }
  if (falta > 0) base.unshift({ unidades: falta, costo: costoManual });

  return [...base, ...despues.map(({ unidades, costo }) => ({ unidades, costo }))];
}

/**
 * Cuánto costó, por unidad, lo que sale ahora: las próximas `cantidad`
 * unidades de la fila, después de las que ya se fueron.
 *
 * - Una tanda sin costo toma el de la tanda conocida más cercana (la anterior
 *   y, si no hay, la siguiente): un renglón de compra sin importe no hace que
 *   la venta deje de tener costo.
 * - Si sale más de lo que hay (stock negativo: falta un conteo), lo que sobra
 *   va al costo de la última tanda, que es lo que se repone.
 * - Una venta que se lleva unidades de dos tandas paga el promedio de las dos,
 *   redondeado al centavo: la venta guarda UN costo por renglón.
 */
export function costoDeLaSalida(
  tandas: Tanda[],
  hay: number,
  cantidad: number,
): number | null {
  if (!tandas.length || !(cantidad > 0)) return null;

  const costos = tandas.map((t) => t.costo);
  for (let i = 1; i < costos.length; i++) costos[i] ??= costos[i - 1];
  for (let i = costos.length - 2; i >= 0; i--) costos[i] ??= costos[i + 1];
  if (costos[0] == null) return null;

  const total = tandas.reduce((s, t) => s + t.unidades, 0);
  let saltear = Math.max(0, total - hay);
  let falta = cantidad;
  let suma = 0;
  for (let i = 0; i < tandas.length && falta > 1e-9; i++) {
    let disponibles = tandas[i].unidades;
    if (saltear > 0) {
      const salteo = Math.min(saltear, disponibles);
      saltear -= salteo;
      disponibles -= salteo;
    }
    const tomo = Math.min(falta, disponibles);
    if (tomo <= 0) continue;
    suma += tomo * costos[i]!;
    falta -= tomo;
  }
  if (falta > 1e-9) suma += falta * costos[costos.length - 1]!;

  return Math.round(suma / cantidad);
}
