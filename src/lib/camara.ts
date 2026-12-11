import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { enviarAlAsistente } from "@/lib/asistente";
import { armarPrompt, transcribir, type SegmentoTranscripto } from "@/lib/transcriptor";

/**
 * La cámara del mostrador (Agus, 11/12): una webcam transmite desde la compu y
 * se mira en vivo y en grabaciones desde el celu.
 *
 * Nada de esto toca la base. El «en vivo» es el último cuadro JPEG, que vive en
 * memoria del proceso (hay una sola réplica). Las grabaciones son archivos de
 * un minuto en disco, `AAAA-MM-DD/HH-MM-SS.webm` en hora Argentina, y el listado
 * sale de leer las carpetas.
 */

export const MAX_TRAMO_BYTES = 25 * 1024 * 1024;
export const MAX_CUADRO_BYTES = 2 * 1024 * 1024;
export const DIAS_DE_GRABACION = 7;

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_ARCHIVO = /^\d{2}-\d{2}-\d{2}\.(webm|mp4)$/;

export const esDiaValido = (d: string) => RE_DIA.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
export const esArchivoValido = (a: string) => RE_ARCHIVO.test(a);

export function carpetaCamara(): string {
  return process.env.CAMARA_DIR ?? (process.env.NODE_ENV === "production" ? "/data/camara" : ".data/camara");
}

/* ───────── en vivo: el último cuadro, en memoria ───────── */

// en = cuándo llegó al server; capturado = cuándo lo sacó la cámara (reloj del
// transmisor), que es lo que usa el visor para reproducir parejo.
type Cuadro = { bytes: Buffer; en: number; capturado: number };
type Suscriptor = (cuadro: Cuadro) => void;
const g = globalThis as unknown as { __cuadroCamara?: Cuadro; __suscriptoresCamara?: Set<Suscriptor> };
const suscriptores = (g.__suscriptoresCamara ??= new Set<Suscriptor>());

export function guardarCuadro(bytes: Buffer, capturado?: number): number {
  const en = Date.now();
  const cuadro = { bytes, en, capturado: capturado && Number.isFinite(capturado) ? capturado : en };
  g.__cuadroCamara = cuadro;
  guardarFotoCadaTanto(cuadro);
  // El stream (`/api/camara/vivo`) empuja cada cuadro apenas llega.
  for (const avisar of suscriptores) avisar(cuadro);
  return cuadro.en;
}

export function ultimoCuadro(): Cuadro | null {
  return g.__cuadroCamara ?? null;
}

/** Se anota para recibir cada cuadro nuevo; devuelve cómo darse de baja. */
export function suscribirseAlVivo(avisar: Suscriptor): () => void {
  suscriptores.add(avisar);
  return () => suscriptores.delete(avisar);
}

/* ───────── grabaciones ───────── */

const FORMATO_AR = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Día y hora de un instante, en hora Argentina. */
export function partesAR(ms: number): { dia: string; hora: string } {
  const [dia, hms] = FORMATO_AR.format(new Date(ms)).split(" ");
  return { dia, hora: hms.replaceAll(":", "-") };
}

export function extensionDe(tipo: string): "webm" | "mp4" {
  return tipo.toLowerCase().includes("mp4") ? "mp4" : "webm";
}

export async function guardarTramo(inicioMs: number, bytes: Buffer, ext: "webm" | "mp4") {
  const { dia, hora } = partesAR(inicioMs);
  const dir = path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia);
  await mkdir(dir, { recursive: true });
  const archivo = `${hora}.${ext}`;
  await writeFile(path.join(/*turbopackIgnore: true*/ dir, archivo), bytes);
  return { dia, archivo };
}

export type TramoListado = { archivo: string; hora: string; bytes: number };

export async function listarDias(): Promise<string[]> {
  try {
    const nombres = await readdir(/*turbopackIgnore: true*/ carpetaCamara());
    return nombres.filter(esDiaValido).sort().reverse();
  } catch {
    return [];
  }
}

