"use client";

import { useState } from "react";
import { formatearCentavos } from "@/lib/plata";
import { deJornada, type PulsoDelDia } from "@/lib/pulso-dia";

/*
 * Lo que va adentro de la tira de Ventas cuando se mira un día: barras por hora
 * (hoy) con una rayita por hora de la semana pasada, y la plata por turno. Sin
 * librería y en un solo tono, como los gráficos del Inicio.
 */

export function BarrasPorHora({ pulso, nombreAntes }: { pulso: PulsoDelDia; nombreAntes: string }) {
  const [activa, setActiva] = useState<number | null>(null);
  // Sólo las horas en que se vendió algo (hoy o la semana pasada), con una de aire.
  const usadas = pulso.hoy.map((h, i) => (h.centavos > 0 || pulso.antes[i].centavos > 0 ? i : -1)).filter((i) => i >= 0);
  if (usadas.length === 0) return <p className="text-xs text-tinta-suave">Todavía no hay ventas.</p>;
  const desde = Math.max(0, usadas[0]);
  const hasta = Math.min(23, usadas[usadas.length - 1]);
  const horas = Array.from({ length: hasta - desde + 1 }, (_, n) => desde + n);
  const tope = Math.max(...horas.map((i) => Math.max(pulso.hoy[i].centavos, pulso.antes[i].centavos)), 1);
  const i = activa;

  return (
    <div className="min-w-0">
      <p className="cifra h-4 truncate text-[0.7rem] text-tinta-suave" aria-live="polite">
        {i != null
          ? `${deJornada(i)} a ${(deJornada(i) + 1) % 24} h · ${formatearCentavos(pulso.hoy[i].centavos)} (${pulso.hoy[i].ventas}) · ${nombreAntes} ${formatearCentavos(pulso.antes[i].centavos)}`
          : `Barras: hoy · rayita: ${nombreAntes}`}
      </p>
      <div
        className="mt-1 flex h-12 items-end gap-[2px]"
        role="img"
        aria-label="Ventas por hora"
        onPointerLeave={() => setActiva(null)}
      >
        {horas.map((h) => {
          const alto = (pulso.hoy[h].centavos / tope) * 100;
          const antes = (pulso.antes[h].centavos / tope) * 100;
          return (
            <div
              key={h}
              className="relative flex h-full min-w-[6px] flex-1 items-end"
              onPointerEnter={() => setActiva(h)}
            >
              <div
                className={"crece-y w-full rounded-t-[3px] " + (activa === h ? "bg-pago" : "bg-tinta")}
                style={{ height: `${Math.max(alto, pulso.hoy[h].centavos > 0 ? 4 : 0)}%` }}
              />
              {antes > 0 && (
                <div className="absolute inset-x-0 h-[2px] rounded-full bg-deuda/70" style={{ bottom: `${antes}%` }} />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between text-[0.6rem] text-tinta-suave">
        <span>{deJornada(desde)} h</span>
        <span>{(deJornada(hasta) + 1) % 24} h</span>
      </div>
    </div>
  );
}

export function PorTurno({ pulso }: { pulso: PulsoDelDia }) {
  const turnos = pulso.turnos.filter((t) => t.ventas > 0 || t.nombre !== "Madrugada");
  const tope = Math.max(...turnos.map((t) => t.centavos), 1);
  return (
    <ul className="space-y-1">
      {turnos.map((t) => (
        <li key={t.nombre} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 text-[0.72rem]">
          <span className="text-tinta-suave">
            {t.nombre} <span className="text-[0.6rem]">{t.desde}–{t.hasta % 24}</span>
          </span>
          <span className="h-1.5 rounded-full bg-papel-hondo">
            <span className="crece-x block h-full rounded-full bg-tinta" style={{ width: `${(t.centavos / tope) * 100}%` }} />
          </span>
          <span className="cifra text-right">
            {t.centavos > 0 ? formatearCentavos(t.centavos) : "—"}
            <span className="ml-1 text-tinta-suave">{t.ventas > 0 ? `(${t.ventas})` : ""}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
