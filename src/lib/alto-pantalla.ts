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

/**
 * El lugar que hay que dejar abajo de lo que se escribe, con el teclado abierto.
 *
 * La barrita del teclado (flechas y ✓) mide unos 70 px y el iPhone a veces la
 * descuenta de la pantalla y a veces no: si no la descontó, flota ENCIMA y tapa
 * los botones (3:52 del 01/01); si la descontó y además se deja lugar, queda un
 * hueco (5:10). Se distingue por cuánto se achicó: el teclado solo come hasta
 * ~346 px y con la barrita, de 360 para arriba. Null = no hay teclado.
 */
export function aireDelTeclado(medido: number, mayorVisto: number): number | null {
  const comido = mayorVisto - medido;
  if (comido <= 80) return null;
  return comido >= 355 ? 8 : 56;
}

let trabado: number | null = null;

export function fijarAltoTrabado(alto: number | null) {
  trabado = alto;
}

/** El alto de la pantalla; con el iPhone trabado, el que tendría que ser. */
export const altoPantalla = () => trabado ?? window.innerHeight;