export async function listarDia(dia: string): Promise<TramoListado[]> {
  const dir = path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia);
  let nombres: string[];
  try {
    nombres = await readdir(/*turbopackIgnore: true*/ dir);
  } catch {
    return [];
  }
  const tramos: TramoListado[] = [];
  for (const archivo of nombres.filter(esArchivoValido).sort()) {
    const info = await stat(path.join(/*turbopackIgnore: true*/ dir, archivo)).catch(() => null);
    if (info) tramos.push({ archivo, hora: archivo.slice(0, 8).replaceAll("-", ":"), bytes: info.size });
  }
  return tramos;
}

export async function leerTramo(dia: string, archivo: string): Promise<Buffer | null> {
  return readFile(path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia, archivo)).catch(() => null);
}

/**
 * Borra los días con más de `DIAS_DE_GRABACION`. Es la ÚNICA excepción a «nada
 * se borra»: son grabaciones de la cámara, no historia del negocio.
 */
export async function borrarGrabacionesViejas(): Promise<number> {
  const limite = partesAR(Date.now() - DIAS_DE_GRABACION * 86_400_000).dia;
  let borrados = 0;
  for (const dia of await listarDias()) {
    if (dia < limite) {
      await rm(path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia), { recursive: true, force: true });
      borrados++;
    }
  }
  return borrados;
}

/**
 * Para el asistente (por /api/carga): si la cámara está transmitiendo y qué se
 * grabó. Sólo lee; los videos no viajan por acá.
 */
export async function estadoCamara(dia?: string) {
  const cuadro = ultimoCuadro();
  const dias = await listarDias();
  const elegido = dia && esDiaValido(dia) ? dia : (dias[0] ?? null);
  const tramos = elegido ? await listarDia(elegido) : [];
  return {
    ultimoCuadroEn: cuadro ? new Date(cuadro.en).toISOString() : null,
    segundosDesdeUltimoCuadro: cuadro ? Math.round((Date.now() - cuadro.en) / 1000) : null,
    diasConGrabaciones: dias,
    dia: elegido,
    tramos: tramos.length,
    megas: Math.round((tramos.reduce((s, t) => s + t.bytes, 0) / 1048576) * 10) / 10,
    detalle: tramos,
  };
}

/* ───────── transcripción de las grabaciones ───────── */

// Al lado de cada `HH-MM-SS.webm` queda un `HH-MM-SS.json` con lo que se dijo.
// Si falla, el json guarda el error y cuántas veces se intentó: pasado el tope
// no se insiste (un archivo roto no tiene que trabar a los que vienen detrás).
export const REINTENTOS_TRANSCRIPCION = 3;
const ANTIGUEDAD_MINIMA_MS = 90_000;

type TranscripcionGuardada = {
  texto?: string;
  segmentos?: SegmentoTranscripto[];
  transcriptoEn?: string;
  error?: string;
  intentos?: number;
  /** Cuándo se le avisó al asistente que alguien dijo «María» en este tramo. */
  mariaAvisadoEn?: string;
  /** Versión corregida y separada por hablante; la escribe el asistente. El original no se toca. */
  pulida?: Pulida;
};

export type Pulida = { texto: string; hablantes: string[]; en: string };
export const MAX_PULIDA = 20_000;

const gp = globalThis as unknown as { __promptCamara?: { en: number; texto: string } };

/**
 * El prompt de whisper: la base fija más los ~30 productos más vendidos del
 * último mes. Se arma una vez por hora; si la base no contesta, queda el fijo.
 */
async function promptDeTranscripcion(): Promise<string> {
  if (gp.__promptCamara && Date.now() - gp.__promptCamara.en < 3_600_000) return gp.__promptCamara.texto;
  let nombres: string[] = [];
  try {
    const { getDb } = await import("@/db/client");
    const { ventas, ventasItems, productos } = await import("@/db/schema");
    const { and, desc, eq, gte, isNull, sql } = await import("drizzle-orm");
    const db = await getDb();
    const filas = await db
      .select({ nombre: productos.nombre })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .innerJoin(productos, eq(productos.id, ventasItems.productoId))
      .where(and(isNull(ventas.anuladoEn), gte(ventas.creadoEn, sql`now() - interval '30 days'`)))
      .groupBy(productos.nombre)
      .orderBy(desc(sql`sum(${ventasItems.cantidad})`))
      .limit(30);
    nombres = filas.map((f) => f.nombre);
  } catch {}
  const texto = armarPrompt(nombres);
  gp.__promptCamara = { en: Date.now(), texto };
  return texto;
}

