import type { ReactNode } from "react";
import Link from "next/link";
import CentrarActiva from "@/components/CentrarActiva";

/**
 * Las solapas de adentro de una sección.
 *
 * Son la mitad del rediseño del menú: el menú bajó de once entradas a cinco
 * porque cosas que eran pantallas pasaron a ser solapas. Fiado es una venta que
 * todavía no se cobró y Compras es de dónde salió lo que hay en Stock — como
 * entradas sueltas te obligaban a saber de antemano en qué pantalla vive el
 * dato; acá están donde uno las iría a buscar.
 *
 * Cada solapa es una ruta de verdad, no un estado del navegador: se puede
 * guardar, compartir y recargar sin perder dónde estabas. Y como el `href`
 * conserva los parámetros, cambiar de solapa no te saca del período que estabas
 * mirando.
 *
 * Las pantallas no llevan título (Agus, 26/12): la solapa marcada y el menú ya
 * dicen dónde estás, y ese renglón le sacaba lugar a la planilla. Lo que iba al
 * lado del título —el período, los botones— va a la derecha de las solapas, en
 * el mismo renglón; si no entra (celular), baja al siguiente. El título queda
 * sólo para el lector de pantalla.
 */
export default function Solapas({
  solapas,
  activa,
  titulo,
  junto,
  children,
}: {
  solapas: { href: string; etiqueta: string; cuenta?: number }[];
  /** el `href` de la que está abierta */
  activa: string;
  /** la sección, para el lector de pantalla: no se dibuja */
  titulo: string;
  /** lo que va pegado a las solapas, en el hueco del medio (la lupa de Ventas) */
  junto?: ReactNode;
  /** lo que va a la derecha: el período, los botones de carga */
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-1 in-[.al-borde]:px-4 in-[.al-borde]:pb-3 sm:in-[.al-borde]:px-0">
      <h1 className="sr-only">{titulo}</h1>
      <div className="flex max-w-full min-w-0 items-center gap-2">
      <nav className="vidrio flex max-w-full gap-0.5 overflow-x-auto rounded-full! p-1 [scrollbar-width:none]">
        {solapas.map(({ href, etiqueta, cuenta }) => {
          const esta = href.split("?")[0] === activa.split("?")[0];
          return (
            <Link
              key={href}
              href={href}
              aria-current={esta ? "page" : undefined}
              className={
                "flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-colors " +
                (esta
                  ? "bg-white font-medium text-tinta shadow-sm"
                  : "text-tinta/80 hover:bg-white/40 hover:text-tinta")
              }
            >
              {etiqueta}
              {cuenta !== undefined && cuenta > 0 && (
                <span
                  className={
                    "cifra rounded px-1 py-px text-[0.65rem] " +
                    (esta ? "bg-acento-tenue text-acento" : "bg-papel-hondo")
                  }
                >
                  {cuenta}
                </span>
              )}
            </Link>
          );
        })}
        <CentrarActiva ruta={activa} />
      </nav>
      {junto && <div className="shrink-0">{junto}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>}
    </header>
  );
}
