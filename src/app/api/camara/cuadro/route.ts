import { MAX_CUADRO_BYTES, guardarCuadro, ultimoCuadro } from "@/lib/camara";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * El «en vivo» de la cámara: el transmisor sube un JPEG cada ~1 s y el visor
 * lo pide. Vive en memoria; esta ruta NO toca la base (la regla de «toda
 * escritura pasa por acciones.ts» es de los datos del negocio). Va detrás del
 * PIN como toda la API: el middleware la cubre, no está en su lista de abiertas.
 */
export async function POST(request: Request) {
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_CUADRO_BYTES) {
    return Response.json({ error: "Cuadro vacío o demasiado grande." }, { status: 413 });
  }
  // JPEG empieza con FF D8: no guardamos cualquier cosa para servirla de vuelta.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return Response.json({ error: "No es un JPEG." }, { status: 400 });
  }
  const capturado = Number(request.headers.get("x-capturado"));
  return Response.json({ ok: true, en: guardarCuadro(bytes, capturado) });
}

export async function GET() {
  const cuadro = ultimoCuadro();
  if (!cuadro) return Response.json({ error: "Sin señal." }, { status: 404 });
  return new Response(new Uint8Array(cuadro.bytes), {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "no-store",
      "x-cuadro-en": String(cuadro.en),
    },
  });
}
