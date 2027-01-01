"use client";

import { useState } from "react";
import { ordenDeJornada } from "@/lib/analisis-cuentas";
import { formatearCentavos } from "@/lib/plata";
import { DIA_LARGO, diaDeSemana } from "@/lib/tablero-cuentas";

/*
 * Los gráficos del Inicio. Mismas reglas que `GraficosVentas`: sin librería, un
 * solo tono (la tinta) y el detalle en una línea fija arriba, no en un globito
 * que en el celular queda debajo del dedo. El verde aparece sólo donde ya
 * significa algo: la ganancia.
 */

const HORAS = ordenDeJornada();
const corto = (centavos: number) => {
  const p = centavos / 100;
  if (p >= 1_000_000) return `$${(p / 1_000_000).toFixed(1).replace(".", ",")} M`;
  return p >= 1000 ? `$${Math.round(p / 1000)} mil` : `$${Math.round(p)}`;
};

function Detalle({ texto, ayuda }: { texto: string | null; ayuda: string }) {
  return (
    <p className="cifra h-5 truncate text-xs text-tinta" aria-live="polite">
      {texto ?? <span className="font-sans text-tinta-suave">{ayuda}</span>}
    </p>
  );
}

/** Un tope redondo para el eje: 1, 2, 2,5 o 5 por una potencia de diez. */
function topeRedondo(maximo: number): number {
  if (maximo <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(maximo));
  return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= maximo) ?? maximo;
}

function Leyenda({ items }: { items: { nombre: string; color: string; linea?: boolean }[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.7rem] text-tinta-suave">
      {items.map((i) => (
        <span key={i.nombre} className="inline-flex items-center gap-1.5">
          <span className={i.linea ? "h-0.5 w-4 rounded-full" : "h-2.5 w-2.5 rounded-[2px]"} style={{ background: i.color }} />
          {i.nombre}
        </span>
      ))}
    </div>
  );
}

/* ── Hoy contra la semana pasada ─────────────────────────────────────────── */

export function CarreraDelDia({
  hoy,
  antes,
  horaActual,
  nombreAntes,
}: {
  /** acumulado hora por hora, en orden de jornada */
  hoy: number[];
  antes: number[];
  /** posición en la jornada (0 = 6 de la mañana): hasta dónde llega la línea de hoy */
  horaActual: number;
  nombreAntes: string;
}) {
  const [activa, setActiva] = useState<number | null>(null);
  // Desde una hora antes de la primera venta: las horas muertas no dicen nada.
  const primera = Math.max(0, Math.min(...[hoy, antes].map((s) => s.findIndex((v) => v > 0)).map((i) => (i < 0 ? 23 : i))) - 1);
  const tope = topeRedondo(Math.max(...hoy, ...antes));
  const W = 600;
  const H = 200;
  const base = H - 26;
  const techo = 24; // lugar para el rótulo de arriba de todo
  const x = (i: number) => 4 + ((i - primera) / Math.max(1, 23 - primera)) * (W - 8);
  const y = (v: number) => base - (v / tope) * (base - techo);
  const linea = (s: number[], hasta: number) =>
    s.slice(primera, hasta + 1).map((v, i) => `${i ? "L" : "M"}${x(i + primera).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const hastaHoy = Math.max(primera, Math.min(23, horaActual));
  const i = activa;

  return (
    <div>
      <Detalle
        ayuda="Lo que se fue juntando en el día. Pasá por el gráfico para ver cada hora."
        texto={
          i != null
            ? `Hasta las ${(HORAS[i] + 1) % 24} h · ${i <= hastaHoy ? `hoy ${formatearCentavos(hoy[i])} · ` : ""}${nombreAntes} ${formatearCentavos(antes[i])}`
            : null
        }
      />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-1 block w-full touch-pan-y"
        role="img"
        aria-label={`Hoy van ${formatearCentavos(hoy[hastaHoy])}; ${nombreAntes} cerró en ${formatearCentavos(antes[23])}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const p = Math.round(((e.clientX - r.left) / r.width) * (23 - primera)) + primera;
          setActiva(Math.max(primera, Math.min(23, p)));
        }}
        onPointerLeave={() => setActiva(null)}
      >
        <defs>
          <linearGradient id="relleno-hoy" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-tinta)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--color-tinta)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={0} x2={W} y1={y(tope * f)} y2={y(tope * f)} stroke="var(--color-linea)" />
            {f > 0 && (
              <text x={0} y={y(tope * f) - 3} className="cifra text-[10px] max-sm:text-[18px]" fill="var(--color-tinta-suave)">
                {corto(tope * f)}
              </text>
            )}
          </g>
        ))}
        {HORAS.map((h, n) =>
          n >= primera && (n - primera) % 3 === 0 ? (
            <text key={h} x={x(n)} y={H - 6} className="text-[10px] max-sm:text-[18px]" textAnchor={n === primera ? "start" : n === 23 ? "end" : "middle"} fill="var(--color-tinta-suave)">
              {h} h
            </text>
          ) : null,
        )}
        <path d={linea(antes, 23)} pathLength={1} strokeDasharray="1 2" className="dibuja" fill="none" stroke="var(--color-linea-fuerte)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <path d={`${linea(hoy, hastaHoy)}L${x(hastaHoy).toFixed(1)},${base}L${x(primera).toFixed(1)},${base}Z`} className="asoma" fill="url(#relleno-hoy)" />
        <path d={linea(hoy, hastaHoy)} pathLength={1} strokeDasharray="1 2" className="dibuja" fill="none" stroke="var(--color-tinta)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        <circle className="asoma" cx={x(hastaHoy)} cy={y(hoy[hastaHoy])} r={5} fill="var(--color-tinta)" stroke="var(--color-tarjeta)" strokeWidth={2} />
        {i != null && <line x1={x(i)} x2={x(i)} y1={8} y2={base} stroke="var(--color-tinta-suave)" />}
      </svg>
      <Leyenda
        items={[
          { nombre: "Hoy", color: "var(--color-tinta)", linea: true },
          { nombre: nombreAntes[0].toUpperCase() + nombreAntes.slice(1), color: "var(--color-linea-fuerte)", linea: true },
        ]}
      />
    </div>
  );
}