const jsonDe = (archivo: string) => archivo.replace(/\.(webm|mp4)$/, ".json");

async function leerJson(dia: string, archivo: string): Promise<TranscripcionGuardada | null> {
  const crudo = await readFile(path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia, jsonDe(archivo)), "utf8").catch(() => null);
  if (crudo === null) return null;
  try {
    return JSON.parse(crudo) as TranscripcionGuardada;
  } catch {
    return null;
  }
}

/** Lo que se dijo en un tramo, o null si todavía no se transcribió. */
export async function leerTranscripcion(dia: string, archivo: string) {
  const j = await leerJson(dia, archivo);
  if (!j || typeof j.texto !== "string") return null;
  return { texto: j.texto, segmentos: j.segmentos ?? [], transcriptoEn: j.transcriptoEn ?? null, pulida: j.pulida ?? null };
}

const gt = globalThis as unknown as {
  __transcribiendoCamara?: boolean;
  __vozNuevaCamara?: { dia: string; hora: string }[];
  __vozNuevaAvisadaEn?: number;
};

const INTERVALO_AVISO_VOZ_MS = 5 * 60_000;

/** «María», «maría,» o «MARIA»: sin tildes ni mayúsculas, palabra entera. */
export const diceMaria = (texto: string) =>
  /(^|[^a-z0-9])maria($|[^a-z0-9])/.test(texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());

/**
 * El server SOLO avisa: lo que se haga con lo que se dijo lo decide el
 * asistente (y nada del negocio se escribe sin confirmación). Sin
 * KIOSCO_AGENTS_SECRETO (dev) no se manda nada y no pasa nada.
 */
async function avisarAlAsistente(texto: string): Promise<boolean> {
  if (!process.env.KIOSCO_AGENTS_SECRETO?.trim()) return false;
  try {
    await enviarAlAsistente("p", texto, []);
    return true;
  } catch (error) {
    console.error("[camara] no llegó el aviso al asistente:", error);
    return false;
  }
}

/** La palabra clave: avisa ENSEGUIDA, con el tramo y el siguiente si ya está. */
async function avisarMaria(dia: string, tramos: TramoListado[], i: number, guardado: TranscripcionGuardada, destino: string) {
  if (!diceMaria(guardado.texto ?? "") || guardado.mariaAvisadoEn) return;
  const t = tramos[i];
  const siguiente = tramos[i + 1] ? await leerJson(dia, tramos[i + 1].archivo) : null;
  let texto = `[Cámara · María] ${dia} ${t.hora} (tramo ${t.archivo.slice(0, 8)}): «${guardado.texto}»`;
  if (siguiente && typeof siguiente.texto === "string" && siguiente.texto.trim() !== "") {
    texto += ` Tramo siguiente (${tramos[i + 1].archivo.slice(0, 8)}): «${siguiente.texto}»`;
  }
  if (await avisarAlAsistente(texto)) {
    guardado.mariaAvisadoEn = new Date().toISOString();
    await writeFile(destino, JSON.stringify(guardado)).catch(() => {});
  }
}

/** Una sola línea por tanda de voz nueva, como mucho cada 5 minutos. */
async function avisarVozNueva() {
  const lista = gt.__vozNuevaCamara ?? [];
  if (lista.length === 0 || Date.now() - (gt.__vozNuevaAvisadaEn ?? 0) < INTERVALO_AVISO_VOZ_MS) return;
  const primero = lista[0];
  const ultimo = lista[lista.length - 1];
  const linea =
    `[Cámara] Voz nueva ${primero.dia} ${primero.hora.slice(0, 5)}–${ultimo.hora.slice(0, 5)} ` +
    `(${lista.length} tramo${lista.length === 1 ? "" : "s"}). leer.camara.transcripciones para analizar.`;
  if (await avisarAlAsistente(linea)) {
    gt.__vozNuevaCamara = [];
    gt.__vozNuevaAvisadaEn = Date.now();
  }
}

