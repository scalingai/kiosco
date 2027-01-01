import "server-only";

import { createHmac } from "node:crypto";

/**
 * El asistente del kiosco: una sesión de Claude Code que vive en Agents (el
 * VPS de agentes), no acá.
 *
 * ── Por qué no hay tabla de mensajes ──────────────────────────────────────
 * La charla ES la sesión del asistente: la misma que Agus puede abrir desde
 * Chats de Agents. Guardar los mensajes también acá serían dos verdades que se
 * desincronizan con el primer corte, la misma regla que el saldo del fiado
 * («se calcula, no se guarda»). Este archivo es solo el proxy: firma y reenvía.
 *
 * ── La firma ──────────────────────────────────────────────────────────────
 * Agents expone tres rutas públicas protegidas con HMAC-SHA256 y un secreto
 * compartido (`KIOSCO_AGENTS_SECRETO`, el mismo valor en los dos servidores).
 * La firma la arma SIEMPRE este servidor: el secreto nunca viaja al navegador.
 * El navegador le habla a `/api/asistente/*` de la app, que está detrás del
 * PIN como todo lo demás.
 *
 *   POST  <AGENTS_URL>/api/plugins/chat/kiosco
 *         X-Kiosco-Firma: t=<epoch>,v1=<hex HMAC("<t>.<cuerpo>")>
 *   GET   …/kiosco/stream?q=&desde=&epoca=&t=&f=  f = HMAC("<t>.stream.<q>.<desde>")
 *   GET   …/kiosco/adjunto?a=&t=&f=           f = HMAC("<t>.adjunto.<a>")
 *
 * Contraparte: `plugins/chat/dashboard/kiosco_puente.py` en scalingai/agents.
 *
 * ── Dos asistentes, uno por socio (Agus, 03/12) ───────────────────────────
 * Los dos socios se llaman Agustín: la app muestra dos pestañas en el chat,
 * «Agustin P» y «Agustin D», sin otro PIN (una sola burbuja desde el 01/01). Cada una habla con su propio asistente
 * (su charla en Agents); comparten la memoria del negocio. Todo pedido lleva
 * `quien`; el stream de D lleva `q=d`, firmado como "<t>.stream.d.<desde>", y el
 * de P va sin `q` con la firma de siempre (anda aunque Agents sea anterior).
 */

const AGENTS_URL_DEFECTO = "https://agents.naviacloud.com";

export const QUIENES = ["p", "d"] as const;
export type Quien = (typeof QUIENES)[number];

/** «p» o «d»; cualquier otra cosa tira (nunca se adivina a cuál mandarle). */
export function quienValido(q: unknown): Quien {
  const v = String(q ?? "").trim().toLowerCase();
  if (v === "p" || v === "d") return v;
  throw new Error("Asistente inválido: es «p» o «d».");
}

export class AsistenteNoConfigurado extends Error {
  constructor() {
    super(
      "El asistente no está conectado: falta KIOSCO_AGENTS_SECRETO en las variables de la app.",
    );
  }
}

function config(): { url: string; secreto: string } {
  const secreto = process.env.KIOSCO_AGENTS_SECRETO?.trim();
  if (!secreto) throw new AsistenteNoConfigurado();
  const url = (process.env.AGENTS_URL?.trim() || AGENTS_URL_DEFECTO).replace(
    /\/+$/,
    "",
  );
  return { url, secreto };
}

export function asistenteConfigurado(): boolean {
  return Boolean(process.env.KIOSCO_AGENTS_SECRETO?.trim());
}

function firmar(secreto: string, mensaje: string): string {
  return createHmac("sha256", secreto).update(mensaje).digest("hex");
}

function ahora(): string {
  return String(Math.floor(Date.now() / 1000));
}

/** Lo que contesta Agents cuando algo sale mal, en una frase que se entienda. */
async function errorDe(r: Response): Promise<string> {
  let detalle = "";
  try {
    const d = (await r.json()) as { detail?: unknown; error?: unknown };
    detalle = String(d.detail ?? d.error ?? "");
  } catch {
    // sin JSON: queda el código
  }
  if (r.status === 401) return "Agents rechazó la firma: el secreto no coincide.";
  if (r.status === 404) return "Agents todavía no tiene el asistente del kiosco configurado.";
  if (r.status === 409) return detalle || "Agents está lleno: probá en un momento.";
  return detalle || `Agents contestó ${r.status}.`;
}

