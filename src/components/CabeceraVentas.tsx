import BarraPeriodo from "@/components/BarraPeriodo";
import Solapas from "@/components/Solapas";
import { LupaVentas } from "@/components/BusquedaVentas";
import type { Rango } from "@/lib/periodo";

const SOLAPAS = [
  { ruta: "/ventas", etiqueta: "Ventas" },
  { ruta: "/fiado", etiqueta: "Fiado" },
  { ruta: "/historial", etiqueta: "Historial" },
  { ruta: "/ventas/analisis", etiqueta: "Análisis" },
  { ruta: "/ventas/conciliacion", etiqueta: "Mercado Pago" },
  { ruta: "/ventas/facturas", etiqueta: "Facturas" },
] as const;

/**
 * La cabecera que comparten las solapas de Ventas: las solapas y, a la
 * derecha, el período.
 *
 * Es una sola para las tres porque el período tiene que sobrevivir al cambio
 * de solapa: los links de las solapas llevan los mismos parámetros, así que
 * pasar de Ventas a Fiado no te devuelve a "Hoy" sin avisar.
 */
export default function CabeceraVentas({
  rango,
  activa,
  deben,
  conLupa = false,
}: {
  rango: Rango;
  /** la ruta de la solapa abierta, ej `/fiado` */
  activa: (typeof SOLAPAS)[number]["ruta"];
  /** cuántos clientes deben: el aviso de la solapa Fiado sin entrar */
  deben?: number;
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
        cuenta: s.ruta === "/fiado" ? deben : undefined,
      }))}
      junto={conLupa ? <LupaVentas /> : undefined}
    >
      {/* La barra navega a la solapa en la que estás, no siempre a /ventas. */}
      <BarraPeriodo rango={rango} base={activa} />
    </Solapas>
  );
}
