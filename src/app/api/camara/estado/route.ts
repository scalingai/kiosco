import { ultimoCuadro } from "@/lib/camara";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** La hora (ms) del último cuadro recibido, para el «Sin señal» del visor. Detrás del PIN. */
export async function GET() {
  return Response.json({ ultimoCuadroEn: ultimoCuadro()?.en ?? null, ahora: Date.now() }, { headers: { "cache-control": "no-store" } });
}
