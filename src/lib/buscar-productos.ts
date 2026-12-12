/**
 * La búsqueda del mostrador, pura y sin base: se corre en el navegador en cada
 * tecla sobre todo el catálogo, así que el índice se arma UNA vez por catálogo
 * y cada búsqueda sólo compara.
 *
 * Primero lo exacto (todas las palabras, o un tamaño escrito distinto: 2,25 /
 * 2250 / 2.25). Sólo si no hay NINGÚN exacto se prueba con errores de tipeo
 * («malboro», «filip», «cocacola», «manao»): así «coca» nunca trae cosas raras
 * y un aproximado nunca se mezcla arriba de un exacto.
 */
import { pareceCodigoDeBarras } from "@/lib/codigos";
import { partirNombre } from "@/lib/nombre-visible";
import { distancia, normalizarNombre } from "@/lib/nombres";
import {
  cantidadDelProducto,
  compararMarcaTamanoSabor,
  tamanoCoincide,
  terminosDeBusqueda,
  type Cantidad,
} from "@/lib/orden-productos";

type Buscable = {
  nombre: string;
  marca: string | null;
  vendidas?: number;
  contenido?: number | null;
  contenidoUnidad?: string | null;
};

export type Indexado<T extends Buscable> = {
  p: T;
  donde: string;
  suyas: string[];
  compacto: string;
  fon: string[];
  marcaFon: string[];
  cantidad: Cantidad | null;
};

/** Cómo suena: «philip» y «filip», «branka» y «branca» quedan iguales. */
export function fonetica(palabra: string): string {
  return palabra
    .replace(/ph/g, "f")
    .replace(/qu/g, "c")
    .replace(/ll/g, "y")
    .replace(/[hw]/g, "")
    .replace(/k/g, "c")
    .replace(/v/g, "b")
    .replace(/z/g, "s")
    .replace(/y/g, "i")
    .replace(/(.)\1+/g, "$1");
}

/** Cuántos errores se toleran según el largo de lo escrito. */
export function tolerancia(largo: number): number {
  return largo <= 3 ? 0 : largo <= 6 ? 1 : 2;
}

export function indexar<T extends Buscable>(productos: T[]): Indexado<T>[] {
  return productos.map((p) => {
    const nombre = normalizarNombre(p.nombre);
    const marca = normalizarNombre(p.marca ?? "");
    const donde = marca ? nombre + " " + marca : nombre;
    const suyas = donde.split(" ");
    return {
      p,
      donde,
      suyas,
      compacto: donde.replace(/ /g, ""),
      fon: suyas.map(fonetica),
      marcaFon: marca ? marca.split(" ").map(fonetica) : [],
      cantidad: cantidadDelProducto(p),
    };
  });
}

/** ¿esta palabra tecleada es (casi) alguna de las del producto? */
function parecida(
  t: string,
  tf: string,
  ix: Indexado<Buscable>,
): "marca" | "nombre" | null {
  const tol = tolerancia(t.length);
  if (t.length < 3 || tf.length < 3) return null;
  // «cocacola» pegado: contra el texto sin espacios
  if (t.length >= 4 && ix.compacto.includes(t)) return "nombre";
  for (let i = 0; i < ix.fon.length; i++) {
    const w = ix.fon[i];
    if (Math.abs(w.length - tf.length) > tol + (w.length > tf.length ? 2 : 0)) continue;
    if (
      w.startsWith(tf) ||
      distancia(tf, w) <= tol ||
      (tf.length >= 4 && distancia(tf, w.slice(0, tf.length)) <= tol)
    ) {
      return ix.marcaFon.includes(w) ? "marca" : "nombre";
    }
  }
  // «cocacola» tipeado con un error: contra el compacto de dos palabras
  if (t.length >= 6) {
    for (let i = 0; i + 1 < ix.fon.length; i++) {
      if (distancia(tf, ix.fon[i] + ix.fon[i + 1]) <= tol) return "nombre";
    }
  }
  return null;
}

