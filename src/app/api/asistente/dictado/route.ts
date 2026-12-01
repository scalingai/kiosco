import { FaltaLaClave, VOCABULARIO_ASISTENTE, transcribir } from "@/lib/voz";

export const runtime = "nodejs";
export const maxDuration = 60;

/** 25 MB es el techo de la API de Groq */
const LIMITE_BYTES = 25 * 1024 * 1024;

/**
 * El dictado del asistente: Whisper (Groq) y nada más. Devuelve el texto para
 * que aparezca en la caja y la persona lo mire antes de mandarlo — no escribe
 * nada ni le habla al asistente solo. Detrás del PIN, como toda la API.
 */
export async function POST(request: Request) {
  let audio: File | null = null;
  try {
    const campo = (await request.formData()).get("audio");
    if (campo instanceof File) audio = campo;
  } catch {
    return Response.json({ error: "No pude leer el audio" }, { status: 400 });
  }
  if (!audio || audio.size === 0) {
    return Response.json({ error: "No llegó ningún audio" }, { status: 400 });
  }
  if (audio.size > LIMITE_BYTES) {
    return Response.json({ error: "El audio es muy largo: dictá de a partes" }, { status: 413 });
  }
  try {
    return Response.json({ texto: await transcribir(audio, VOCABULARIO_ASISTENTE) });
  } catch (error) {
    if (error instanceof FaltaLaClave) {
      return Response.json({ error: error.message }, { status: 503 });
    }
    console.error("[asistente/dictado]", error);
    return Response.json({ error: "No pude pasar el audio a texto. Probá de nuevo." }, { status: 502 });
  }
}
