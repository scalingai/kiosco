/**
 * Lo que Claudio ENTIENDE (26/12, pedido de Agus: «Claudio, anotá la venta de
 * un Speed chiquito en efectivo»). Pura: entra el texto que devolvió el
 * reconocimiento de voz y sale qué hacer. No habla, no escucha y no escribe:
 * eso es de `oido.ts` y `Claudio.tsx`.
 *
 * Un audio nunca escribe directo: siempre hay una vuelta de confirmación. Lo
 * que no se entiende se pregunta, y ante la duda la venta NO se anota.
 */

export type VendiblePorVoz = {
  id: string;
  nombre: string;
  precioVentaCentavos: number | null;
  vendidas: number;
};
/** El buscador del mostrador (`buscarProductos`), inyectado para poder probar esto solo. */
export type Buscar<T> = (texto: string) => { lista: T[]; aproximado: boolean };

export type MedioPorVoz = "efectivo" | "mercadopago" | "posnet";
export type Linea<T> = { producto: T; cantidad: number };
/** Se pidió algo que coincide con varios: hay que preguntar cuál. */
export type Duda<T> = { opciones: T[]; cantidad: number; dicho: string };

export type Pedido<T> = {
  lineas: Linea<T>[];
  dudas: Duda<T>[];
  medio: MedioPorVoz | null;
  /** palabras que no son de ningún producto */
  sinEntender: string[];
};

