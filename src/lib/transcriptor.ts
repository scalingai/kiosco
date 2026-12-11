/**
 * Cliente del transcriptor local: un servicio interno de EasyPanel
 * (`naviasoft_transcriptor`) con faster-whisper, que habla la API de OpenAI
 * (`POST /v1/audio/transcriptions`). Sin claves ni nada de afuera: el audio no
 * sale de la red del servidor.
 *
 * Lo usan las grabaciones de la cámara (`camara.ts`) y el micrófono de la app
 * (`voz.ts`). Es un servidor chico y compartido: quien lo llame lo hace de a un
 * audio por vez.
 */

export type SegmentoTranscripto = { desde: number; hasta: number; texto: string };
export type Transcripcion = { texto: string; segmentos: SegmentoTranscripto[] };

const TIMEOUT_MS = 5 * 60_000;

/**
 * Pista para whisper («initial prompt»): lo orienta al castellano rioplatense y
 * a las palabras del kiosco. Whisper sólo mira los últimos 224 tokens, así que
 * el tope es de ~200 palabras (`armarPrompt`).
 */
export const PROMPT_BASE =
  "Conversación en un kiosco de Villa Ballester, Argentina, en castellano rioplatense: vos, che, dale. " +
  "Se habla de precios en pesos, Coca-Cola, Speed, Baggio, Manaos, Marlboro, Philip Morris, Lucky, panchos, alfajores, Mercado Pago, transferencia.";
const MAX_PALABRAS_PROMPT = 200;

/** El prompt base más palabras extra (productos, marcas), cortado al tope. */
export function armarPrompt(extra: string[] = []): string {
  const palabras = [PROMPT_BASE, ...extra.map((e) => e.trim()).filter(Boolean)].join(", ").split(/\s+/);
  return palabras.slice(0, MAX_PALABRAS_PROMPT).join(" ");
}

export const urlDelTranscriptor = () =>
  (process.env.TRANSCRIPTOR_URL ?? "http://naviasoft_transcriptor:8000").replace(/\/+$/, "");

export async function transcribir(
  bytes: Buffer | Uint8Array,
  nombreArchivo: string,
  tipo: string,
  opciones: { prompt?: string } = {},
): Promise<Transcripcion> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: tipo || "application/octet-stream" }), nombreArchivo);
  form.append("model", process.env.TRANSCRIPTOR_MODELO ?? "Systran/faster-whisper-small");
  form.append("language", "es");
  form.append("response_format", "verbose_json");
  form.append("vad_filter", "true");
  form.append("prompt", opciones.prompt ?? PROMPT_BASE);

  let respuesta: Response;
  try {
    respuesta = await fetch(`${urlDelTranscriptor()}/v1/audio/transcriptions`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new Error(
      timeout
        ? "El transcriptor no contestó en 5 minutos."
        : `No se pudo hablar con el transcriptor (${urlDelTranscriptor()}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!respuesta.ok) {
    const detalle = (await respuesta.text().catch(() => "")).slice(0, 300);
    throw new Error(`El transcriptor contestó ${respuesta.status}${detalle ? `: ${detalle}` : ""}`);
  }

  const datos = (await respuesta.json().catch(() => null)) as {
    text?: unknown;
    segments?: { start?: unknown; end?: unknown; text?: unknown }[];
  } | null;
  if (!datos || typeof datos.text !== "string") throw new Error("El transcriptor devolvió una respuesta que no se entiende.");

  const segmentos: SegmentoTranscripto[] = (datos.segments ?? [])
    .map((s) => ({ desde: Number(s.start) || 0, hasta: Number(s.end) || 0, texto: String(s.text ?? "").trim() }))
    .filter((s) => s.texto !== "");
  return { texto: datos.text.trim(), segmentos };
}
