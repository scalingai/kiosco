import type { ReactNode } from "react";
import Solapas from "@/components/Solapas";

/**
 * Las solapas de Inicio: el análisis, las tareas y la cámara. Tareas vive acá y no en el menú
 * (el menú tiene cinco secciones y no se le agregan más): es lo primero que
 * uno mira al abrir la app, igual que las ventas de hoy.
 */
export default function CabeceraInicio({
  activa,
  pendientes,
  children,
}: {
  activa: "/" | "/tareas" | "/camara";
  pendientes?: number;
  /** a la derecha de las solapas */
  children?: ReactNode;
}) {
  return (
    <Solapas
      titulo="Inicio"
      activa={activa}
      solapas={[
        { href: "/", etiqueta: "Análisis" },
        { href: "/tareas", etiqueta: "Tareas", cuenta: pendientes },
        { href: "/camara", etiqueta: "Cámara" },
      ]}
    >
      {children}
    </Solapas>
  );
}
