import { LupaVentas, ProveedorBusqueda } from "@/components/BusquedaVentas";
import PantallaPlanilla from "@/components/PantallaPlanilla";
import RefrescarSolo from "@/components/RefrescarSolo";
import Solapas from "@/components/Solapas";
import TablaVentas from "@/components/TablaVentas";
import { leerFecha, resolverRango } from "@/lib/periodo";
import { listarVentas } from "@/lib/ventas";
import { ventasSinCostos } from "@/lib/vista-empleado";

/**
 * Ventas para el empleado (Agus, 30/12: «solo ventas pero sin estadísticas ni
 * KPI ni nada»): las de la jornada, una por renglón. Sin tira de números, sin
 * totales, sin otros días y sin modificar ni anular.
 */
export default async function VentasEmpleado() {
  const filas = await listarVentas(resolverRango("dia", leerFecha(undefined)));
  return (
    <ProveedorBusqueda>
      <PantallaPlanilla
        cabecera={
          <Solapas
            titulo="Ventas"
            activa="/ventas"
            solapas={[{ href: "/ventas", etiqueta: "Ventas de hoy" }]}
            junto={<LupaVentas />}
          />
        }
      >
        <RefrescarSolo cadaMs={15_000} />
        <TablaVentas filas={ventasSinCostos(filas)} productos={[]} conFecha={false} soloMirar />
      </PantallaPlanilla>
    </ProveedorBusqueda>
  );
}
