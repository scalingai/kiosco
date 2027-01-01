/*
 * El alto de verdad de la pantalla en la app instalada.
 *
 * En el iPhone, después de cerrar el teclado, lo anclado a la pantalla a veces
 * sigue midiendo como si el teclado estuviera abierto: el paisaje se corta a la
 * mitad y «+ Venta» queda flotando en el medio (Agus, 01/01). Se recuerda el alto
 * más grande visto con ese ancho; si no se está escribiendo y falta un pedazo, es
 * eso. Cuánto falta va en `--sobra` y lo usa `globals.css`.
 */

/** Cuánto le falta al alto medido, o 0 si está bien. */
export function altoQueFalta(medido: number, mayorVisto: number, escribiendo: boolean): number {
  const falta = mayorVisto - medido;
  // Menos de 80 px no es un teclado.
  return !escribiendo && falta > 80 ? falta : 0;
}

let trabado: number | null = null;

export function fijarAltoTrabado(alto: number | null) {
  trabado = alto;
}

/** El alto de la pantalla; con el iPhone trabado, el que tendría que ser. */
export const altoPantalla = () => trabado ?? window.innerHeight;
