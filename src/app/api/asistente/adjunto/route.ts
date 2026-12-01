import { RE_ADJUNTO, asistenteConfigurado, traerAdjunto } from "@/lib/asistente";

export const runtime = "nodejs";

/** Una foto que Agus le mandó al asistente, para dibujarla en la charla. Solo lee. */
export async function GET(request: Request) {
  const archivo = new URL(request.url).searchParams.get("a") ?? "";
  if (!asistenteConfigurado() || !RE_ADJUNTO.test(archivo)) {
    return new Response(null, { status: 404 });
  }
  let r: Response;
  try {
    r = await traerAdjunto(archivo);
  } catch {
    return new Response(null, { status: 502 });
  }
  if (!r.ok || !r.body) return new Response(null, { status: r.status === 401 ? 502 : r.status });
  const tipo = r.headers.get("content-type") ?? "application/octet-stream";
  if (!/^(image\/|application\/pdf)/.test(tipo)) return new Response(null, { status: 415 });
  return new Response(r.body, {
    headers: {
      "content-type": tipo,
      "cache-control": "private, max-age=86400",
      "content-security-policy": "sandbox; default-src 'none'",
      "x-content-type-options": "nosniff",
    },
  });
}
