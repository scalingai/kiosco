import type { Metadata } from "next";
import Chat from "@/components/asistente/Chat";
import Solapas from "@/components/Solapas";
import { asistenteConfigurado } from "@/lib/asistente";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Asistente · El Osito" };

const SOLAPAS = [
  { href: "/", etiqueta: "Resumen" },
  { href: "/asistente", etiqueta: "Asistente" },
];

/**
 * El chat con el asistente del kiosco (vive en Agents: src/lib/asistente.ts).
 * Es una solapa de Inicio y no una sección del menú: el menú tiene cinco.
 */
export default function PaginaAsistente() {
  return (
    <div className="space-y-3">
      <Solapas solapas={SOLAPAS} activa="/asistente" />
      <Chat configurado={asistenteConfigurado()} />
    </div>
  );
}
