import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { transcribir, type SegmentoTranscripto } from "@/lib/transcriptor";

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
};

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
  return { texto: j.texto, segmentos: j.segmentos ?? [], transcriptoEn: j.transcriptoEn ?? null };
}

const gt = globalThis as unknown as { __transcribiendoCamara?: boolean };

/**
 * Transcribe los tramos que todavía no tienen su json, del más viejo al más
 * nuevo y DE A UNO (el transcriptor es un servidor chico y compartido). Sólo
 * toma tramos de más de 90 s, para que ya hayan terminado de subirse. Un
 * candado en memoria evita que dos corridas se pisen. Si el transcriptor falla,
 * anota el error en el json y corta la corrida: no tiene sentido seguir
 * golpeando un servicio caído.
 */
export async function transcribirPendientes(): Promise<{ hechos: number; fallidos: number; salteada?: boolean }> {
  if (gt.__transcribiendoCamara) return { hechos: 0, fallidos: 0, salteada: true };
  gt.__transcribiendoCamara = true;
  let hechos = 0;
  let fallidos = 0;
  try {
    const base = carpetaCamara();
    for (const dia of (await listarDias()).reverse()) {
      for (const t of await listarDia(dia)) {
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
          const r = await transcribir(bytes, t.archivo, t.archivo.endsWith(".mp4") ? "video/mp4" : "video/webm");
          const guardado: TranscripcionGuardada = {
            texto: r.texto,
            segmentos: r.segmentos,
            transcriptoEn: new Date().toISOString(),
          };
          await writeFile(destino, JSON.stringify(guardado));
          hechos++;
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
  const tramos: { hora: string; texto: string }[] = [];
  let pendientes = 0;
  for (const t of await listarDia(dia)) {
    const hhmm = t.hora.slice(0, 5);
    if ((desde && hhmm < desde) || (hasta && hhmm > hasta)) continue;
    const j = await leerJson(dia, t.archivo);
    if (j && typeof j.texto === "string") {
      if (j.texto.trim() !== "") tramos.push({ hora: t.hora, texto: j.texto.trim() });
    } else if ((j?.intentos ?? 0) < REINTENTOS_TRANSCRIPCION) {
      pendientes++;
    }
  }
  return { dia, tramos, pendientes };
}
