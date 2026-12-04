/**
 * Códigos de barras: validarlos y reconocerlos.
 *
 * Viven en su propio archivo y no en `stock.ts` por una razón concreta: el
 * mostrador —que corre en el navegador— necesita `pareceCodigoDeBarras` para
 * no confundir un escaneo con un precio. Importarla de `stock.ts` arrastraba
 * `src/db/client.ts` y con él el driver de Postgres al bundle del cliente, y
 * el build se caía con `module not found`. Acá no hay ninguna dependencia:
 * son dos funciones puras sobre un string.
 */

/**
 * Valida un código de barras por su dígito verificador.
 *
 * Los EAN-13 y EAN-8 llevan el último dígito calculado a partir de los otros,
 * justamente para detectar un dígito mal leído o mal tipeado. Chequearlo es lo
 * que evita el peor caso: un código que "parece" bien, se guarda, y el día que
 * se escanee trae otro producto.
 *
 * Los EAN argentinos arrancan en 779, pero eso NO se exige: en la góndola hay
 * importados y productos con código de otro país.
 */
/**
 * Lo escaneado, en la forma en que se guarda.
 *
 * Los importados de Estados Unidos traen UPC-A: 12 dígitos (Skittles,
 * 040000001638). Es el mismo número que el EAN-13 con un 0 adelante, y así se
 * guarda, para que haya una sola forma de cada código: según el lector, el
 * mismo paquete llega con 12 o con 13 dígitos.
 */
export function normalizarCodigo(codigo: string): string {
  const limpio = codigo.replace(/\D/g, "");
  return limpio.length === 12 ? "0" + limpio : limpio;
}

export function codigoValido(codigo: string): boolean {
  if (!/^\d+$/.test(codigo)) return false;
  if (codigo.length !== 8 && codigo.length !== 13) return false;

  const digitos = [...codigo].map(Number);
  const verificador = digitos.pop()!;
  // De derecha a izquierda, uno de cada dos pesa 3 y el otro 1.
  const suma = digitos
    .reverse()
    .reduce((total, d, i) => total + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10 === verificador;
}

/**
 * ¿Esto lo escribió un lector de códigos y no una persona?
 *
 * La diferencia importa porque el mostrador tiene DOS lecturas para el mismo
 * campo: buscar un producto o cobrar un monto suelto. Un código de barras es
 * una ristra larga de dígitos sin separadores; un precio que alguien tipea
 * tiene como mucho 6 ó 7 dígitos y muchas veces una coma o un punto.
 *
 * Esto NO usa `codigoValido()` a propósito: el dígito verificador sirve para
 * decidir si un código se GUARDA, no para decidir si lo que entró es un
 * escaneo. Un código mal leído sigue siendo un escaneo, y tratarlo como precio
 * es exactamente el accidente que esta función existe para evitar: escanear un
 * producto sin código cargado y terminar con un renglón de miles de millones
 * de pesos en el carrito.
 */
export function pareceCodigoDeBarras(texto: string): boolean {
  return /^\d{8,14}$/.test(texto.trim());
}

/* ── Códigos propios ─────────────────────────────────────────────────────── */

/**
 * El prefijo de los códigos que inventa el kiosco.
 *
 * GS1 reserva los EAN que arrancan en 20–29 para uso interno de cada negocio:
 * ningún fabricante los recibe, así que un código nuestro nunca choca con el
 * de un producto de verdad. Del rango se usa el 200 y no el resto a propósito:
 * las balanzas de fiambrería imprimen 21–29 con el peso o el precio metido
 * adentro del número, y mezclarlos sería leer un precio donde hay un número de
 * serie.
 */
export const PREFIJO_PROPIO = "200";

/** ¿Es un código que generó el kiosco, y no uno de fábrica? */
export function esCodigoPropio(codigo: string | null | undefined): boolean {
  return !!codigo && codigo.length === 13 && codigo.startsWith(PREFIJO_PROPIO);
}

/** El dígito verificador de los primeros 12, como en `codigoValido`. */
function verificadorEan13(doce: string): number {
  const suma = [...doce]
    .map(Number)
    .reverse()
    .reduce((total, d, i) => total + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10;
}

/**
 * El código propio número `n`: 200 + n en nueve cifras + verificador.
 *
 * Correlativo y no al azar: el número dice en qué orden se fueron creando, y
 * dos personas no pueden sacar el mismo "al azar" si la base ya tiene el
 * índice único que los separa (el que pierde reintenta con el siguiente).
 */
export function codigoPropio(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999_999_999) {
    throw new Error("Número de código propio fuera de rango");
  }
  const doce = PREFIJO_PROPIO + String(n).padStart(9, "0");
  return doce + verificadorEan13(doce);
}

/* ── Dibujar un EAN-13 ──────────────────────────────────────────────────── */

// Las tres tablas del estándar: cada dígito es un patrón de 7 módulos.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
// El primer dígito no se dibuja: se codifica en qué tabla (L o G) usa cada
// uno de los seis siguientes.
const PARIDAD = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/**
 * Los 95 módulos de un EAN-13 como string de 0 y 1 (1 = barra).
 *
 * Se arma a mano y no con una librería: son veinte líneas que no cambian
 * desde 1977, y una dependencia para esto es más código para mantener que el
 * código mismo. Devuelve null si el código no es un EAN-13 válido: dibujar un
 * código que no cierra es fabricar una etiqueta que escanea mal.
 */
export function barrasEan13(codigo: string): string | null {
  if (codigo.length !== 13 || !codigoValido(codigo)) return null;
  const d = [...codigo].map(Number);
  const paridad = PARIDAD[d[0]];
  let barras = "101";
  for (let i = 1; i <= 6; i++) {
    barras += (paridad[i - 1] === "L" ? L : G)[d[i]];
  }
  barras += "01010";
  for (let i = 7; i <= 12; i++) barras += R[d[i]];
  return barras + "101";
}
