import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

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
