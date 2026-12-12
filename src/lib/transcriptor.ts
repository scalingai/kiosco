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
// SIN pista por defecto (11/12): en el silencio whisper copia la pista tal cual
// —primero «castellano rioplatense» en medio de frases, después «Che, ¿cuánto
// sale? Dale, gracias.» como si alguien lo hubiera dicho—. El idioma ya va
// fijo en `language: "es"`.
export const PROMPT_BASE = "";
// OJO (11/12): con nombres de productos en el prompt, whisper rellenaba el ruido
// repitiendo «Cerveza Brahma lata 473 ml» un minuto entero. El prompt va corto y
// sin productos, y lo que igual se repita lo limpia `limpiarAlucinaciones`.
const MAX_PALABRAS_PROMPT = 200;

/** El prompt base más palabras extra (productos, marcas), cortado al tope. */
export function armarPrompt(extra: string[] = []): string {
  const palabras = [PROMPT_BASE, ...extra].map((e) => e.trim()).filter(Boolean).join(", ").split(/\s+/);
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
  const pista = opciones.prompt ?? PROMPT_BASE;
  if (pista) form.append("prompt", pista);
  form.append("temperature", "0");
  form.append("condition_on_previous_text", "false");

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


/**
 * Whisper, con ruido de fondo y sin voz clara, «alucina»: repite la misma frase
 * una y otra vez. Junta las repeticiones seguidas en una sola y, si el tramo es
 * casi todo eso, lo da por vacío. Devuelve también si hubo que limpiar.
 */
// Frases que whisper inventa en el silencio (vienen de subtítulos de YouTube) o
// que copia de la pista del prompt. Si una parte es sólo eso, se descarta.
const FANTASMAS = [
  "suscribete",
  "suscríbete",
  "gracias por ver",
  "gracias por ver el video",
  "subtitulos realizados por la comunidad de amara.org",
  "castellano rioplatense",
  "con castellano rioplatense",
  "charla en un kiosco de argentina",
  "che cuanto sale dale gracias",
  "che cuanto sale. dale gracias",
];
const normalizarFrase = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9. ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const FANTASMAS_N = new Set(FANTASMAS.map(normalizarFrase));
const esFantasma = (t: string) => FANTASMAS_N.has(normalizarFrase(t).replace(/\.+$/, ""));

export function limpiarAlucinaciones(
  texto: string,
  segmentos: { texto: string }[] = [],
): { texto: string; alucinado: boolean } {
  // La pista vieja del prompt colada en medio de una frase: se saca y se marca.
  const RE_PISTA = /[,.]?\s*(?:(?:en|con)\s+)?castellano\s+rioplatense\b[,.:]?|[,.]?\s*(?:charla\s+|estaba\s+)?en\s+un\s+kiosco\s+de\s+argentina\b[,.:]?/giu;
  if (RE_PISTA.test(texto)) {
    const sinPista = texto.replace(RE_PISTA, "").replace(/\s{2,}/g, " ").replace(/^[\s,.]+/, "").trim();
    const otro = limpiarAlucinaciones(sinPista, []);
    return { texto: otro.texto, alucinado: true };
  }
  // Una palabra o frase corta en bucle («no, no, no…», «es lo que es lo que…», hasta ocho palabras):
  // se deja en tres. Si el bucle era casi todo el tramo, era ruido y queda vacío.
  const RE_RAFAGA = /(?<![\p{L}\d])((?:[\p{L}\d]{1,12}[\s,.]+){0,7}?[\p{L}\d]{1,12})(?:[\s,.¿?¡!]+\1(?![\p{L}\d])){5,}[,.]?/giu;
  let enBucle = 0;
  const recortado = texto.replace(RE_RAFAGA, (m: string, frase: string) => {
    enBucle += m.length;
    return `${frase}, ${frase}, ${frase}…`;
  });
  if (enBucle > 0) {
    if (enBucle / texto.length >= 0.7) return { texto: "", alucinado: true };
    const otro = limpiarAlucinaciones(recortado, []);
    return { texto: otro.texto, alucinado: true };
  }
  const fantasmas = texto.split(/[,.;!?¿¡\n]+/).map((p) => p.trim()).filter(Boolean);
  if (fantasmas.length > 0 && fantasmas.every(esFantasma)) return { texto: "", alucinado: true };
  // Si whisper cortó en segmentos, esos son las «partes»: la repetición a veces
  // viene sin comas («No lo cierre No lo cierre…»).
  const deSegmentos = segmentos.map((s) => s.texto.replace(/[,.;!?¿¡]+/g, "").trim()).filter(Boolean);
  // Se usa la división más fina: un segmento puede traer «¿Qué haces?» cuatro veces.
  const porSignos = texto.split(/[,.;!?¿¡\n]+/).map((p) => p.trim()).filter(Boolean);
  const partes = deSegmentos.length >= 3 && deSegmentos.length >= porSignos.length ? deSegmentos : porSignos;
  if (partes.length < 3) return { texto, alucinado: false };
  const cuenta = new Map<string, number>();
  for (const p of partes) cuenta.set(p.toLowerCase(), (cuenta.get(p.toLowerCase()) ?? 0) + 1);
  const [masRepetida, veces] = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0];
  if (veces < 3) {
    // Sin una parte que domine, igual puede ser un bucle de dos partes que se
    // turnan: unidas con comas lo agarra el recorte de frases.
    if (partes === deSegmentos) {
      const unido = limpiarAlucinaciones(partes.join(", "), []);
      if (unido.alucinado) return unido;
    }
    return { texto, alucinado: false };
  }
  if (veces / partes.length >= 0.5) return { texto: "", alucinado: true };
  const sinRepetir: string[] = [];
  for (const p of partes) {
    if (p.toLowerCase() === masRepetida && sinRepetir.at(-1)?.toLowerCase() === masRepetida) continue;
    sinRepetir.push(p);
  }
  // Unido con comas, un bucle alternado («Tienen chicas / Sí / Tienen chicas…»)
  // recién ahí se ve como frase repetida: se pasa una vez más por el recorte.
  const unido = sinRepetir.join(", ");
  return { texto: limpiarAlucinaciones(unido, []).texto, alucinado: true };
}
