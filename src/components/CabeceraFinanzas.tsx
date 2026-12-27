import type { ReactNode } from "react";
import BarraPeriodo from "@/components/BarraPeriodo";
import Solapas from "@/components/Solapas";
import type { Rango } from "@/lib/periodo";

const SOLAPAS = [
  { href: "/finanzas", etiqueta: "Balance" },
  { href: "/finanzas/resultado", etiqueta: "Resultado" },
  { href: "/inversion", etiqueta: "Inversión" },
  { href: "/finanzas/reparto", etiqueta: "Reparto" },
] as const;

/**
 * La cabecera que comparten las solapas de Finanzas: las solapas y, a la
 * derecha, el período.
 *
 * El período sólo aparece en Balance. La inversión y el reparto son acumulados
 * —lo que se puso desde que se abrió, lo que se ganó y se retiró desde
 * siempre— y ponerles un "Hoy" arriba sugeriría que cambian de un día a otro.
 */
export default function CabeceraFinanzas({
  activa,
  rango,
  acciones,
}: {
  /** el `href` de la solapa abierta */
  activa: (typeof SOLAPAS)[number]["href"];
  /** si viene, se dibuja la barra de período; las solapas acumuladas no lo pasan */
  rango?: Rango;
  /** botones de carga, a la derecha de las solapas */
  acciones?: ReactNode;
}) {
  return (
    <Solapas titulo="Finanzas" activa={activa} solapas={[...SOLAPAS]}>
      {(rango || acciones) && (
        <>
          {rango && <BarraPeriodo rango={rango} base={activa} />}
          {acciones}
        </>
      )}
    </Solapas>
  );
}
