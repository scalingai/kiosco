"use client";

import { useState } from "react";
import { horarioDe, type LoteDeHoy } from "@/lib/lotes-cuentas";
import { formatearCentavos } from "@/lib/plata";
import { deJornada, type PulsoDelDia } from "@/lib/pulso-dia";

const alPeso = (c: number) => formatearCentavos(Math.round(c / 100) * 100);

/*
 * Lo que va adentro de la tira de Ventas cuando se mira un día: barras por hora
 * (con la semana pasada más clara, atrás) y la plata de cada lote de gente. Sin
 * librería y en un solo tono, como los gráficos del Inicio.
 */

export function BarrasPorHora({ pulso, nombreAntes, ahora }: { pulso: PulsoDelDia; nombreAntes: string; /** la hora en curso, en la jornada; null si el día ya cerró */ ahora: number | null }) {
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
      <p className="cifra-suelta h-4 truncate text-xs text-tinta/75" aria-live="polite">
        {i != null
          ? `${deJornada(i)} a ${(deJornada(i) + 1) % 24} h · ${alPeso(pulso.hoy[i].centavos)} · antes ${alPeso(pulso.antes[i].centavos)}`
          : `más claro: ${nombreAntes}`}
      </p>
      <div
        className="mt-1 flex h-20 items-end gap-[3px]"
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
              {antes > 0 && <div className="crece-y absolute inset-x-0 bottom-0 rounded-t-[3px] bg-tinta/15" style={{ height: `${antes}%` }} />}
              <div
                className={"crece-y relative mx-auto w-3/5 rounded-t-[3px] " + (activa === h ? "bg-pago" : h === ahora ? "bg-acento" : "bg-tinta")}
                style={{ height: `${Math.max(alto, pulso.hoy[h].centavos > 0 ? 4 : 0)}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between text-[0.7rem] text-tinta/75">
        <span>{deJornada(desde)} h</span>
        <span>{(deJornada(hasta) + 1) % 24} h</span>
      </div>
    </div>
  );
}

/** Los lotes de gente del día: nombre, barra y plata. El de ahora, en rojo. */
export function PorLote({ lotes }: { lotes: LoteDeHoy[] }) {
  const tope = Math.max(1, ...lotes.map((l) => l.cobradoCentavos));
  return (
    <ul className="grid grid-cols-1 gap-y-1.5">
      {lotes.map((l) => (
        <li key={l.lote.id} title={l.lote.motivo}>
          <div className="flex items-baseline justify-between gap-2" title={horarioDe(l.lote)}>
            <span className={"truncate text-xs " + (l.estado === "ahora" ? "font-semibold text-tinta" : "text-tinta/80")}>
              {l.lote.nombre} <span className="hidden text-[0.65rem] font-normal text-tinta/70 2xl:inline">{horarioDe(l.lote)}</span>
            </span>
            <span className="cifra shrink-0 text-sm font-semibold">
              {l.cobradoCentavos > 0 ? alPeso(l.cobradoCentavos) : "—"}
              <span className="ml-1.5 hidden w-7 text-right text-[0.65rem] font-normal text-tinta/70 2xl:inline-block">{l.ventas > 0 ? l.ventas : ""}</span>
            </span>
          </div>
          <span aria-hidden className="mt-0.5 block h-1.5 rounded-full bg-tinta/10">
            <span className={"crece-x block h-full rounded-full " + (l.estado === "ahora" ? "bg-acento" : "bg-tinta/65")} style={{ width: `${(l.cobradoCentavos / tope) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
