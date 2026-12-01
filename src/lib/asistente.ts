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
 *   GET   …/kiosco/stream?desde=&epoca=&t=&f=   f = HMAC("<t>.stream.<desde>")
 *   GET   …/kiosco/adjunto?a=&t=&f=           f = HMAC("<t>.adjunto.<a>")
 *
 * Contraparte: `plugins/chat/dashboard/kiosco_puente.py` en scalingai/agents.
 */

const AGENTS_URL_DEFECTO = "https://agents.naviacloud.com";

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

export function enviarAlAsistente(texto: string, adjuntos: AdjuntoAEnviar[]) {
  return pedir<{ ok: true; kiosco: string; adjuntos: number }>({
    accion: "escribir",
    texto,
    adjuntos,
  });
}

export function estadoDelAsistente() {
  return pedir<EstadoAsistente>({ accion: "estado" });
}

export function ajustarAsistente(modelo?: string, esfuerzo?: string) {
  return pedir<EstadoAsistente>({ accion: "ajustes", modelo, esfuerzo });
}

export function frenarAlAsistente() {
  return pedir<{ ok: true; frenado: boolean }>({ accion: "frenar" });
}

/** El stream NDJSON de la charla, tal cual lo manda Agents (para reenviarlo). */
export async function abrirStream(
  desde: number,
  epoca: string,
  senal: AbortSignal,
): Promise<Response> {
  const { url, secreto } = config();
  const t = ahora();
  const q = new URLSearchParams({
    desde: String(desde),
    epoca,
    t,
    f: firmar(secreto, `${t}.stream.${desde}`),
  });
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