export type Resultado<T> = {
  /** en el orden en que se muestran: mejor coincidencia, y dentro marca→tamaño→sabor */
  lista: T[];
  /** el que agrega Enter; null si no hay uno seguro */
  mejor: T | null;
  /** true si no hubo ningún exacto y esto es lo más parecido */
  aproximado: boolean;
  /** «Marlboro», para el «¿Quisiste decir…?» */
  quisisteDecir: string | null;
};

const VACIO = { lista: [], mejor: null, aproximado: false, quisisteDecir: null };

export function buscarProductos<T extends Buscable>(
  indice: Indexado<T>[],
  busqueda: string,
  maximo = 16,
): Resultado<T> {
  const terminos = terminosDeBusqueda(busqueda, normalizarNombre);
  if (!terminos.length) return VACIO;

  const exactos: { p: T; puntaje: number; soloTamano: boolean }[] = [];
  for (const ix of indice) {
    let todos = true;
    let alInicio = true;
    let soloTamano = false;
    for (const t of terminos) {
      if (ix.donde.includes(t.texto)) {
        if (!t.texto.split(" ").every((w) => ix.suyas.some((s) => s.startsWith(w)))) {
          alInicio = false;
        }
      } else if (t.tamanos && tamanoCoincide(ix.cantidad, t.tamanos)) {
        soloTamano = true;
      } else {
        todos = false;
        break;
      }
    }
    if (todos) exactos.push({ p: ix.p, puntaje: alInicio ? 0 : 1, soloTamano });
  }

  const ordenar = (
    xs: { p: T; puntaje: number; soloTamano: boolean }[],
  ): { p: T; puntaje: number; soloTamano: boolean }[] =>
    xs.sort(
      (a, b) =>
        a.puntaje - b.puntaje ||
        (b.p.vendidas ?? 0) - (a.p.vendidas ?? 0) ||
        a.p.nombre.localeCompare(b.p.nombre),
    );

  const mostrar = (xs: { p: T; puntaje: number; soloTamano: boolean }[]) => {
    const recorte = ordenar(xs).slice(0, maximo);
    const porTier = new Map<number, T[]>();
    for (const x of recorte) porTier.set(x.puntaje, [...(porTier.get(x.puntaje) ?? []), x.p]);
    const lista = [...porTier.entries()]
      .sort((a, b) => a[0] - b[0])
      .flatMap(([, l]) => [...l].sort(compararMarcaTamanoSabor));
    return { recorte, lista };
  };

  if (exactos.length) {
    const { recorte, lista } = mostrar(exactos);
    // un número que sólo coincidió por tamaño no es «el de 1,5 L»: es un monto
    const mejor = recorte.find((x) => !x.soloTamano)?.p ?? null;
    return { lista, mejor, aproximado: false, quisisteDecir: null };
  }

  // Un escaneo o un número suelto nunca se corrige: un código parecido es OTRO producto.
  if (pareceCodigoDeBarras(busqueda) || terminos.some((t) => t.tamanos)) return VACIO;

  const tf = terminos.map((t) => ({ t: t.texto.replace(/ /g, ""), f: fonetica(t.texto.replace(/ /g, "")) }));
  const aprox: { p: T; puntaje: number; soloTamano: boolean }[] = [];
  let via: "marca" | "nombre" = "nombre";
  for (const ix of indice) {
    let ok = true;
    let primera: "marca" | "nombre" | null = null;
    let exacta = 0;
    for (const x of tf) {
      const r = parecida(x.t, x.f, ix);
      if (!r) {
        ok = false;
        break;
      }
      primera ??= r;
      if (ix.fon.includes(x.f)) exacta++;
    }
    if (ok) {
      // más palabras idénticas = más arriba; el resto, ordenado por ventas
      aprox.push({ p: ix.p, puntaje: tf.length - exacta, soloTamano: false });
      if (aprox.length === 1) via = primera ?? "nombre";
    }
  }
  if (!aprox.length) return VACIO;
  ordenar(aprox);
  const arriba = aprox[0].p;
  const partido = partirNombre(arriba.nombre, arriba.marca);
  const quisisteDecir =
    via === "marca" && arriba.marca ? arriba.marca : partido.marca ?? partido.nombre;
  const { lista } = mostrar(aprox);
  return { lista, mejor: null, aproximado: true, quisisteDecir };
}