/**
 * Transcribe los tramos que todavía no tienen su json, del más viejo al más
 * nuevo y DE A UNO (el transcriptor es un servidor chico y compartido). Sólo
 * toma tramos de más de 90 s, para que ya hayan terminado de subirse. Un
 * candado en memoria evita que dos corridas se pisen. Si el transcriptor falla,
 * anota el error en el json y corta la corrida: no tiene sentido seguir
 * golpeando un servicio caído.
 *
 * Al terminar le avisa al asistente de P: enseguida si alguien dijo «María», y
 * una sola línea si hubo voz nueva (ver `avisarVozNueva`).
 */
export async function transcribirPendientes(): Promise<{ hechos: number; fallidos: number; salteada?: boolean }> {
  if (gt.__transcribiendoCamara) return { hechos: 0, fallidos: 0, salteada: true };
  gt.__transcribiendoCamara = true;
  let hechos = 0;
  let fallidos = 0;
  try {
    const base = carpetaCamara();
    for (const dia of (await listarDias()).reverse()) {
      const tramos = await listarDia(dia);
      for (let i = 0; i < tramos.length; i++) {
        const t = tramos[i];
        const ruta = path.join(/*turbopackIgnore: true*/ base, dia, t.archivo);
        const info = await stat(ruta).catch(() => null);
        if (!info || Date.now() - info.mtimeMs < ANTIGUEDAD_MINIMA_MS) continue;
        const previo = await leerJson(dia, t.archivo);
        if (previo && typeof previo.texto === "string") continue;
        const intentos = previo?.intentos ?? 0;
        if (intentos >= REINTENTOS_TRANSCRIPCION) continue;

        const destino = path.join(/*turbopackIgnore: true*/ base, dia, jsonDe(t.archivo));
        try {
          const bytes = await readFile(ruta);
          const r = await transcribir(bytes, t.archivo, t.archivo.endsWith(".mp4") ? "video/mp4" : "video/webm", {
            prompt: await promptDeTranscripcion(),
          });
          const guardado: TranscripcionGuardada = {
            texto: r.texto,
            segmentos: r.segmentos,
            transcriptoEn: new Date().toISOString(),
          };
          await writeFile(destino, JSON.stringify(guardado));
          hechos++;
          if (r.texto !== "") {
            (gt.__vozNuevaCamara ??= []).push({ dia, hora: t.hora });
            await avisarMaria(dia, tramos, i, guardado, destino);
          }
        } catch (error) {
          const guardado: TranscripcionGuardada = {
            error: error instanceof Error ? error.message : String(error),
            intentos: intentos + 1,
          };
          await writeFile(destino, JSON.stringify(guardado)).catch(() => {});
          fallidos++;
          return { hechos, fallidos };
        }
      }
    }
    return { hechos, fallidos };
  } finally {
    await avisarVozNueva().catch(() => {});
    gt.__transcribiendoCamara = false;
  }
}

const RE_HORA = /^\d{2}:\d{2}$/;

/**
 * Para el asistente (por /api/carga): lo que se dijo frente a la cámara un día,
 * tramo por tramo. Sólo devuelve los tramos con texto; `pendientes` son los que
 * todavía esperan su transcripción. Horas en «HH:MM», hora Argentina.
 */
export async function transcripciones(dia: string, desde?: string, hasta?: string) {
  if (!esDiaValido(dia)) throw new Error("Día inválido: va como AAAA-MM-DD.");
  if ((desde && !RE_HORA.test(desde)) || (hasta && !RE_HORA.test(hasta))) throw new Error("Las horas van como HH:MM.");
  const tramos: {
    hora: string;
    archivo: string;
    texto: string;
    segmentos: SegmentoTranscripto[];
    pulida?: Pulida;
  }[] = [];
  let pendientes = 0;
  for (const t of await listarDia(dia)) {
    const hhmm = t.hora.slice(0, 5);
    if ((desde && hhmm < desde) || (hasta && hhmm > hasta)) continue;
    const j = await leerJson(dia, t.archivo);
    if (j && typeof j.texto === "string") {
      if (j.texto.trim() !== "") {
        tramos.push({
          hora: t.hora,
          archivo: t.archivo,
          texto: j.texto.trim(),
          segmentos: j.segmentos ?? [],
          ...(j.pulida ? { pulida: j.pulida } : {}),
        });
      }
    } else if ((j?.intentos ?? 0) < REINTENTOS_TRANSCRIPCION) {
      pendientes++;
    }
  }
  return { dia, tramos, pendientes };
}

