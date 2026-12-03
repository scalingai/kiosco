import { abrirStream, asistenteConfigurado, quienValido, type Quien } from "@/lib/asistente";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * La charla con el asistente, en vivo: reenvía el NDJSON que manda Agents.
 *
 * Solo lee —la escritura va por acciones.ts como todo— y está detrás del PIN
 * (el middleware no la deja pasar sin sesión). El navegador nunca ve el
 * secreto ni la URL de Agents: firma este servidor (src/lib/asistente.ts).
 *
 * Cuando el asistente duerme, Agents manda la historia y un evento
 * «terminada»; el chat vuelve a abrir el stream después de escribirle.
 */
export async function GET(request: Request) {
  if (!asistenteConfigurado()) {
    return Response.json(
      { error: "El asistente no está conectado (falta KIOSCO_AGENTS_SECRETO)." },
      { status: 503 },
    );
  }
  const url = new URL(request.url);
  const desde = Number.parseInt(url.searchParams.get("desde") ?? "-1", 10);
  const epoca = (url.searchParams.get("epoca") ?? "").slice(0, 80);
  let quien: Quien;
  try {
    quien = quienValido(url.searchParams.get("q") ?? "p");
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }

  let r: Response;
  try {
    r = await abrirStream(quien, Number.isFinite(desde) ? desde : -1, epoca, request.signal);
  } catch {
    return Response.json({ error: "No pude hablar con Agents." }, { status: 502 });
  }
  if (!r.ok || !r.body) {
    return Response.json(
      { error: `Agents contestó ${r.status}.` },
      { status: r.status === 401 ? 502 : r.status },
    );
  }
  return new Response(r.body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
