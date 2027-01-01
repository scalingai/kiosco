import type { ReactNode } from "react";

/**
 * Arriba de Tareas y Cámara. Son las únicas pantallas con el nombre escrito: no
 * tienen solapas que digan dónde estás (se llega desde el menú).
 */
export default function CabeceraEspecial({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-linea py-2">
      <h1 className="text-lg">{titulo}</h1>
      {children}
    </header>
  );
}