async function pedir<T>(cuerpo: Record<string, unknown>): Promise<T> {
  const { url, secreto } = config();
  const texto = JSON.stringify(cuerpo);
  const t = ahora();
  let r: Response;
  try {
    r = await fetch(`${url}/api/plugins/chat/kiosco`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-kiosco-firma": `t=${t},v1=${firmar(secreto, `${t}.${texto}`)}`,
      },
      body: texto,
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error("No pude hablar con Agents. ¿Hay internet en el servidor?");
  }
  if (!r.ok) throw new Error(await errorDe(r));
  return (await r.json()) as T;
}

export type EstadoAsistente = {
  vid: string;
  estado: "despierto" | "dormido" | "nunca";
  trabajando: boolean;
  esperando: boolean;
  modelo: string;
  esfuerzo: string;
};

export type AdjuntoAEnviar = { nombre: string; datos: string };

export function enviarAlAsistente(quien: Quien, texto: string, adjuntos: AdjuntoAEnviar[]) {
  return pedir<{ ok: true; kiosco: string; adjuntos: number }>({
    accion: "escribir",
    quien,
    texto,
    adjuntos,
  });
}

/**
 * Contesta la pregunta con botones (AskUserQuestion) que el asistente dejó
 * abierta: Agents aprieta las teclas en la sesión. `elegidas` = los índices
 * elegidos por pregunta; `textos` = una respuesta escrita a mano (o null).
 */
export function responderAlAsistente(
  quien: Quien,
  id: string,
  elegidas: number[][],
  textos: (string | null)[],
) {
  return pedir<{ ok: true }>({ accion: "responder", quien, id, elegidas, textos });
}

export function estadoDelAsistente(quien: Quien) {
  return pedir<EstadoAsistente>({ accion: "estado", quien });
}

export function ajustarAsistente(quien: Quien, modelo?: string, esfuerzo?: string) {
  return pedir<EstadoAsistente>({ accion: "ajustes", quien, modelo, esfuerzo });
}

export function frenarAlAsistente(quien: Quien) {
  return pedir<{ ok: true; frenado: boolean }>({ accion: "frenar", quien });
}

/** El stream NDJSON de la charla, tal cual lo manda Agents (para reenviarlo). */
export async function abrirStream(
  quien: Quien,
  desde: number,
  epoca: string,
  senal: AbortSignal,
): Promise<Response> {
  const { url, secreto } = config();
  const t = ahora();
  // P firma como siempre (sin q): así anda también contra un Agents anterior a las dos burbujas.
  const q = new URLSearchParams(
    quien === "p"
      ? { desde: String(desde), epoca, t, f: firmar(secreto, `${t}.stream.${desde}`) }
      : { desde: String(desde), epoca, t, q: quien, f: firmar(secreto, `${t}.stream.${quien}.${desde}`) },
  );
  return fetch(`${url}/api/plugins/chat/kiosco/stream?${q}`, {
    cache: "no-store",
    signal: senal,
  });
}

/** Solo el nombre de archivo que arma Agents al guardar un adjunto. */
export const RE_ADJUNTO = /^[0-9]{8}-[0-9]{6}-[0-9a-f]{4}-[A-Za-z0-9._-]{1,90}$/;

export async function traerAdjunto(archivo: string): Promise<Response> {
  const { url, secreto } = config();
  const t = ahora();
  const q = new URLSearchParams({
    a: archivo,
    t,
    f: firmar(secreto, `${t}.adjunto.${archivo}`),
  });
  return fetch(`${url}/api/plugins/chat/kiosco/adjunto?${q}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
}

/**
 * El server SOLO avisa: lo que se haga con el aviso lo decide el asistente (y
 * nada del negocio se escribe sin confirmación). Sin KIOSCO_AGENTS_SECRETO
 * (dev) no se manda nada y no pasa nada. Devuelve si el aviso llegó.
 */
export async function avisarAlAsistente(texto: string, etiqueta = "asistente"): Promise<boolean> {
  if (!process.env.KIOSCO_AGENTS_SECRETO?.trim()) return false;
  try {
    await enviarAlAsistente("p", texto, []);
    return true;
  } catch (error) {
    console.error(`[${etiqueta}] no llegó el aviso al asistente:`, error);
    return false;
  }
}
