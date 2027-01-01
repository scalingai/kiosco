import BarraPeriodo from "@/components/BarraPeriodo";
import Solapas from "@/components/Solapas";
import { LupaVentas } from "@/components/BusquedaVentas";
import type { Rango } from "@/lib/periodo";

const SOLAPAS = [
  { ruta: "/ventas", etiqueta: "Ventas" },
  { ruta: "/ventas/analisis", etiqueta: "Análisis" },
  { ruta: "/ventas/conciliacion", etiqueta: "Mercado Pago" },
  { ruta: "/ventas/facturas", etiqueta: "Facturas" },
] as const;

/**
 * La cabecera que comparten las solapas de Ventas: las solapas y, a la
 * derecha, el período.
 *
 * Es una sola para todas porque el período tiene que sobrevivir al cambio
 * de solapa: los links de las solapas llevan los mismos parámetros, así que
 * pasar de Ventas a Análisis no te devuelve a "Hoy" sin avisar.
 */
export default function CabeceraVentas({
  rango,
  activa,
  conLupa = false,
}: {
  rango: Rango;
  /** la ruta de la solapa abierta, ej `/ventas/facturas` */
  activa: (typeof SOLAPAS)[number]["ruta"];
  /** la lupa del buscador de la tabla (sólo la solapa Ventas) */
  conLupa?: boolean;
}) {
  const parametros = new URLSearchParams({ periodo: rango.periodo });
  if (rango.periodo !== "todo") parametros.set("fecha", rango.fecha);

  return (
    <Solapas
      titulo="Ventas"
      activa={activa}
      solapas={SOLAPAS.map((s) => ({
        href: `${s.ruta}?${parametros}`,
        etiqueta: s.etiqueta,
      }))}
      junto={conLupa ? <LupaVentas /> : undefined}
    >
      {/* La barra navega a la solapa en la que estás, no siempre a /ventas. */}
      <BarraPeriodo rango={rango} base={activa} />
    </Solapas>
  );
}
