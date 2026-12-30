import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import RefrescarSolo from "@/components/RefrescarSolo";
import TablaVentas from "@/components/TablaVentas";
import PantallaPlanilla from "@/components/PantallaPlanilla";
import { ProveedorBusqueda } from "@/components/BusquedaVentas";
import Tira, { type Dato } from "@/components/Tira";
import { BarrasPorHora, PorTurno } from "@/components/PulsoVentas";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { calcularPulso } from "@/lib/pulso-dia";
import { formatearCentavos } from "@/lib/plata";
import { rolActual } from "@/lib/sesion";
import VentasEmpleado from "@/components/VentasEmpleado";
import { listarParaVender } from "@/lib/stock";
import {
  contarDeudores,
  listarVentas,
  resumenDeVentas,
  TOPE_FILAS,
  ventasPorHora,
} from "@/lib/ventas";

/** el mismo día de la semana anterior, `AAAA-MM-DD` */
const semanaAntes = (fecha: string) =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);

const DIA_SEMANA = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", timeZone: "UTC" });
const HORA_AR = new Intl.DateTimeFormat("es-AR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" });

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ventas — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

export default async function Ventas({ searchParams }: PageProps<"/ventas">) {
  if ((await rolActual()) !== "admin") return <VentasEmpleado />;

  const params = await searchParams;
  const rango = resolverRango(
    leerPeriodo(uno(params.periodo)),
    leerFecha(uno(params.fecha)),
  );

  const esDia = rango.periodo === "dia";
  const [filas, resumen, deben, productos, horasHoy, horasAntes] = await Promise.all([
    listarVentas(rango),
    resumenDeVentas(rango),
    contarDeudores(),
    // Para «Modificar» una venta: agregar un producto necesita el catálogo.
    listarParaVender().then((l) => l.filter((p) => !p.esInsumo)),
    // El pulso del día: hora por hora, y el mismo día de la semana pasada para comparar.
    esDia ? ventasPorHora(rango) : null,
    esDia ? ventasPorHora(resolverRango("dia", semanaAntes(rango.fecha))) : null,
  ]);

  const fechaAntes = esDia ? semanaAntes(rango.fecha) : null;
  const nombreAntes = fechaAntes ? DIA_SEMANA.format(new Date(`${fechaAntes}T12:00:00Z`)).replace(",", "") : "";
  const pulso =
    horasHoy && horasAntes
      ? calcularPulso(
          horasHoy.porHora,
          horasAntes.porHora,
          rango.esActual ? Number(HORA_AR.format(new Date())) % 24 : null,
        )
      : null;

  // El ticket promedio se saca sobre lo cobrado: una venta anulada o esperando
  // el QR no es plata que entró.
  const ticket = resumen.cobradas
    ? Math.round(resumen.cobradoCentavos / resumen.cobradas / 100) * 100
    : 0;

  const recortada = resumen.cobradas + resumen.pendientes + resumen.anuladas > TOPE_FILAS;

  return (
    <ProveedorBusqueda>
    <PantallaPlanilla
      cabecera={<CabeceraVentas rango={rango} activa="/ventas" deben={deben} conLupa />}
      tira={

      <Tira
        datos={(
          [
            { etiqueta: "Ventas", valor: resumen.cobradas },
            { etiqueta: "Ticket promedio", valor: formatearCentavos(ticket) },
            pulso && {
              etiqueta: "Por hora",
              valor: null,
              contenido: <BarrasPorHora pulso={pulso} nombreAntes={nombreAntes} />,
            },
            pulso && { etiqueta: "Por turno", valor: null, soloCompu: true, contenido: <PorTurno pulso={pulso} /> },
            // Los ceros no dicen nada: pendientes y anuladas aparecen sólo cuando hay.
            resumen.pendientes > 0 && {
              etiqueta: "Pendientes",
              valor: resumen.pendientes,
              tono: "deuda",
              pie: "esperando el cobro",
            },
            resumen.anuladas > 0 && { etiqueta: "Anuladas", valor: resumen.anuladas, tono: "suave" },
          ] as (Dato | false | null)[]
        ).filter((d): d is Dato => Boolean(d))}
        destacado={{
          etiqueta: "Cobrado",
          valor: formatearCentavos(resumen.cobradoCentavos),
          tono: "pago",
          pie:
            pulso && pulso.variacion !== null ? (
              <span>
                <span className={pulso.variacion >= 0 ? "font-semibold text-pago" : "font-semibold text-deuda"}>
                  {pulso.variacion >= 0 ? "▲" : "▼"} {Math.abs(pulso.variacion)}%
                </span>{" "}
                vs {nombreAntes}
                {rango.esActual ? " a esta hora" : ""} ({formatearCentavos(pulso.antesHastaAhora)})
              </span>
            ) : (
              rango.titulo
            ),
        }}
      />
      }
      pie={
          recortada
            ? `Se muestran las últimas ${TOPE_FILAS} ventas; los números de arriba cuentan el período entero.`
            : undefined
        }
      >
      {/* Mirando hoy, la planilla se pone al día sola: un cobro que entra a
          Mercado Pago pasa a «Cobrada · MP ✓» sin recargar (Agus, 14/12). */}
      {rango.esActual && <RefrescarSolo cadaMs={15_000} />}
        <TablaVentas filas={filas} productos={productos} conFecha={rango.periodo !== "dia"} />
    </PantallaPlanilla>
    </ProveedorBusqueda>
  );
}
