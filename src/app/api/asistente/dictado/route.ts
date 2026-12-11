import { transcribir } from "@/lib/voz";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Un tope razonable para un dictado */
const LIMITE_BYTES = 25 * 1024 * 1024;

/**
 * El dictado del asistente: Whisper local (el transcriptor) y nada más. Devuelve el texto para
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
    return Response.json({ texto: await transcribir(audio) });
  } catch (error) {
    console.error("[asistente/dictado]", error);
    return Response.json({ error: "No pude pasar el audio a texto. Probá de nuevo." }, { status: 502 });
  }
}
