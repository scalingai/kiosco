import { NextResponse } from "next/server";
import { enviarAlAsistente, quienValido, type Quien } from "@/lib/asistente";
import { guardarNota, listarCandidatos } from "@/lib/consultas";
import { interpretar, transcribir } from "@/lib/voz";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Un tope razonable para un audio */
const LIMITE_BYTES = 25 * 1024 * 1024;

/**
 * Transcribe el audio (transcriptor local) y propone movimientos. NO escribe
 * nada en la base: devuelve una propuesta que la persona confirma en pantalla.
 * Whisper se equivoca con nombres y con números, y acá eso es la deuda de alguien.
 *
 * Si el paso de ENTENDER (Groq) falla —sin clave, 401, caído—, no se pierde lo
 * dicho: la transcripción se la pasa al asistente del socio que habló (campo
 * `quien` del formulario, «p» o «d»), que arma la carga y pide confirmación.
 * Tampoco ahí se escribe directo. Sin `quien` no se adivina a cuál mandarle.
 */
export async function POST(request: Request) {
  let audio: File | null = null;
  let quien: Quien | null = null;
  try {
    const form = await request.formData();
    const campo = form.get("audio");
    if (campo instanceof File) audio = campo;
    try {
      quien = quienValido(form.get("quien"));
    } catch {}
  } catch {
    return NextResponse.json(
      { error: "No pude leer el audio que llegó" },
      { status: 400 },
    );
  }

  if (!audio || audio.size === 0) {
    return NextResponse.json({ error: "No llegó ningún audio" }, { status: 400 });
  }
  if (audio.size > LIMITE_BYTES) {
    return NextResponse.json(
      { error: "El audio es muy largo. Probá con uno más corto." },
      { status: 413 },
    );
  }

  let transcripcion: string;
  try {
    transcripcion = await transcribir(audio);
  } catch (error) {
    console.error("[voz] transcriptor:", error);
    return NextResponse.json(
      { error: "No pude pasar el audio a texto: el transcriptor no contestó. Probá de nuevo o cargalo a mano." },
      { status: 502 },
    );
  }
  if (!transcripcion) {
    return NextResponse.json({ transcripcion: "", propuestas: [] });
  }

  try {

    // La nota se guarda ACÁ, antes de interpretar y antes de que nadie
    // confirme. Si el modelo falla o se descarta la propuesta, lo que dijiste
    // igual queda anotado y se recupera desde el historial.
    const nota = await guardarNota(transcripcion);

    try {
      const candidatos = await listarCandidatos();
      const propuestas = await interpretar(transcripcion, candidatos);
      return NextResponse.json({ notaId: nota.id, transcripcion, propuestas });
    } catch (falla) {
      console.error("[voz] no se pudo interpretar, va al asistente:", falla);
      return await alAsistente(nota.id, transcripcion, quien);
    }
  } catch (error) {
    console.error("[voz]", error);
    return NextResponse.json({ error: "No pude guardar la nota. Probá de nuevo o cargalo a mano." }, { status: 500 });
  }
}

/** El plan B: el asistente del socio entiende el pedido y pide confirmación. */
async function alAsistente(notaId: string, transcripcion: string, quien: Quien | null) {
  const base = { notaId, transcripcion, propuestas: [] };
  if (!quien) {
    return NextResponse.json({
      ...base,
      aviso: `No pude interpretarlo y no sé a quién mandárselo. Lo que dijiste: ${transcripcion}`,
    });
  }
  try {
    await enviarAlAsistente(
      quien,
      `Te dictaron por el micrófono de la app: "${transcripcion}". Armá la carga y pedí confirmación.`,
      [],
    );
    return NextResponse.json({ ...base, alAsistente: true, aviso: `Se lo pasé al asistente: ${transcripcion}` });
  } catch (error) {
    console.error("[voz] tampoco pude pasárselo al asistente:", error);
    return NextResponse.json({
      ...base,
      aviso: `No pude interpretarlo ni pasárselo al asistente. Lo que dijiste: ${transcripcion}`,
    });
  }
}
