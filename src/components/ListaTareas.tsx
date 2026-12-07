"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { anularTarea, crearTarea, marcarTareaHecha, reabrirTarea } from "@/app/acciones";
import Boton from "@/components/ui/Boton";
import Campo from "@/components/ui/Campo";
import Segmentado from "@/components/ui/Segmentado";
import Aviso from "@/components/ui/Aviso";

export type TareaEnPantalla = {
  id: string;
  titulo: string;
  detalle: string | null;
  para: "p" | "d";
  avisarEn: string | null;
  repetirCadaMin: number | null;
  avisosEnviados: number;
  hechaEn: string | null;
};

const ZONA = "America/Argentina/Buenos_Aires";

function cuando(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date().toLocaleDateString("es-AR", { timeZone: ZONA });
  const dia = d.toLocaleDateString("es-AR", { timeZone: ZONA });
  const hora = d.toLocaleTimeString("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit" });
  if (dia === hoy) return `hoy ${hora}`;
  return `${d.toLocaleDateString("es-AR", { timeZone: ZONA, weekday: "short", day: "numeric", month: "numeric" })} ${hora}`;
}

/** Mañana a las 10, en hora de Argentina, como lo quiere un datetime-local. */
function mananaALas10(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const fecha = d.toLocaleDateString("en-CA", { timeZone: ZONA });
  return `${fecha}T10:00`;
}

const INSISTIR = [
  { valor: "no", texto: "Una vez" },
  { valor: "30", texto: "Cada 30 min" },
  { valor: "120", texto: "Cada 2 h" },
] as const;
type Insistir = (typeof INSISTIR)[number]["valor"];

/**
 * Las tareas de los dos socios: una para cargar arriba y la lista abajo. La
 * misma lista la ve y la escribe el asistente desde el chat.
 */
export default function ListaTareas({
  pendientes,
  hechas,
}: {
  pendientes: TareaEnPantalla[];
  hechas: TareaEnPantalla[];
}) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [titulo, setTitulo] = useState("");
  const [para, setPara] = useState<"p" | "d">("d");
  const [avisar, setAvisar] = useState(mananaALas10);
  const [insistir, setInsistir] = useState<Insistir>("no");
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"todas" | "p" | "d">("todas");

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    empezar(async () => {
      const r = await crearTarea({
        titulo,
        para,
        creadaPor: "p",
        avisarEn: avisar || null,
        repetirCadaMin: insistir === "no" ? null : Number(insistir),
      });
      if (!r.ok) return setError(r.error);
      setTitulo("");
      router.refresh();
    });
  }

  function hacer(accion: (id: string) => Promise<{ ok: boolean; error?: string }>, id: string) {
    empezar(async () => {
      const r = await accion(id);
      if (!r.ok) setError(r.error ?? "No se pudo");
      router.refresh();
    });
  }

  const visibles = pendientes.filter((t) => filtro === "todas" || t.para === filtro);

  return (
    <div className="space-y-3">
      <section className="space-y-2 rounded-xl border border-linea bg-tarjeta p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Pendientes</h2>
          <Segmentado
            etiqueta="Ver de"
            tamano="chico"
            valor={filtro}
            alCambiar={setFiltro}
            opciones={[
              { valor: "todas", texto: "Todas" },
              { valor: "p", texto: "P" },
              { valor: "d", texto: "D" },
            ]}
          />
        </div>
        {visibles.length === 0 ? (
          <p className="py-2 text-sm text-tinta-suave">No hay nada pendiente.</p>
        ) : (
          <ul className="divide-y divide-linea">
            {visibles.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium">{t.titulo}</p>
                  <p className="text-xs text-tinta-suave">
                    {t.para.toUpperCase()}
                    {t.avisarEn ? ` · aviso ${cuando(t.avisarEn)}` : " · sin aviso"}
                    {t.repetirCadaMin ? ` · insiste cada ${t.repetirCadaMin} min` : ""}
                    {t.avisosEnviados > 0 ? ` · ${t.avisosEnviados} enviado${t.avisosEnviados > 1 ? "s" : ""}` : ""}
                  </p>
                  {t.detalle && <p className="text-sm text-tinta-suave">{t.detalle}</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Boton tamano="chico" variante="exito" disabled={pendiente} onClick={() => hacer(marcarTareaHecha, t.id)}>
                    Hecha
                  </Boton>
                  <Boton tamano="chico" variante="texto" disabled={pendiente} onClick={() => hacer(anularTarea, t.id)}>
                    Anular
                  </Boton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={guardar} className="space-y-3 rounded-xl border border-linea bg-tarjeta p-4">
        <h2 className="font-medium">Nueva tarea</h2>
        <Campo
          rotulo="Qué hay que hacer"
          placeholder="Contar las bebidas"
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          required
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <span className="text-sm text-tinta-suave">Para</span>
            <Segmentado
              etiqueta="Para quién"
              tamano="medio"
              valor={para}
              alCambiar={setPara}
              opciones={[
                { valor: "p", texto: "Agustín P" },
                { valor: "d", texto: "Agustín D" },
              ]}
            />
          </div>
          <Campo
            rotulo="Avisar"
            type="datetime-local"
            value={avisar}
            onChange={(e) => setAvisar(e.target.value)}
            ayuda="Vacío: sin aviso, sólo queda en la lista"
          />
        </div>
        <div className="space-y-1">
          <span className="text-sm text-tinta-suave">Si no la marca hecha</span>
          <Segmentado etiqueta="Insistir" tamano="medio" valor={insistir} alCambiar={setInsistir} opciones={[...INSISTIR]} />
        </div>
        {error && <Aviso tono="error">{error}</Aviso>}
        <Boton type="submit" cargando={pendiente} ancho>
          Guardar tarea
        </Boton>
      </form>

      {hechas.length > 0 && (
        <section className="space-y-2 rounded-xl border border-linea bg-tarjeta p-4">
          <h2 className="font-medium text-tinta-suave">Hechas (últimos 7 días)</h2>
          <ul className="divide-y divide-linea">
            {hechas.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <p className="min-w-0 text-sm text-tinta-suave">
                  ✓ {t.titulo} · {t.para.toUpperCase()}
                  {t.hechaEn ? ` · ${cuando(t.hechaEn)}` : ""}
                </p>
                <Boton tamano="chico" variante="texto" disabled={pendiente} onClick={() => hacer(reabrirTarea, t.id)}>
                  Reabrir
                </Boton>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