/* ── Día por día, con cuánto fue ganancia ────────────────────────────────── */

export function BarrasPorDia({
  dias,
  promedioCentavos,
  hoy,
}: {
  dias: { fecha: string; ventas: number; cobradoCentavos: number; gananciaCentavos: number }[];
  promedioCentavos: number;
  hoy: string;
}) {
  const [activo, setActivo] = useState<string | null>(null);
  const tope = topeRedondo(Math.max(...dias.map((d) => d.cobradoCentavos), promedioCentavos));
  const d = dias.find((x) => x.fecha === activo);
  const alto = 150;
  const nombre = (f: string) => `${DIA_LARGO[diaDeSemana(f)]} ${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;

  return (
    <div>
      <Detalle
        ayuda={`Promedio ${formatearCentavos(promedioCentavos)} por día abierto. Tocá una barra para ver el día.`}
        texto={
          d
            ? d.cobradoCentavos
              ? `${nombre(d.fecha)} · ${formatearCentavos(d.cobradoCentavos)} · ${d.ventas} ventas · ganancia ${formatearCentavos(d.gananciaCentavos)}`
              : `${nombre(d.fecha)} · sin ventas`
            : null
        }
      />
      <div className="relative mt-1" style={{ height: alto }} onMouseLeave={() => setActivo(null)}>
        {[0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-linea" style={{ bottom: f * (alto - 14) }}>
            <span className="cifra absolute -top-3.5 left-0 text-[0.6rem] text-tinta-suave">{corto(tope * f)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-linea-fuerte">
          {dias.map((x, n) => {
            const total = (x.cobradoCentavos / tope) * (alto - 14);
            const gana = Math.max(0, Math.min(total, (x.gananciaCentavos / tope) * (alto - 14)));
            return (
              <button
                key={x.fecha}
                type="button"
                aria-label={`${nombre(x.fecha)}: ${formatearCentavos(x.cobradoCentavos)}`}
                onMouseEnter={() => setActivo(x.fecha)}
                onFocus={() => setActivo(x.fecha)}
                onClick={() => setActivo(x.fecha)}
                className={"crece-y flex h-full min-w-0 flex-1 flex-col items-center justify-end " + (activo === x.fecha ? "bg-papel-hondo" : "")}
                style={{ transitionDelay: `${200 + n * 22}ms` }}
              >
                <span
                  className="w-full max-w-6 rounded-t-[4px]"
                  style={{ height: Math.max(0, total - gana - (gana > 0 ? 2 : 0)), background: `color-mix(in srgb, var(--color-tinta) ${x.fecha === hoy ? 22 : 38}%, var(--color-tarjeta))` }}
                />
                {gana > 0 && <span className="mt-[2px] w-full max-w-6 bg-pago" style={{ height: gana }} />}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-tinta-suave" style={{ bottom: (promedioCentavos / tope) * (alto - 14) }} />
      </div>
      <div className="flex gap-[2px]">
        {dias.map((x, i) => (
          <span key={x.fecha} className={"cifra min-w-0 flex-1 text-center text-[0.6rem] " + (diaDeSemana(x.fecha) >= 4 ? "font-semibold text-tinta" : "text-tinta-suave") + (i % 2 ? " max-sm:invisible" : "")}>
            {Number(x.fecha.slice(8))}
          </span>
        ))}
      </div>
      <Leyenda
        items={[
          { nombre: "Ganancia (lo que tiene costo cargado)", color: "var(--color-pago)" },
          { nombre: "Resto de lo cobrado", color: "color-mix(in srgb, var(--color-tinta) 38%, var(--color-tarjeta))" },
          { nombre: "Promedio", color: "var(--color-tinta-suave)", linea: true },
        ]}
      />
    </div>
  );
}
