import { avisosDesde } from "@/lib/avisos-en-pantalla";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Los cartelitos de cobros y ventas para la app en la compu. Sólo lee lo que el
 * vigía anotó en memoria; está detrás del PIN como toda la API.
 */
export async function GET(request: Request) {
  const desde = Number.parseInt(new URL(request.url).searchParams.get("desde") ?? "-1", 10);
  return Response.json(avisosDesde(Number.isFinite(desde) ? desde : -1), {
    headers: { "cache-control": "no-store" },
  });
}
