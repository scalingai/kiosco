import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import RefrescarSolo from "@/components/RefrescarSolo";
import TablaVentas from "@/components/TablaVentas";
import PantallaPlanilla from "@/components/PantallaPlanilla";
import { ProveedorBusqueda } from "@/components/BusquedaVentas";
import Tira, { type Dato } from "@/components/Tira";
import { BarrasPorHora, PorLote } from "@/components/PulsoVentas";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { DIAS_RAROS, lotesDeHoy } from "@/lib/lotes-cuentas";
import { calcularPulso, enJornada } from "@/lib/pulso-dia";
import { formatearCentavos } from "@/lib/plata";
import { totalesDelPeriodo } from "@/lib/finanzas";
import Discreto from "@/components/Discreto";
import CifraViva from "@/components/CifraViva";
import { rolActual } from "@/lib/sesion";
import VentasEmpleado from "@/components/VentasEmpleado";
import { listarParaVender } from "@/lib/stock";
import {
  listarVentas,
  resumenDeVentas,
  TOPE_FILAS,
  ventasPorHora,
} from "@/lib/ventas";

/** el mismo día de la semana anterior, `AAAA-MM-DD` */
const semanaAntes = (fecha: string) =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);

const DIA_SEMANA = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", timeZone: "UTC" });
const alPeso = (c: number) => formatearCentavos(Math.round(c / 100) * 100);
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
  const [filas, resumen, productos, horasHoy, horasAntes, totales] = await Promise.all([
    listarVentas(rango),
    resumenDeVentas(rango),
    // Para «Modificar» una venta: agregar un producto necesita el catálogo.
    listarParaVender().then((l) => l.filter((p) => !p.esInsumo)),
    // El pulso del día: hora por hora, y el mismo día de la semana pasada para comparar.
    esDia ? ventasPorHora(rango) : null,
    esDia ? ventasPorHora(resolverRango("dia", semanaAntes(rango.fecha))) : null,
    // La ganancia, con la misma cuenta que Finanzas: dos números distintos no sirven.
    totalesDelPeriodo(rango),
  ]);

  const fechaAntes = esDia ? semanaAntes(rango.fecha) : null;
  const nombreAntes = fechaAntes ? DIA_SEMANA.format(new Date(`${fechaAntes}T12:00:00Z`)).replace(",", "") + (DIAS_RAROS[fechaAntes] ? ` (${DIAS_RAROS[fechaAntes].motivo})` : "") : "";
  const horaActual = esDia && rango.esActual ? Number(HORA_AR.format(new Date())) % 24 : null;
  const ahora = horaActual == null ? null : enJornada(horaActual);
  const pulso =
    horasHoy && horasAntes
      ? calcularPulso(
          horasHoy.porHora,
          horasAntes.porHora,
          horaActual,
        )
      : null;

  const lotes = horasHoy
    ? lotesDeHoy(
        horasHoy.porHora.map((h) => ({ fecha: rango.fecha, hora: h.hora, ventas: h.ventas, cobradoCentavos: h.centavos, gananciaCentavos: 0 })),
        rango.fecha,
        ahora ?? 24,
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
      cabecera={<CabeceraVentas rango={rango} activa="/ventas" conLupa />}
      tira={
      // Con el ojito cerrado se tapan todas, como en el Inicio.
      <Discreto>
      <Tira
        datos={(
          [
            {
              etiqueta: "Ventas",
              valor: resumen.cobradas,
              grande: true,
              pie: (
                <>
                  {esDia && resumen.cobradas > 0 && <span className="cifra-suelta block whitespace-nowrap text-sm text-tinta">{formatearCentavos(ticket)} cada una</span>}
                  {resumen.anuladas > 0 && <span className="mt-0.5 block">{resumen.anuladas} {resumen.anuladas === 1 ? "anulada" : "anuladas"}</span>}
                </>
              ),
            },
            // En el día va adentro de Ventas; sin los gráficos hay lugar de sobra.
            !esDia && { etiqueta: "Ticket promedio", valor: formatearCentavos(ticket), grande: true, pie: "lo que se lleva cada uno" },
            pulso && {
              etiqueta: "Por hora",
              valor: null,
              contenido: <BarrasPorHora pulso={pulso} nombreAntes={nombreAntes} ahora={ahora} />,
            },
            // Lo que dejaron estas ventas, antes de los gastos (Agus, 01/01). Sin costo
            // cargado no hay ganancia que mostrar: se dice, no se pone un cero.
            resumen.cobradas > 0 && {
              etiqueta: "Ganancia",
              larga: true,
              // Con su ojito, como Cobrado: que el cliente no la vea (Agus D, 02/01).
              ojito: true,
              grande: true,
              tono: totales.margenCentavos < 0 ? "deuda" : "pago",
              valor:
                totales.ventasConCostoCentavos > 0 ? (
                  <CifraViva texto={alPeso(totales.margenCentavos)} />
                ) : (
                  "—"
                ),
              pie:
                totales.ventasConCostoCentavos > 0 ? (
                  <>
                    <span className="cifra-suelta block text-sm text-tinta">
                      {Math.round((totales.margenCentavos / totales.ventasConCostoCentavos) * 100)}% de lo vendido
                    </span>
                    <span className="mt-0.5 block">
                      antes de gastos
                      {!totales.coberturaCompleta && ` · sobre el ${Math.floor(totales.coberturaPorcentaje ?? 0)}% con costo`}
                    </span>
                  </>
                ) : (
                  "falta cargar los costos"
                ),
            },
            lotes && { etiqueta: "Lotes de gente", valor: null, soloCompu: true, contenido: <PorLote lotes={lotes} /> },
            // Un cero no dice nada: aparece sólo cuando hay.
            resumen.pendientes > 0 && {
              etiqueta: "Pendientes",
              valor: resumen.pendientes,
              tono: "deuda",
              pie: "esperando el cobro",
            },
          ] as (Dato | false | null)[]
        ).filter((d): d is Dato => Boolean(d))}
        destacado={{
          etiqueta: "Cobrado",
          valor: alPeso(resumen.cobradoCentavos),
          tono: "pago",
          pie:
            pulso && pulso.variacion !== null ? (
              <span>
                <span className={pulso.variacion >= 0 ? "font-semibold text-pago" : "font-semibold text-deuda"}>
                  {pulso.variacion >= 0 ? "▲" : "▼"} {Math.abs(pulso.variacion)}%
                </span>{" "}
                vs {nombreAntes}
                {rango.esActual ? " a esta hora" : ""} ({alPeso(pulso.antesHastaAhora)})
              </span>
            ) : (
              rango.titulo
            ),
        }}
      />
      </Discreto>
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
