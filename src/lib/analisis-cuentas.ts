/**
 * Las cuentas chicas del análisis de ventas. Puras (sin base ni servidor) para
 * poder usarlas desde pantallas de cliente y probarlas sueltas.
 */

/**
 * «% arriba del costo»: así lo piensa Agus (costo × 1,4 = «40%»), no como
 * porcentaje del precio. Se calcula sólo con lo que tiene costo congelado:
 * ganancia / costo. Sin costo (o costo cero) no se sabe: null, nunca cero.
 */
export function porcentajeArribaDelCosto(
  gananciaCentavos: number | null,
  costoCentavos: number,
): number | null {
  if (gananciaCentavos == null || costoCentavos <= 0) return null;
  return (gananciaCentavos / costoCentavos) * 100;
}

/** Ganancia por unidad, sobre las unidades que tenían costo. null si no se sabe. */
export function gananciaPorUnidad(
  gananciaCentavos: number | null,
  unidadesConCosto: number,
): number | null {
  if (gananciaCentavos == null || unidadesConCosto <= 0) return null;
  return gananciaCentavos / unidadesConCosto;
}

/**
 * Las horas del mapa en orden de jornada: la jornada corta a las 6, así que
 * se lee 6, 7 … 23, 0 … 5 y la madrugada queda al final.
 */
export function ordenDeJornada(corteHoras = 6): number[] {
  return Array.from({ length: 24 }, (_, i) => (corteHoras + i) % 24);
}
