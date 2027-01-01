import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import CalendarioCaja from "@/components/CalendarioCaja";
import { MapaDeHoras } from "@/components/GraficosVentas";
import AnalisisNavegable from "@/components/AnalisisNavegable";
import Tira from "@/components/Tira";
import {
  demanda,
  plataDormida,
  porDia,
  porHora,
  productosVendidos,
  rangoAnterior,
  resumen,
  ventasPorRubro,
} from "@/lib/analisis";
import { diasDeCaja, plataEnElNegocio } from "@/lib/bitacora";
import { ETIQUETA_MEDIO, MEDIOS } from "@/lib/negocio";
import { hoy, leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { listarStock } from "@/lib/stock";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Análisis de ventas — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

/** "+12%" / "−8%" contra el período anterior; nada si no hay con qué comparar. */
function variacion(
  ahora: number,
  antes: number | null,
  contra = "el anterior",
): string | null {
  if (antes == null || antes <= 0) return null;
  const p = Math.round(((ahora - antes) / antes) * 100);
  return `${p > 0 ? "+" : p < 0 ? "−" : "±"}${Math.abs(p)}% que ${contra}`;
}

/**
 * «Análisis»: qué se vende, cuándo y a qué ritmo.
 *
 * Es una solapa de Ventas y no una sección nueva (CLAUDE.md: el menú tiene
 * cinco y no se le agregan más). Sigue el esqueleto de las planillas:
 * período → solapas → tira, y abajo una pregunta por vez (`AnalisisNavegable`).
 */
export default async function Analisis({
  searchParams,
}: PageProps<"/ventas/analisis">) {
  const params = await searchParams;
  const rango = resolverRango(
    leerPeriodo(uno(params.periodo) ?? "mes"),
    leerFecha(uno(params.fecha)),
  );
  const anterior = rangoAnterior(rango);

  const contra = rango.periodo === "dia" ? "el mismo día de la semana pasada" : "el anterior";

  // El calendario muestra el mes del día que se está mirando (con «todo», el
  // de hoy): un calendario de varios meses ya no se lee de un vistazo.
  const hoyIso = hoy();
  const mes = (rango.periodo === "todo" ? hoyIso : rango.fecha).slice(0, 7);
  const finDeMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

  const stock = listarStock();
  const [r, rAntes, dias, diasCaja, plata, horas, productos, rubros, dormidos, ritmo, filasDeStock] = await Promise.all([
    resumen(rango),
    anterior ? resumen(anterior) : Promise.resolve(null),
    // Sólo para saber desde cuándo hay ventas cuando el período es «todo».
    rango.desde ? Promise.resolve([]) : porDia(rango),
    diasDeCaja(`${mes}-01`, finDeMes),
    plataEnElNegocio(hoyIso),
    porHora(rango),
    productosVendidos(rango, stock),
    ventasPorRubro(rango),
    plataDormida(hoy(), 14, stock),
    demanda(hoy()),
    stock,
  ]);

  // Al peso: los centavos de un promedio son ruido en un mostrador.
  const ticket = r.ventas ? Math.round(r.cobradoCentavos / r.ventas / 100) * 100 : 0;
  const ganancia = r.conCostoCentavos - r.costoCentavos;
  // Sobre qué parte de lo vendido se sabe la ganancia. Lo que entró como total
  // suelto no tiene costo: no suma como ganancia entera ni como cero.
  const cobertura =
    r.cobradoCentavos > 0
      ? Math.min(100, Math.round((r.conCostoCentavos / r.cobradoCentavos) * 100))
      : 0;
  const masUsado = MEDIOS.reduce((a, b) => (r.porMedio[a] >= r.porMedio[b] ? a : b));

  // Días que abarca el período (hasta hoy), para el «te dura» de cada producto.
  const diasDelRango = (() => {
    const fin = rango.hasta && rango.hasta < hoy() ? rango.hasta : hoy();
    const ini = rango.desde ?? dias[0]?.fecha ?? fin;
    return Math.max(
      1,
      Math.round((Date.parse(`${fin}T12:00:00Z`) - Date.parse(`${ini}T12:00:00Z`)) / 86_400_000) + 1,
    );
  })();

  return (
    <div className="space-y-3">
      <CabeceraVentas rango={rango} activa="/ventas/analisis" />

      <Tira
        datos={[
          {
            etiqueta: "Ventas",
            valor: r.ventas,
            pie: variacion(r.ventas, rAntes?.ventas ?? null, contra) ?? undefined,
          },
          {
            etiqueta: "Ticket promedio",
            valor: formatearCentavos(ticket),
            pie:
              variacion(
                ticket,
                rAntes && rAntes.ventas ? rAntes.cobradoCentavos / rAntes.ventas : null,
                contra,
              ) ?? undefined,
          },
          {
            etiqueta: "Ganancia",
            valor: r.conCostoCentavos > 0 ? formatearCentavos(Math.round(ganancia / 100) * 100) : "—",
            tono: r.conCostoCentavos > 0 ? (ganancia < 0 ? "deuda" : "pago") : "suave",
            pie:
              r.conCostoCentavos > 0
                ? `sobre el ${cobertura}% de lo vendido, el que tiene costo`
                : "ninguna venta tiene costo cargado",
          },
          ...MEDIOS.filter((m) => m !== "banco" || r.porMedio[m] > 0).map((m) => ({
            etiqueta: ETIQUETA_MEDIO[m],
            valor: formatearCentavos(r.porMedio[m]),
            tono: (r.porMedio[m] > 0 ? "normal" : "suave") as "normal" | "suave",
            pie:
              r.cobradoCentavos > 0
                ? `${Math.round((r.porMedio[m] / r.cobradoCentavos) * 100)}% del total${m === masUsado && r.porMedio[m] > 0 ? " · el más usado" : ""}`
                : undefined,
          })),
        ]}
        destacado={{
          etiqueta: "Cobrado",
          valor: formatearCentavos(r.cobradoCentavos),
          pie:
            variacion(r.cobradoCentavos, rAntes?.cobradoCentavos ?? null, contra) ??
            rango.titulo,
        }}
      />

      <AnalisisNavegable
        productos={productos}
        rubros={rubros}
        dormidos={dormidos}
        ritmo={ritmo}
        deStock={Object.fromEntries(
          filasDeStock.map((f) => [f.id, { imagen: f.imagenUrl ?? f.imagenOrigenUrl, imagenRubro: f.imagenRubroUrl, hay: f.hay }]),
        )}
        diasDelRango={diasDelRango}
        titulo={rango.titulo}
        horas={<MapaDeHoras celdas={horas} />}
        caja={<CalendarioCaja mes={mes} dias={diasCaja} plata={plata} hoy={hoyIso} />}
      />
    </div>
  );
}
