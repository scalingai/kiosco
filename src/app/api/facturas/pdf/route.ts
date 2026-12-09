import { facturasParaImprimir } from "@/lib/arca/facturacion";
import { pdfDeFacturas, type FormatoPdf } from "@/lib/arca/pdf";

/**
 * El PDF de las facturas, de a una (`?id=`) o por lote (`?desde=&hasta=`, días
 * AAAA-MM-DD). `formato=ticket` (80 mm, para la ticketera) o `a4`.
 * `descargar=1` lo baja; si no, se abre en el navegador para imprimir.
 *
 * Sólo lee: la escritura sigue pasando por `acciones.ts`. Está detrás del PIN
 * como el resto de la app.
 */
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(pedido: Request) {
  const url = new URL(pedido.url);
  const formato: FormatoPdf = url.searchParams.get("formato") === "a4" ? "a4" : "ticket";
  const ids = url.searchParams.getAll("id");
  const desde = url.searchParams.get("desde");
  const hasta = url.searchParams.get("hasta");
  if (!ids.length && !(desde && DIA.test(desde))) {
    return new Response("Falta ?id= o ?desde=", { status: 400 });
  }
  const lista = await facturasParaImprimir(
    ids.length ? { ids } : { desde, hasta: hasta && DIA.test(hasta) ? hasta : desde },
  );
  if (!lista.length) return new Response("No hay facturas emitidas para eso", { status: 404 });

  const pdf = await pdfDeFacturas(lista, formato);
  const nombre =
    lista.length === 1
      ? `factura-C-${String(lista[0].puntoVenta).padStart(5, "0")}-${String(lista[0].numero).padStart(8, "0")}.pdf`
      : `facturas-${desde}${hasta && hasta !== desde ? `-al-${hasta}` : ""}.pdf`;
  const modo = url.searchParams.get("descargar") ? "attachment" : "inline";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${modo}; filename="${nombre}"`,
      "cache-control": "no-store",
    },
  });
}