/**
 * La versión pulida de un tramo (la escribe el asistente): una línea por
 * intervención, `Nombre: …`. Se suma al json del tramo; el original no se toca.
 */
export async function guardarPulida(entrada: { dia: string; archivo: string; texto: string; hablantes?: string[] }) {
  if (!esDiaValido(entrada.dia)) throw new Error("Día inválido: va como AAAA-MM-DD.");
  if (!esArchivoValido(entrada.archivo)) throw new Error("Archivo inválido: va como HH-MM-SS.webm.");
  const texto = (entrada.texto ?? "").trim();
  if (texto === "") throw new Error("El texto está vacío.");
  if (texto.length > MAX_PULIDA) throw new Error(`El texto pasa de ${MAX_PULIDA} caracteres.`);
  const previo = await leerJson(entrada.dia, entrada.archivo);
  if (!previo || typeof previo.texto !== "string") throw new Error("Ese tramo todavía no tiene transcripción original.");
  const hablantes =
    entrada.hablantes?.map((h) => h.trim()).filter(Boolean) ??
    [...new Set([...texto.matchAll(/^([^:\n]{1,40}):/gm)].map((m) => m[1].trim()))];
  const pulida: Pulida = { texto, hablantes, en: new Date().toISOString() };
  await writeFile(
    path.join(/*turbopackIgnore: true*/ carpetaCamara(), entrada.dia, jsonDe(entrada.archivo)),
    JSON.stringify({ ...previo, pulida }),
  );
  return { dia: entrada.dia, archivo: entrada.archivo, hablantes };
}

/* ───────── el análisis del día (lo escribe el asistente) ───────── */

export const TIPOS_DESTACADO = ["venta_sin_cargar", "faltante", "proveedor", "precio", "problema", "otro"] as const;
export type TipoDestacado = (typeof TIPOS_DESTACADO)[number];
export type Destacado = {
  archivo: string;
  hora: string;
  titulo: string;
  motivo: string;
  tipo: TipoDestacado;
  segundo?: number;
};
export type AnalisisCamara = { dia: string; resumen: string | null; destacados: Destacado[]; actualizadoEn: string | null };

const archivoAnalisis = (dia: string) => path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia, "analisis.json");

/** Lo que el asistente anotó de ese día; vacío si todavía no analizó nada. */
export async function analisisCamara(dia: string): Promise<AnalisisCamara> {
  if (!esDiaValido(dia)) throw new Error("Día inválido: va como AAAA-MM-DD.");
  const crudo = await readFile(archivoAnalisis(dia), "utf8").catch(() => null);
  if (crudo) {
    try {
      const j = JSON.parse(crudo) as Partial<AnalisisCamara>;
      return { dia, resumen: j.resumen ?? null, destacados: j.destacados ?? [], actualizadoEn: j.actualizadoEn ?? null };
    } catch {}
  }
  return { dia, resumen: null, destacados: [], actualizadoEn: null };
}

/**
 * Guarda el análisis del día en `analisis.json`, con merge: los destacados se
 * suman sin duplicar por archivo + título y el resumen se reemplaza (si viene).
 * Son notas sobre las grabaciones, no datos del negocio.
 */