/** Minúsculas y sin tildes; los decimales («2,25») quedan como «2.25». */
export function limpiar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d)[.,](\d{3})(?!\d)/g, "$1$2")
    .replace(/(\d)[.,](\d)/g, "$1<$2")
    .replace(/[^a-z0-9<+\s]/g, " ")
    .replace(/</g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cómo escribe Chrome «Claudio» cuando no lo agarra bien. */
const LLAMADO = /(?:^|\s)(?:claudio|claudios|clau dio|cloudio|claudeo|laudio|claudia)(?=\s|$)/g;

/** Lo que se dijo después del último «Claudio», o null si no lo nombraron. */
export function despuesDelLlamado(texto: string): string | null {
  const limpio = limpiar(texto);
  let fin = -1;
  for (const m of limpio.matchAll(LLAMADO)) fin = (m.index ?? 0) + m[0].length;
  return fin < 0 ? null : limpio.slice(fin).trim();
}

/** Terminó en el aire («un speed y…»): conviene esperar un poco más. */
export function quedoColgado(texto: string): boolean {
  return /(?:^|\s)(?:y|e|de|del|en|con|por|un|una|dos|tres|el|la|los|las|a|mas|anota|anotar|venta)$/.test(limpiar(texto));
}

const SI = /^(?:si|dale|ok|okey|okay|listo|anotalo|anotala|anota|confirmo|confirmado|confirmar|perfecto|joya|de una|obvio|correcto|exacto|esta bien|claro|mandale|va|eso|bien|cobralo|cobrala|buenisimo)(?:\s|$)/;
const NO = /^(?:no|nop|cancela|cancelar|cancelalo|cancelala|deja|dejalo|dejala|para|nada|olvidalo|olvidate|borralo|borrala|sali|basta)(?:\s|$)/;
export const esSi = (t: string) => SI.test(limpiar(t).replace(/^(?:claudio|bueno|eh|ah|y|che)\s+/, ""));
export const esNo = (t: string) => NO.test(limpiar(t).replace(/^(?:claudio|bueno|eh|ah|che)\s+/, ""));

const MEDIOS: [RegExp, MedioPorVoz][] = [
  [/\b(?:con|por|en|a)?\s*(?:el\s+|la\s+)?(?:posnet|posne|post net|pos net|debito|credito|tarjeta(?: de (?:debito|credito))?)\b/, "posnet"],
  [/\b(?:con|por|en|a)?\s*(?:el\s+|la\s+)?(?:mercado\s*pago|mercadopago|transferencia|transfer|transfirio|transfiere|qr|mp|billetera)\b/, "mercadopago"],
  [/\b(?:con|por|en|al?)?\s*(?:el\s+)?(?:efectivo|efetivo|contado|cash|billete)\b/, "efectivo"],
];

/** Saca el medio de pago del texto. */
export function separarMedio(texto: string): { texto: string; medio: MedioPorVoz | null } {
  for (const [regla, medio] of MEDIOS) {
    if (regla.test(texto)) return { medio, texto: texto.replace(regla, " ").replace(/\s+/g, " ").trim() };
  }
  return { texto, medio: null };
}

/** Lo que en el mostrador se dice de una forma y en la ficha está de otra. */
const DICHOS: [RegExp, string][] = [
  [/\bmedia docena(?: de)?\b/g, "6"],
  [/\buna docena(?: de)?\b/g, "12"],
  [/\bun par(?: de)?\b/g, "2"],
  [/\b(?:uno|un|1) (?:litro )?y medio\b|\blitro y medio\b/g, "1.5"],
  [/\b(?:uno|un|1) (?:litro )?(?:y )?tres cuartos\b|\buno setenta y cinco\b/g, "1.75"],
  [/\b(?:dos|2) (?:litros )?y (?:un )?cuarto\b|\bdos veinticinco\b/g, "2.25"],
  [/\b(?:dos|2) (?:litros )?y medio\b/g, "2.5"],
  [/\bmedio litro\b/g, "500"],
  // Pegado («2kg»): suelto, el número se leería como cantidad.
  [/\b(?:de|por) (?:un |1 )?litro\b/g, "1l"],
  [/\b(?:de )?(?:dos|2) litros\b/g, "2l"],
  [/\bde (?:un |1 )?kilo\b/g, "1kg"],
  [/\b(?:de )?(?:dos|2) kilos\b/g, "2kg"],
  [/\b(?:de )?(?:tres|3) kilos\b/g, "3kg"],
  [/\b(?:de )?(?:cuatro|4) kilos\b/g, "4kg"],
  [/\bsiete diez\b|\bsetecientos diez\b|\bsiete 10\b/g, "710"],
  [/\bcuatro setenta y tres\b|\bcuatrocientos setenta y tres\b/g, "473"],
  [/\bseiscientos\b/g, "600"],
  [/\bquinientos\b/g, "500"],
  [/\bde diez\b/g, "10"],
  [/\bde doce\b/g, "12"],
  [/\bde veinte\b/g, "20"],
  [/\b(coca|coca cola|sprite|fanta|monster|cola|manaos) (?:cero|sin azucar)\b/g, "$1 zero"],
  [/\b(?:espid|spid|espit|speedy|spit|es pid|speeds)\b/g, "speed"],
  [/\b(?:esmirnof|smirnof|esmirnoff|smirno)\b/g, "smirnoff"],
  [/\b(?:esprait|sprait|esprite)\b/g, "sprite"],
  [/\b(?:malboro|marboro|malborito|marlborito)\b/g, "marlboro"],
  [/\b(?:chiquitit|chiquit|pequen|chic)[oa]s?\b/g, "chico"],
  [/\b(?:grandot[ea]|grandecit[oa])s?\b/g, "grande"],
  [/\blatitas?\b/g, "lata"],
  [/\bpanchitos?\b/g, "pancho"],
  [/\bbirras?\b/g, "cerveza"],
];

const CANTIDADES: Record<string, number> = {
  un: 1, una: 1, uno: 1, otro: 1, otra: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6,
  siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
};
const UNEN = new Set(["y", "e", "mas", "tambien", "ademas", "con", "luego", "despues"]);
const VACIAS = new Set(["de", "del", "el", "la", "los", "las", "sabor"]);
/** palabras que sobran y no hay que reportar como «no encontré» */
const RELLENO = new Set([
  ...UNEN, ...VACIAS, "por", "favor", "porfa", "che", "eh", "bueno", "gracias", "amigo", "claudio", "ahi",
  "unos", "unas", "nada", "me", "lo", "le", "se", "a", "al", "que", "en", "no", "si", "para", "ese", "esa", "eso", "venta", "ventas", "va", "van",
  ...Object.keys(CANTIDADES),
]);

const ARRANQUE =
  /^(?:(?:che|por favor|porfa|dale|a ver|bueno|eh|quiero|necesito|hola|amigo|me|podes|podrias)\s+)*(?:(?:anot|carg|pon|agreg|sum|registr|marc|hac|cobr)(?:a|e|ar|er|ame|eme|alo|ala|arme|erme|ate)|vendi|vendimos|vendio|vende|vendo|se (?:llevo|llevaron|lleva)|lleva|llevo|sale)?\s*(?:(?:la|una|otra|nueva|esta)\s+)*(?:ventas?|vendimos)?\s*(?:de\s+)?/;

function singular(palabra: string): string {
  if (palabra.length > 4 && palabra.endsWith("es") && /[lnrsd]es$/.test(palabra)) return palabra.slice(0, -2);
  return palabra.length > 3 && palabra.endsWith("s") ? palabra.slice(0, -1) : palabra;
}
const sinDiminutivo = (p: string) => (p.length > 5 ? p.replace(/(?:c)?it([oa])$/, "$1") : p);

function buscarDicho<T>(palabras: string[], buscar: Buscar<T>): { lista: T[]; aproximado: boolean } | null {
  const base = palabras.filter((p) => !VACIAS.has(p));
  const sinCon = base.filter((p) => p !== "con");
  const formas = [base, sinCon, sinCon.map(singular), sinCon.map((p) => sinDiminutivo(singular(p)))];
  const vistas = new Set<string>();
  let aprox: { lista: T[]; aproximado: boolean } | null = null;
  for (const forma of formas) {
    const texto = forma.join(" ");
    // Una letra suelta o un número pelado no nombran a nadie.
    if (!texto || vistas.has(texto) || !/[a-z]{3}/.test(texto)) continue;
    vistas.add(texto);
    const r = buscar(texto);
    if (!r.lista.length) continue;
    if (!r.aproximado) return r;
    // Lo parecido sirve para «malboro», no para que «kilos» sea «Celosas»:
    // sólo con palabras largas, y si no apunta a pocas cosas no dice nada.
    if (forma.every((x) => x.length >= 6 || /\d/.test(x) || buscar(x).lista.length > 0 && !buscar(x).aproximado) && r.lista.length <= 6) aprox ??= r;
  }
  return aprox;
}

/** De varios que coinciden: el único, o el que se vende muchísimo más. Si no, null. */
export function elSeguro<T extends VendiblePorVoz>(lista: T[]): T | null {
  if (lista.length === 1) return lista[0];
  const [a, b] = [...lista].sort((x, y) => y.vendidas - x.vendidas);
  return a && a.vendidas >= 5 && a.vendidas >= 4 * b.vendidas ? a : null;
}

/**
 * Parte lo dicho en productos con su cantidad. No hay comas en lo que devuelve
 * el reconocimiento («un speed chico dos marlboro y una coca»), así que se
 * prueban todos los cortes y gana el que deja menos palabras sin explicar con
 * menos pedazos: «crema y cebolla» queda entero porque existe como producto.
 */
export function entenderPedido<T extends VendiblePorVoz>(dicho: string, buscar: Buscar<T>): Pedido<T> {
  const separado = separarMedio(limpiar(dicho));
  let texto = separado.texto.replace(ARRANQUE, "");
  for (const [regla, por] of DICHOS) texto = texto.replace(regla, por);
  const p = texto.split(" ").filter(Boolean).slice(0, 40);
  const n = p.length;

  type Corte = { costo: number; desde: number; hallado: { cantidad: number; palabras: string[]; lista: T[] } | null };
  const mejor: Corte[] = [{ costo: 0, desde: -1, hallado: null }];
  const memoria = new Map<string, { lista: T[]; aproximado: boolean } | null>();
  for (let j = 1; j <= n; j++) {
    const suelta = p[j - 1];
    mejor[j] = { costo: mejor[j - 1].costo + (RELLENO.has(suelta) ? 0.2 : 4), desde: j - 1, hallado: null };
    for (let i = Math.max(0, j - 9); i < j; i++) {
      let k = i;
      if (UNEN.has(p[k])) k++;
      let cantidad = 1;
      const numero = CANTIDADES[p[k]] ?? (/^\d{1,2}$/.test(p[k] ?? "") ? Number(p[k]) : null);
      if (numero && k + 1 < j) {
        cantidad = numero;
        k++;
      }
      while (k < j && VACIAS.has(p[k])) k++;
      const palabras = p.slice(k, j);
      const ultima = palabras.at(-1);
      if (!ultima || UNEN.has(ultima) || VACIAS.has(ultima) || UNEN.has(palabras[0])) continue;
      const clave = palabras.join(" ");
      let r = memoria.get(clave);
      if (r === undefined) memoria.set(clave, (r = buscarDicho(palabras, buscar)));
      if (!r) continue;
      const costo = mejor[i].costo + (r.aproximado ? 3 : 1);
      if (costo < mejor[j].costo) mejor[j] = { costo, desde: i, hallado: { cantidad, palabras, lista: r.lista } };
    }
  }

  const lineas: Linea<T>[] = [];
  const dudas: Duda<T>[] = [];
  const sinEntender: string[] = [];
  for (let j = n; j > 0; j = mejor[j].desde) {
    const h = mejor[j].hallado;
    if (!h) {
      if (!RELLENO.has(p[j - 1])) sinEntender.unshift(p[j - 1]);
      continue;
    }
    const seguro = elSeguro(h.lista);
    if (seguro) lineas.unshift({ producto: seguro, cantidad: h.cantidad });
    else {
      const opciones = [...h.lista].sort((a, b) => b.vendidas - a.vendidas);
      dudas.unshift({ opciones, cantidad: h.cantidad, dicho: h.palabras.join(" ") });
    }
  }
  return { lineas: juntar(lineas), dudas, medio: separado.medio, sinEntender };
}

/** Lo mismo dicho dos veces es una línea con dos. */
export function juntar<T extends { id: string }>(lineas: Linea<T>[]): Linea<T>[] {
  const out: Linea<T>[] = [];
  for (const l of lineas) {
    const ya = out.find((x) => x.producto.id === l.producto.id);
    if (ya) ya.cantidad += l.cantidad;
    else out.push({ ...l });
  }
  return out;
}

/** Contestan «la de 600», «la primera», «lata»: cuál de las opciones es. */
export function elegirOpcion<T extends VendiblePorVoz>(dicho: string, opciones: T[]): T[] {
  let texto = limpiar(dicho);
  if (/^(?:la |el )?(?:primer[oa]?|numero uno)$/.test(texto)) return opciones.slice(0, 1);
  if (/^(?:la |el )?(?:segund[oa]|numero dos)$/.test(texto)) return opciones.slice(1, 2);
  if (/^(?:la |el )?(?:tercer[oa]?|numero tres|ultim[oa])$/.test(texto)) return opciones.slice(2, 3);
  for (const [regla, por] of DICHOS) texto = texto.replace(regla, por);
  const palabras = texto.split(" ").filter((p) => p && !RELLENO.has(p)).map((p) => p.replace(".", " "));
  if (!palabras.length) return [];
  const puntos = opciones.map((o) => {
    const nombre = ` ${limpiar(o.nombre).replace(/\./g, " ")} `;
    return palabras.filter((p) => nombre.includes(` ${p}`) || nombre.includes(` ${singular(p)}`)).length;
  });
  const maximo = Math.max(...puntos);
  return maximo ? opciones.filter((_, i) => puntos[i] === maximo) : [];
}

/* ── La charla ───────────────────────────────────────────────────────────── */

export type Charla<T> = {
  fase: "nada" | "cual" | "medio" | "confirmar" | "anular";
  lineas: Linea<T>[];
  dudas: Duda<T>[];
  medio: MedioPorVoz | null;
  sinEntender: string[];
};
export const charlaVacia = <T,>(): Charla<T> => ({ fase: "nada", lineas: [], dudas: [], medio: null, sinEntender: [] });

export type Paso<T> =
  | { que: "cual"; duda: Duda<T> }
  | { que: "medio" }
  | { que: "confirmar" }
  | { que: "guardar" }
  | { que: "cancelar" }
  | { que: "precio"; productos: T[] }
  | { que: "vendido" }
  | { que: "pedirAnular" }
  | { que: "anular" }
  | { que: "ayuda" }
  /** no es una venta ni un precio: que lo conteste el asistente */
  | { que: "agente" }
  | { que: "apagar" }
  | { que: "noEncontre"; dicho: string }
  | { que: "noEntendi" };

/** «¿qué hay que pedir?», «anotá que mañana viene Edgardo», «recordame…» */
const PARA_EL_AGENTE =
  /^(?:(?:che|bueno|por favor|dale|a ver|eh|y)\s+)*(?:que|quien|quienes|como|cuando|donde|cual|cuales|cuant[oa]s?|decime|contame|avisa|avisame|avisale|recorda|recordame|acordate|preguntale|preguntame|manda|mandale|mandame|fijate|busca|buscame|explicame|ayudame|hay|tenemos|tengo que|podes|podrias|necesito que|quiero que|quiero saber|(?:anota|anotame|carga|pone|poneme) que|hola|gracias)\b/;
const APAGATE =
  /^(?:(?:che|bueno|por favor|dale|ya)\s+)*(?:apagate|desactivate|desconectate|dormite|(?:apaga|apagar|desactiva|desactivar|corta) (?:el |la |tu )?(?:modo (?:de )?voz|voz|microfono)|(?:deja|para) de escuchar(?:me|nos)?|no escuches mas)\b/;
/** Arranca pidiendo una venta: si el producto no aparece se dice, no se manda a pensar. */
const ES_VENTA = /^(?:(?:che|bueno|por favor|dale|a ver|eh|y)\s+)*(?:anota|anotame|anotar|carga|cargame|agrega|suma|vendi|vendimos|vende|cobra|cobrame|la venta|una venta)\b/;

type Vuelta<T> = { charla: Charla<T>; paso: Paso<T> };

/** Con lo que hay, qué falta preguntar. */
function seguir<T>(c: Charla<T>): Vuelta<T> {
  if (c.dudas.length) return { charla: { ...c, fase: "cual" }, paso: { que: "cual", duda: c.dudas[0] } };
  if (!c.medio) return { charla: { ...c, fase: "medio" }, paso: { que: "medio" } };
  return { charla: { ...c, fase: "confirmar" }, paso: { que: "confirmar" } };
}

/** Un turno: lo que se dijo y en qué estaba la charla → cómo sigue. */
export function turno<T extends VendiblePorVoz>(charla: Charla<T>, dicho: string, buscar: Buscar<T>): Vuelta<T> {
  const texto = limpiar(dicho);
  const nada = charlaVacia<T>();

  if (charla.fase === "anular") {
    return esSi(texto) ? { charla: nada, paso: { que: "anular" } } : { charla: nada, paso: { que: "cancelar" } };
  }

  if (charla.fase === "nada") {
    if (!texto) return { charla: nada, paso: { que: "ayuda" } };
    if (APAGATE.test(texto)) return { charla: nada, paso: { que: "apagar" } };
    if (/\b(?:anula|anular|borra|borrar|cancela|cancelar|deshace|saca)\b.*\b(?:ultima|ultimo|venta)\b/.test(texto)) {
      return { charla: { ...nada, fase: "anular" }, paso: { que: "pedirAnular" } };
    }
    if (esNo(texto)) return { charla: nada, paso: { que: "cancelar" } };
    if (/\bcuanto (?:vendimos|vendi|llevamos|hicimos|va|vamos|se vendio)\b|\bcomo venimos\b/.test(texto)) {
      return { charla: nada, paso: { que: "vendido" } };
    }
    const precio = /\b(?:cuanto (?:sale|salen|esta|estan|vale|valen|cuesta|cuestan|es|cobro|cobramos)|que precio (?:tiene|tienen)|precio)\b(.*)/.exec(texto);
    if (precio) {
      const r = entenderPedido(precio[1], buscar);
      const productos = [...r.lineas.map((l) => l.producto), ...r.dudas.flatMap((d) => d.opciones.slice(0, 3))];
      return productos.length
        ? { charla: nada, paso: { que: "precio", productos } }
        : { charla: nada, paso: { que: "noEncontre", dicho: precio[1].trim() } };
    }
    if (PARA_EL_AGENTE.test(texto)) return { charla: nada, paso: { que: "agente" } };
    const r = entenderPedido(texto, buscar);
    if (!r.lineas.length && !r.dudas.length && !ES_VENTA.test(texto)) return { charla: nada, paso: { que: "agente" } };
    if (!r.lineas.length && !r.dudas.length) {
      return { charla: nada, paso: r.sinEntender.length ? { que: "noEncontre", dicho: r.sinEntender.join(" ") } : { que: "noEntendi" } };
    }
    return seguir({ ...nada, ...r });
  }

  // De acá para abajo hay una venta a medio armar.
  if (charla.fase === "cual") {
    const [duda, ...resto] = charla.dudas;
    const { texto: sinMedio, medio } = separarMedio(texto);
    const elegidas = elegirOpcion(sinMedio, duda.opciones);
    const conMedio = { ...charla, medio: medio ?? charla.medio };
    const una = elegidas.length ? elSeguro(elegidas) : null;
    if (una) {
      return seguir({ ...conMedio, dudas: resto, lineas: juntar([...charla.lineas, { producto: una, cantidad: duda.cantidad }]) });
    }
    if (elegidas.length && elegidas.length < duda.opciones.length) {
      return seguir({ ...conMedio, dudas: [{ ...duda, opciones: elegidas }, ...resto] });
    }
    if (esNo(texto)) return { charla: nada, paso: { que: "cancelar" } };
    return { charla, paso: { que: "noEntendi" } };
  }

  const { texto: sinMedio, medio } = separarMedio(texto);
  const cambioDeMedio = medio && medio !== charla.medio;

  // «¿Efectivo o Mercado Pago?» — «efectivo»: con eso alcanza, ya se cantó el
  // total. Con otro medio cambia el precio del cigarrillo: se canta de nuevo.
  if (charla.fase === "medio" && medio && !/[a-z]{3}/.test(sinMedio.replace(SI, "").replace(/\b(?:fue|era|es|pago|paga|pagaron)\b/g, ""))) {
    const lista = { ...charla, medio };
    return medio === "efectivo" ? { charla: lista, paso: { que: "guardar" } } : seguir(lista);
  }
  if (cambioDeMedio && !/[a-z]{4}/.test(sinMedio.replace(NO, "").replace(SI, ""))) return seguir({ ...charla, medio });
  if (charla.fase === "confirmar" && esSi(texto) && sinMedio.split(" ").length <= 4) return { charla, paso: { que: "guardar" } };

  // «no, eran dos»: corrige la cantidad si hay una sola cosa.
  const eran = /\b(?:eran|son|fueron|era|es)\s+(\w+)$/.exec(sinMedio);
  const cuantos = eran ? (CANTIDADES[eran[1]] ?? (/^\d{1,2}$/.test(eran[1]) ? Number(eran[1]) : null)) : null;
  if (cuantos && charla.lineas.length === 1) {
    return seguir({ ...charla, medio: medio ?? charla.medio, lineas: [{ ...charla.lineas[0], cantidad: cuantos }] });
  }

  const sacar = /^(?:no )?(?:saca|sacale|sacar|quita|quitale)\s+(.+)/.exec(sinMedio);
  const agregar = /^(?:si |dale |y )?(?:agrega|agregale|suma|sumale|pone|ponele|tambien|mas|y)\s+(.+)/.exec(sinMedio);
  if (sacar) {
    const cuales = elegirOpcion(sacar[1], charla.lineas.map((l) => l.producto));
    if (cuales.length === 1) {
      const lineas = charla.lineas.filter((l) => l.producto.id !== cuales[0].id);
      return lineas.length ? seguir({ ...charla, lineas }) : { charla: nada, paso: { que: "cancelar" } };
    }
  } else if (agregar) {
    const r = entenderPedido(agregar[1], buscar);
    if (r.lineas.length || r.dudas.length) {
      return seguir({ ...charla, medio: medio ?? charla.medio, dudas: r.dudas, lineas: juntar([...charla.lineas, ...r.lineas]) });
    }
  }
  if (esNo(texto)) return { charla: nada, paso: { que: "cancelar" } };
  return { charla, paso: { que: "noEntendi" } };
}

/* ── Cómo lo dice ────────────────────────────────────────────────────────── */

/** «$2.000» se lee «dos mil pesos» si se le pasa «2000 pesos». */
export const pesosHablados = (centavos: number) => `${Math.round(centavos / 100)} pesos`;

/** El nombre de la ficha como lo diría una persona. */
export function nombreHablado(nombre: string): string {
  return nombre
    .replace(/\s*·\s*/g, " ")
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\bx(\d+)\b/gi, "por $1")
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:ml|cc)\b/gi, "de $1")
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:L|lts?)\b/g, "de $1 litros")
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:gr?)\b/gi, "de $1 gramos")
    .replace(/\s+/g, " ")
    .trim();
}
