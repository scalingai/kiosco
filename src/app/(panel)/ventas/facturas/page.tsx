import PantallaPlanilla from "@/components/PantallaPlanilla";
import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import Tira from "@/components/Tira";
import Aviso from "@/components/ui/Aviso";
import { clasesDeBoton } from "@/components/ui/Boton";
import { estadoArca, facturasEntre, topeMonotributo } from "@/lib/arca/facturacion";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { contarDeudores } from "@/lib/ventas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Facturas — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

const HORA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type Fila = Awaited<ReturnType<typeof facturasEntre>>[number];

const ESTADO: Record<string, { texto: string; clase: string }> = {
  emitida: { texto: "Emitida", clase: "text-pago" },
  rechazada: { texto: "Rechazada", clase: "text-deuda" },
  incierta: { texto: "Esperando ARCA", clase: "text-tinta-suave" },
};

const columnas: Columna<Fila>[] = [
  { clave: "cuando", titulo: "Cuándo", ancho: "w-28", celda: (f) => <span className="cifra whitespace-nowrap">{HORA.format(f.hora)}</span> },
  {
    clave: "numero",
    titulo: "Comprobante",
    ancho: "min-w-40",
    celda: (f) => (f.comprobante ? <span className="cifra">{f.comprobante}</span> : <Nada />),
  },
  {
    clave: "estado",
    titulo: "Estado",
    ancho: "min-w-32",
    celda: (f) => (
      <span className={ESTADO[f.estado]?.clase} title={f.error ?? undefined}>
        {ESTADO[f.estado]?.texto ?? f.estado}
        {f.estado === "rechazada" && f.error ? <span className="block text-xs text-tinta-suave">{f.error}</span> : null}
      </span>
    ),
  },
  { clave: "cae", titulo: "CAE", ancho: "min-w-36", celda: (f) => (f.cae ? <span className="cifra">{f.cae}</span> : <Nada />) },
  {
    clave: "importe",
    titulo: "Importe",
    numerica: true,
    celda: (f) => formatearCentavos(f.importeCentavos),
    total: (fs) =>
      formatearCentavos(fs.filter((f) => f.estado === "emitida").reduce((t, f) => t + f.importeCentavos, 0)),
  },
  {
    clave: "pdf",
    titulo: "",
    ancho: "w-48",
    celda: (f) =>
      f.estado === "emitida" ? (
        <span className="flex gap-1">
          <a
            className={clasesDeBoton({ variante: "secundario", tamano: "chico" })}
            href={`/api/facturas/pdf?id=${f.id}&formato=ticket`}
            target="_blank"
            rel="noopener"
          >
            Ticket
          </a>
          <a
            className={clasesDeBoton({ variante: "texto", tamano: "chico" })}
            href={`/api/facturas/pdf?id=${f.id}&formato=a4&descargar=1`}
          >
            PDF
          </a>
        </span>
      ) : (
        <Nada />
      ),
  },
];

/**
 * Las Factura C que hizo la app (una por cobro de Mercado Pago con venta), con
 * su PDF en ticket de 80 mm o en A4, de a una o todas las del período.
 */
