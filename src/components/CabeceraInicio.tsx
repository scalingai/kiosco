import Solapas from "@/components/Solapas";

/**
 * Las solapas de Inicio: el día, las tareas y la cámara. Tareas vive acá y no en el menú
 * (el menú tiene cinco secciones y no se le agregan más): es lo primero que
 * uno mira al abrir la app, igual que las ventas de hoy.
 */
export default function CabeceraInicio({
  activa,
  pendientes,
}: {
  activa: "/" | "/tareas" | "/camara";
  pendientes?: number;
}) {
  return (
    <Solapas
      activa={activa}
      solapas={[
        { href: "/", etiqueta: "Hoy" },
        { href: "/tareas", etiqueta: "Tareas", cuenta: pendientes },
        { href: "/camara", etiqueta: "Cámara" },
      ]}
    />
  );
}
