/**
 * Cómo se VE el nombre de un producto: marca, nombre y tamaño por separado,
 * como una tarjeta de Mercado Libre. Es sólo presentación: el nombre que se
 * guarda (y el que queda en la venta) sigue siendo uno solo y no cambia.
 *
 * Función pura y sin dependencias: se usa también desde componentes de cliente.
 */

export type NombrePartido = {
  marca: string | null;
  nombre: string;
  tamano: string | null;
};

/** Cada patrón se busca al FINAL del texto, pegado a un espacio. */
const PATRONES_TAMANO: RegExp[] = [
  /(?:box|com[uú]n)\s+\d+$/i,
  /\d+(?:[.,]\d+)?\s?(?:kg|gr|g|ml|cc|lts?|l)$/i,
  /x\s?\d+$/i,
  /\d+\s?un(?:idades)?$/i,
  /\((?:caja|pack|bolsa)\)$/i,
];

/** Cigarrillos: «Red Point Green Blue 20». Sólo si no hubo otro tamaño. */
const SUELTO_DE_CIGARRILLOS = /(?:10|12|20)$/;

function sacarTamano(texto: string): { resto: string; tamano: string | null } {
  // Una aclaración final («(soda)», «(unidad)») no es tamaño: se aparta, se
  // busca el tamaño antes y se la vuelve a pegar al nombre.
  const aclaracion = /\s+\((?!caja\)|pack\)|bolsa\))[^)]*\)$/i.exec(texto.trim());
  if (aclaracion) {
    const base = texto.trim().slice(0, aclaracion.index);
    const { resto, tamano } = sacarTamano(base);
    return { resto: `${resto} ${aclaracion[0].trim()}`, tamano };
  }
  let resto = texto.trim();
  const partes: string[] = [];
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const patrones =
      partes.length === 0 ? [...PATRONES_TAMANO, SUELTO_DE_CIGARRILLOS] : PATRONES_TAMANO;
    let encontrado = false;
    for (const patron of patrones) {
      const m = patron.exec(resto);
      if (!m) continue;
      const antes = resto.slice(0, m.index);
      // tiene que ir pegado a un espacio y dejar algo de nombre adelante
      if (!/\s$/.test(antes) || antes.trim() === "") continue;
      partes.unshift(m[0].replace(/^\((.*)\)$/, "$1"));
      resto = antes.trim();
      encontrado = true;
      break;
    }
    if (!encontrado) break;
  }
  return { resto, tamano: partes.length ? partes.join(" ") : null };
}

function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Saca la primera aparición de la marca (palabras enteras); null si no está. */
function sacarMarca(nombre: string, marca: string): string | null {
  const objetivo = normalizar(marca);
  if (!objetivo) return null;
  const tokens = nombre.split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    let acumulado = "";
    for (let j = i; j < tokens.length; j++) {
      acumulado = (acumulado ? acumulado + " " : "") + normalizar(tokens[j]);
      if (acumulado === objetivo) {
        return [...tokens.slice(0, i), ...tokens.slice(j + 1)].join(" ");
      }
      if (acumulado.length > objetivo.length) break;
    }
  }
  return null;
}

function conMayuscula(s: string): string {
  const limpio = s.replace(/\s+/g, " ").trim();
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

export function partirNombre(nombre: string, marca: string | null): NombrePartido {
  const original = nombre.replace(/\s+/g, " ").trim();
  const { resto, tamano } = sacarTamano(original);
  const sinTamano = resto || original;

  const marcaLimpia = marca?.trim() || null;
  if (!marcaLimpia) {
    return { marca: null, nombre: conMayuscula(sinTamano), tamano };
  }
  const sinMarca = sacarMarca(sinTamano, marcaLimpia);
  if (sinMarca === null) {
    // la marca no está escrita en el nombre: se muestra arriba igual
    return { marca: marcaLimpia, nombre: conMayuscula(sinTamano), tamano };
  }
  if (!sinMarca.trim()) {
    // el nombre ERA la marca: no se parte
    return { marca: null, nombre: conMayuscula(sinTamano), tamano };
  }
  return { marca: marcaLimpia, nombre: conMayuscula(sinMarca), tamano };
}
