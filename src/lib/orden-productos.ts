/**
 * Orden y agrupado de productos para las grillas y la búsqueda del mostrador:
 * marca → tamaño (de menor a mayor) → sabor. Funciones puras, sin base.
 */
import { partirNombre } from "@/lib/nombre-visible";

export type Cantidad = { familia: "vol" | "masa"; base: number };

type ConNombre = {
  nombre: string;
  marca: string | null;
  contenido?: number | null;
  contenidoUnidad?: string | null;
};

const FACTOR: Record<string, Cantidad & { f: number }> = {
  ml: { familia: "vol", base: 0, f: 1 },
  cc: { familia: "vol", base: 0, f: 1 },
  l: { familia: "vol", base: 0, f: 1000 },
  lt: { familia: "vol", base: 0, f: 1000 },
  lts: { familia: "vol", base: 0, f: 1000 },
  g: { familia: "masa", base: 0, f: 1 },
  gr: { familia: "masa", base: 0, f: 1 },
  kg: { familia: "masa", base: 0, f: 1000 },
};

/** «2,25 L», «600ml», «1.5 lt», «500 gr» → ml o g comparables. */
export function cantidadDeTexto(texto: string): Cantidad | null {
  const m = /(\d+(?:[.,]\d+)?)\s?(kg|gr|g|ml|cc|lts?|l)\b/i.exec(texto.trim());
  if (!m) return null;
  const u = FACTOR[m[2].toLowerCase()];
  const n = parseFloat(m[1].replace(",", "."));
  if (!u || !isFinite(n)) return null;
  return { familia: u.familia, base: Math.round(n * u.f) };
}

/** El contenido guardado manda; si no viene, se lee del final del nombre. */
export function cantidadDelProducto(p: ConNombre): Cantidad | null {
  if (p.contenido != null && (p.contenidoUnidad === "ml" || p.contenidoUnidad === "gr")) {
    return { familia: p.contenidoUnidad === "ml" ? "vol" : "masa", base: p.contenido };
  }
  const partido = partirNombre(p.nombre, p.marca);
  return partido.tamano ? cantidadDeTexto(partido.tamano) : null;
}

/** Lo escrito en la búsqueda como tamaño: «2,25», «2250», «600 ml», «1.5». */
function candidatosDeTamano(numero: string, unidad: string | null): number[] {
  const n = parseFloat(numero.replace(",", "."));
  if (!isFinite(n) || n <= 0) return [];
  if (unidad) {
    const u = FACTOR[unidad.toLowerCase()];
    return u ? [Math.round(n * u.f)] : [];
  }
  // sin unidad: ml/g tal cual, o litros/kilos si es chico («2,25» → 2250)
  const c = [Math.round(n)];
  if (n < 100) c.push(Math.round(n * 1000));
  return c;
}

export type TerminoBuscado = {
  /** cómo se busca como texto (normalizado, con espacios) */
  texto: string;
  /** si parece un tamaño: las cantidades (ml/g) que podría ser */
  tamanos: number[] | null;
};

/**
 * Parte lo escrito en términos. Un número suelto, o seguido de su unidad
 * («600 ml», «2,25 l»), se entiende además como tamaño.
 */
export function terminosDeBusqueda(
  busqueda: string,
  normalizar: (s: string) => string,
): TerminoBuscado[] {
  const piezas = busqueda.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out: TerminoBuscado[] = [];
  for (let i = 0; i < piezas.length; i++) {
    const pegado = /^(\d+(?:[.,]\d+)?)(kg|gr|g|ml|cc|lts?|l)?$/.exec(piezas[i]);
    if (!pegado) {
      const t = normalizar(piezas[i]);
      if (t) out.push({ texto: t, tamanos: null });
      continue;
    }
    let unidad = pegado[2] ?? null;
    let texto = piezas[i];
    const sig = piezas[i + 1];
    if (!unidad && sig && FACTOR[sig]) {
      unidad = sig;
      texto += " " + sig;
      i++;
    }
    out.push({ texto: normalizar(texto), tamanos: candidatosDeTamano(pegado[1], unidad) });
  }
  return out;
}

export function tamanoCoincide(c: Cantidad | null, candidatos: number[]): boolean {
  return c != null && candidatos.includes(c.base);
}

function porMarca(a: ConNombre, b: ConNombre): number {
  if (!a.marca !== !b.marca) return a.marca ? -1 : 1; // sin marca al final
  return (a.marca ?? "").localeCompare(b.marca ?? "", "es");
}

