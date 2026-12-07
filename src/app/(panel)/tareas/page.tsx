import type { Metadata } from "next";
import CabeceraInicio from "@/components/CabeceraInicio";
import ActivarAvisos from "@/components/ActivarAvisos";
import ListaTareas, { type TareaEnPantalla } from "@/components/ListaTareas";
import { listarAparatos, llavePublica } from "@/lib/avisos";
import { listarTareas } from "@/lib/tareas";
import type { Tarea } from "@/db/schema";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Tareas · El Osito" };

function aPantalla(t: Tarea): TareaEnPantalla {
  return {
    id: t.id,
    titulo: t.titulo,
    detalle: t.detalle,
    para: t.para as "p" | "d",
    avisarEn: t.avisarEn?.toISOString() ?? null,
    repetirCadaMin: t.repetirCadaMin,
    avisosEnviados: t.avisosEnviados,
    hechaEn: t.hechaEn?.toISOString() ?? null,
  };
}

export default async function PaginaTareas() {
  const [{ pendientes, hechas }, aparatos, llave] = await Promise.all([
    listarTareas(),
    listarAparatos(),
    llavePublica().catch(() => null),
  ]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="font-display text-2xl leading-none">Inicio</h1>
      </div>
      <CabeceraInicio activa="/tareas" pendientes={pendientes.length} />

      <ActivarAvisos
        llave={llave}
        aparatos={{
          p: aparatos.filter((a) => a.quien === "p").length,
          d: aparatos.filter((a) => a.quien === "d").length,
        }}
      />

      <ListaTareas pendientes={pendientes.map(aPantalla)} hechas={hechas.map(aPantalla)} />
    </div>
  );
}