export async function guardarAnalisis(entrada: { dia: string; resumen?: string; destacados?: Destacado[] }) {
  if (!esDiaValido(entrada.dia)) throw new Error("Día inválido: va como AAAA-MM-DD.");
  const previo = await analisisCamara(entrada.dia);
  const destacados = [...previo.destacados];
  for (const d of entrada.destacados ?? []) {
    if (!esArchivoValido(d.archivo)) throw new Error(`Archivo inválido en un destacado: ${d.archivo}`);
    if (!d.titulo?.trim()) throw new Error("Cada destacado necesita un título.");
    if (!TIPOS_DESTACADO.includes(d.tipo)) throw new Error(`Tipo inválido: ${d.tipo}. Es uno de ${TIPOS_DESTACADO.join(", ")}.`);
    if (d.segundo !== undefined && !(Number.isFinite(d.segundo) && d.segundo >= 0)) throw new Error("El segundo va como número desde 0.");
    const nuevo: Destacado = {
      archivo: d.archivo,
      hora: d.hora?.trim() || d.archivo.slice(0, 8).replaceAll("-", ":"),
      titulo: d.titulo.trim(),
      motivo: (d.motivo ?? "").trim(),
      tipo: d.tipo,
      ...(d.segundo !== undefined ? { segundo: Math.round(d.segundo) } : {}),
    };
    if (!destacados.some((x) => x.archivo === nuevo.archivo && x.titulo === nuevo.titulo)) destacados.push(nuevo);
  }
  destacados.sort((a, b) => a.archivo.localeCompare(b.archivo));
  const resumen = entrada.resumen !== undefined ? entrada.resumen.trim() || null : previo.resumen;
  const guardado = { resumen, destacados, actualizadoEn: new Date().toISOString() };
  await mkdir(path.join(/*turbopackIgnore: true*/ carpetaCamara(), entrada.dia), { recursive: true });
  await writeFile(archivoAnalisis(entrada.dia), JSON.stringify(guardado));
  return { dia: entrada.dia, destacados: destacados.length, resumen: resumen !== null };
}


/* ───────── fotos: un cuadro cada 10 s, para que el asistente pueda «mirar» ───────── */

const FOTO_CADA_MS = 10_000;
const RE_FOTO = /^\d{2}-\d{2}-\d{2}\.jpg$/;
const gf = globalThis as unknown as { __ultimaFotoCamara?: number };

/**
 * Guarda en disco un cuadro cada 10 s (`AAAA-MM-DD/fotos/HH-MM-SS.jpg`). El
 * video no se puede cortar en el server (la imagen no trae ffmpeg), así que
 * para mirar un momento puntual quedan estas fotos. Se borran con el día.
 */
function guardarFotoCadaTanto(cuadro: Cuadro) {
  if ((gf.__ultimaFotoCamara ?? 0) + FOTO_CADA_MS > cuadro.en) return;
  gf.__ultimaFotoCamara = cuadro.en;
  const { dia, hora } = partesAR(cuadro.en);
  const dir = path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia, "fotos");
  void mkdir(dir, { recursive: true })
    .then(() => writeFile(path.join(/*turbopackIgnore: true*/ dir, `${hora}.jpg`), cuadro.bytes))
    .catch(() => {});
}

/** La foto guardada más cercana a una hora del día (HH:MM o HH:MM:SS). */
export async function fotoMasCercana(dia: string, hora: string): Promise<{ hora: string; bytes: Buffer } | null> {
  if (!esDiaValido(dia) || !/^\d{2}:\d{2}(:\d{2})?$/.test(hora)) return null;
  const dir = path.join(/*turbopackIgnore: true*/ carpetaCamara(), dia, "fotos");
  const nombres = (await readdir(/*turbopackIgnore: true*/ dir).catch(() => [] as string[])).filter((n) => RE_FOTO.test(n));
  if (nombres.length === 0) return null;
  const aSeg = (h: string) => {
    const [hh, mm, ss = "0"] = h.split(":");
    return Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
  };
  const buscada = aSeg(hora);
  let mejor = nombres[0];
  for (const n of nombres) {
    if (Math.abs(aSeg(n.slice(0, 8).replaceAll("-", ":")) - buscada) < Math.abs(aSeg(mejor.slice(0, 8).replaceAll("-", ":")) - buscada)) mejor = n;
  }
  const bytes = await readFile(path.join(/*turbopackIgnore: true*/ dir, mejor)).catch(() => null);
  return bytes ? { hora: mejor.slice(0, 8).replaceAll("-", ":"), bytes } : null;
}
