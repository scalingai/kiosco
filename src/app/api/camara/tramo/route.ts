import {
  analisisCamara,
  MAX_TRAMO_BYTES,
  esArchivoValido,
  esDiaValido,
  extensionDe,
  guardarTramo,
  leerTramo,
  leerTranscripcion,
  listarDia,
  listarDias,
} from "@/lib/camara";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Las grabaciones de la cámara, tramos de un minuto en disco. Esta ruta NO toca
 * la base (la regla de «nada de route handlers que inserten» es de los datos
 * del negocio) y va detrás del PIN: el middleware la cubre.
 *
 * - POST ?inicio=<ms>   el tramo (cuerpo = el archivo, content-type = su formato)
 * - GET                 los días con grabaciones
 * - GET ?dia=           los tramos de ese día
 * - GET ?dia=&archivo=  el archivo, con soporte de Range (Safari lo exige)
 * - GET ?dia=&analisis=1  el análisis del día (resumen y destacados)
 * - GET ?dia=&archivo=&transcripcion=1  lo que se dijo en ese tramo ({texto} o {texto: null})
 */
export async function POST(request: Request) {
  const inicio = Number(new URL(request.url).searchParams.get("inicio"));
  if (!Number.isFinite(inicio) || inicio < 1e12 || inicio > Date.now() + 86_400_000) {
    return Response.json({ error: "Falta la hora de inicio del tramo." }, { status: 400 });
  }
  const largo = Number(request.headers.get("content-length") ?? 0);
  if (largo > MAX_TRAMO_BYTES) return Response.json({ error: "Tramo demasiado grande." }, { status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0) return Response.json({ error: "Tramo vacío." }, { status: 400 });
  if (bytes.length > MAX_TRAMO_BYTES) return Response.json({ error: "Tramo demasiado grande." }, { status: 413 });
  const guardado = await guardarTramo(inicio, bytes, extensionDe(request.headers.get("content-type") ?? ""));
  return Response.json({ ok: true, ...guardado });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const dia = params.get("dia");
  const archivo = params.get("archivo");

  if (!dia) return Response.json({ dias: await listarDias() }, { headers: { "cache-control": "no-store" } });
  if (!esDiaValido(dia)) return Response.json({ error: "Día inválido." }, { status: 400 });
  if (params.get("analisis")) return Response.json(await analisisCamara(dia), { headers: { "cache-control": "no-store" } });
  if (!archivo) return Response.json({ dia, tramos: await listarDia(dia) }, { headers: { "cache-control": "no-store" } });
  if (!esArchivoValido(archivo)) return Response.json({ error: "Archivo inválido." }, { status: 400 });

  if (params.get("transcripcion")) {
    const t = await leerTranscripcion(dia, archivo);
    return Response.json({ texto: t?.texto ?? null, pulida: t?.pulida ?? null }, { headers: { "cache-control": "no-store" } });
  }

  const datos = await leerTramo(dia, archivo);
  if (!datos) return Response.json({ error: "No existe ese tramo." }, { status: 404 });

  const tipo = archivo.endsWith(".mp4") ? "video/mp4" : "video/webm";
  const total = datos.length;
  const base = { "content-type": tipo, "accept-ranges": "bytes", "cache-control": "private, max-age=3600" };

  const rango = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (!rango || (rango[1] === "" && rango[2] === "")) {
    return new Response(new Uint8Array(datos), { headers: { ...base, "content-length": String(total) } });
  }
  let desde: number;
  let hasta: number;
  if (rango[1] === "") {
    desde = Math.max(0, total - Number(rango[2])); // bytes=-N: los últimos N
    hasta = total - 1;
  } else {
    desde = Number(rango[1]);
    hasta = rango[2] === "" ? total - 1 : Math.min(Number(rango[2]), total - 1);
  }
  if (desde >= total || desde > hasta) {
    return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${total}` } });
  }
  return new Response(new Uint8Array(datos.subarray(desde, hasta + 1)), {
    status: 206,
    headers: { ...base, "content-length": String(hasta - desde + 1), "content-range": `bytes ${desde}-${hasta}/${total}` },
  });
}
