import { suscribirseAlVivo, ultimoCuadro } from "@/lib/camara";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * El en vivo como stream MJPEG (`multipart/x-mixed-replace`): un `<img>` lo
 * muestra como video en Chrome, Firefox y Safari. Empuja cada cuadro apenas
 * llega. No toca la base y va detrás del PIN (el middleware la cubre).
 */
export async function GET(request: Request) {
  const codificador = new TextEncoder();
  let baja: (() => void) | null = null;
  let latido: ReturnType<typeof setInterval> | null = null;

  const cerrar = () => {
    baja?.();
    baja = null;
    if (latido) clearInterval(latido);
    latido = null;
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const mandar = ({ bytes, capturado }: { bytes: Buffer; capturado: number }) => {
        // Si el cliente no lee y se acumula, se descarta el cuadro: el en vivo no hace cola.
        if ((controller.desiredSize ?? 1) <= 0) return;
        try {
          controller.enqueue(
            codificador.encode(`--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: ${bytes.length}\r\nX-Capturado: ${capturado}\r\n\r\n`),
          );
          controller.enqueue(new Uint8Array(bytes));
          controller.enqueue(codificador.encode("\r\n"));
        } catch {
          cerrar();
        }
      };
      const ultimo = ultimoCuadro();
      if (ultimo) mandar(ultimo);
      baja = suscribirseAlVivo(mandar);
      request.signal.addEventListener("abort", () => {
        cerrar();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel: cerrar,
  });

  return new Response(stream, {
    headers: {
      "content-type": "multipart/x-mixed-replace; boundary=cuadro",
      // no-transform: que el server no lo comprima (gzip junta bytes y el video sale a los tirones).
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
      connection: "keep-alive",
    },
  });
}