export default async function Facturas({ searchParams }: PageProps<"/ventas/facturas">) {
  const params = await searchParams;
  const rango = resolverRango(leerPeriodo(uno(params.periodo)), leerFecha(uno(params.fecha)));
  const [deben, arca, filas, tope] = await Promise.all([
    contarDeudores(),
    estadoArca(),
    facturasEntre(rango.desde, rango.hasta),
    topeMonotributo(),
  ]);
  const usoTope = tope.usoMilesimas === null ? null : `${Math.round(tope.usoMilesimas / 10)}%`;

  const emitidas = filas.filter((f) => f.estado === "emitida");
  const rechazadas = filas.filter((f) => f.estado === "rechazada").length;
  const esperando = filas.filter((f) => f.estado === "incierta").length;
  const total = emitidas.reduce((t, f) => t + f.importeCentavos, 0);

  const lote = new URLSearchParams();
  if (rango.desde) lote.set("desde", rango.desde);
  else if (filas.length) lote.set("desde", filas[filas.length - 1].fecha);
  if (rango.hasta) lote.set("hasta", rango.hasta);
  else if (filas.length) lote.set("hasta", filas[0].fecha);

  const prendida = arca.configurada && arca.facturarDesde;

  return (
    <PantallaPlanilla
      cabecera={<CabeceraVentas rango={rango} activa="/ventas/facturas" deben={deben} />}
      avisos={
        <>
      {!arca.configurada ? (
        <Aviso>La factura electrónica todavía no está configurada. Pedíselo al asistente.</Aviso>
      ) : !prendida ? (
        <Aviso>
          La factura automática está apagada: los cobros de Mercado Pago no se facturan solos. Pedile al
          asistente que la prenda.
        </Aviso>
      ) : null}
      {rechazadas > 0 && (
        <Aviso tono="error">
          {rechazadas === 1 ? "Una factura fue rechazada" : `${rechazadas} facturas fueron rechazadas`} por ARCA.
          El motivo está en la lista; el asistente la puede reintentar.
        </Aviso>
      )}

      {(tope.aviso === "cerca" || tope.aviso === "pasado") ? (
        <Aviso tono={tope.aviso === "pasado" ? "error" : "atencion"}>
          Con lo facturado, el año da {formatearCentavos(tope.anualizadoCentavos)}: {usoTope} del tope de la
          categoría {tope.categoria} ({formatearCentavos(tope.topeAnualCentavos ?? 0)}).{" "}
          {tope.aviso === "pasado" ? "Te pasás: hablalo con el contador." : "Conviene hablarlo con el contador."}
        </Aviso>
      ) : tope.ritmoMilesimas !== null && tope.ritmoMilesimas >= 800 ? (
        <Aviso tono="atencion">
          Al ritmo de los últimos 30 días, el año daría {formatearCentavos(tope.ritmoAnualCentavos)}:{" "}
          {Math.round(tope.ritmoMilesimas / 10)}% del tope de la categoría {tope.categoria} (
          {formatearCentavos(tope.topeAnualCentavos ?? 0)}). Conviene hablarlo con el contador antes de la
          recategorización.
        </Aviso>
      ) : null}
        </>
      }
      tira={
      <Tira
        datos={[
          { etiqueta: "Facturas", valor: emitidas.length },
          { etiqueta: "Rechazadas", valor: rechazadas, tono: rechazadas ? "deuda" : "suave" },
          { etiqueta: "Esperando ARCA", valor: esperando, tono: "suave" },
          {
            etiqueta: `Tope cat. ${tope.categoria}`,
            valor: usoTope ?? "—",
            tono: tope.aviso === "pasado" ? "deuda" : tope.aviso === "cerca" ? "deuda" : "suave",
          },
          {
            etiqueta: "Automática",
            valor: prendida ? "Prendida" : "Apagada",
            tono: prendida ? "pago" : "suave",
          },
        ]}
        destacado={{ etiqueta: "Facturado", valor: formatearCentavos(total), pie: rango.titulo }}
      />
      }
    >
      {emitidas.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linea px-4 py-1.5 text-xs text-tinta-suave sm:px-6">
          Facturas C ({filas.length})
            <span className="flex gap-1">
              <a
                className={clasesDeBoton({ variante: "secundario", tamano: "chico" })}
                href={`/api/facturas/pdf?${lote}&formato=a4&descargar=1`}
              >
                Bajar todas (A4)
              </a>
              <a
                className={clasesDeBoton({ variante: "texto", tamano: "chico" })}
                href={`/api/facturas/pdf?${lote}&formato=ticket&descargar=1`}
              >
                Todas en ticket
              </a>
            </span>
        </div>
      )}
        <Tabla columnas={columnas} filas={filas} claveDe={(f) => f.id} vacio="No hay facturas en este período." />
    </PantallaPlanilla>
  );
}