/** Marca → tamaño (menor a mayor, sin tamaño al final) → sabor. */
export function compararMarcaTamanoSabor(a: ConNombre, b: ConNombre): number {
  const m = porMarca(a, b);
  if (m) return m;
  const ca = cantidadDelProducto(a);
  const cb = cantidadDelProducto(b);
  if (!ca !== !cb) return ca ? -1 : 1;
  if (ca && cb) {
    if (ca.familia !== cb.familia) return ca.familia === "vol" ? -1 : 1;
    if (ca.base !== cb.base) return ca.base - cb.base;
  }
  return partirNombre(a.nombre, a.marca).nombre.localeCompare(
    partirNombre(b.nombre, b.marca).nombre,
    "es",
  );
}

/**
 * Agrupa por marca (ya ordenado). Si hay menos de `minimo` marcas distintas
 * no vale la pena el subtítulo: un solo grupo sin título. Los sin marca van
 * al final, en «Otras».
 */
export function agruparPorMarca<T extends ConNombre>(
  lista: T[],
  minimo = 3,
): { titulo: string | null; productos: T[] }[] {
  const ordenada = [...lista].sort(compararMarcaTamanoSabor);
  const marcas = new Set(ordenada.map((p) => p.marca).filter(Boolean));
  if (marcas.size < minimo) return [{ titulo: null, productos: ordenada }];
  const grupos: { titulo: string | null; productos: T[] }[] = [];
  for (const p of ordenada) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.titulo === (p.marca ? p.marca : "Otras")) ultimo.productos.push(p);
    else grupos.push({ titulo: p.marca ? p.marca : "Otras", productos: [p] });
  }
  return grupos;
}

/*
 * Columnas por formato para los resultados del buscador (pedido de Agus, 13/12):
 * buscando «red po» se ve de un golpe qué es de 10/12, qué de 20 y qué box 20,
 * en vez de leer renglón por renglón. Sólo cigarrillos y bebidas tienen un
 * formato que se reconoce sin adivinar; lo demás va a «Otros».
 */
type ConFormato = ConNombre & {
  rubro?: string | null;
  precioOtroMedioCentavos?: number | null;
};

const COLUMNAS = [
  "De 10 / 12",
  "De 20",
  "Box 20",
  "Sueltos",
  "Chicas",
  "Medianas",
  "Grandes",
  "Otros",
] as const;
export type ColumnaFormato = (typeof COLUMNAS)[number];

function esCigarrillo(p: ConFormato): boolean {
  // Sólo el cigarrillo tiene precio fijo por otro medio (el del cartel de MP).
  return p.rubro === "Cigarrillos" || p.precioOtroMedioCentavos != null;
}

/** En qué columna va un producto; «Otros» si no tiene un formato claro. */
export function columnaDeFormato(p: ConFormato): ColumnaFormato {
  const n = p.nombre.toLowerCase().trim();
  if (esCigarrillo(p)) {
    if (/\bsuelto/.test(n)) return "Sueltos";
    if (/\bbox\s*20$/.test(n)) return "Box 20";
    if (/(?:\bx\s?10|\b10|\b12)$/.test(n)) return "De 10 / 12";
    if (/\b20$/.test(n)) return "De 20";
    return "Otros";
  }
  const c = cantidadDelProducto(p);
  if (c && c.familia === "vol") {
    if (c.base <= 600) return "Chicas";
    if (c.base < 2000) return "Medianas";
    return "Grandes";
  }
  return "Otros";
}

/**
 * Reparte la lista (ya ordenada) en columnas, en un orden fijo. Devuelve null
 * si no vale la pena: menos de dos columnas con un formato reconocido, o más
 * «Otros» que reconocidos (la búsqueda no era de cigarrillos ni de bebidas).
 */
export function columnasPorFormato<T extends ConFormato>(
  lista: T[],
): { titulo: ColumnaFormato; productos: T[] }[] | null {
  const por = new Map<ColumnaFormato, T[]>();
  for (const p of lista) {
    const c = columnaDeFormato(p);
    const l = por.get(c);
    if (l) l.push(p);
    else por.set(c, [p]);
  }
  const reconocidas = [...por.keys()].filter((c) => c !== "Otros");
  const otros = por.get("Otros")?.length ?? 0;
  if (reconocidas.length < 2 || otros > lista.length - otros) return null;
  return COLUMNAS.filter((c) => por.has(c)).map((c) => ({ titulo: c, productos: por.get(c)! }));
}
