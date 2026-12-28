import type { ReactNode } from "react";

/**
 * Una pantalla que es UNA planilla (Ventas, Fiado, Historial, Facturas,
 * Pedidos, Balance): la hoja blanca ES la tabla (Agus, 28/12: «no me gusta que
 * esté flotando… podría llegar hasta el borde izquierdo, derecho y abajo»).
 *
 * La hoja ya es una ventana apoyada sobre el rojo; meterle adentro otra tarjeta
 * con su borde y su aire era una ventana en otra ventana. Acá la tabla toca los
 * tres bordes y, en la compu, el pie de totales queda pegado abajo aunque haya
 * dos filas. Lo que cambia adentro (`Solapas`, `Tira`, `Tabla`) lo hace la
 * variante `in-[.al-borde]:` de cada uno, así ninguna página arma lo suyo.
 */
export default function PantallaPlanilla({
  cabecera,
  avisos,
  tira,
  pie,
  children,
}: {
  /** las solapas */
  cabecera: ReactNode;
  /** franjas de aviso, entre las solapas y los números */
  avisos?: ReactNode;
  tira?: ReactNode;
  /** la tabla, con su buscador si tiene */
  children: ReactNode;
  /** una línea chica debajo de todo */
  pie?: ReactNode;
}) {
  return (
    <div className="al-borde flex flex-col escritorio:h-[calc(100dvh-1rem)]">
      {cabecera}
      {avisos && <div className="space-y-2 border-b border-linea px-4 py-2 empty:hidden sm:px-6">{avisos}</div>}
      {tira}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {pie && <div className="border-t border-linea px-4 py-1.5 text-xs text-tinta-suave sm:px-6">{pie}</div>}
    </div>
  );
}
