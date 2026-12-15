"use client";

import { useState } from "react";
import { ordenDeJornada } from "@/lib/analisis-cuentas";
import { formatearCentavos } from "@/lib/plata";

/*
 * Los gráficos de la solapa Análisis. Sin librería: son barras y celdas, y una
 * dependencia de gráficos pesa más que todo el resto de la pantalla.
 *
 * Un solo tono (la tinta) y más oscuro es más: lo que se compara es cuánto, no
 * de quién. El verde y el rojo de la app ya significan "entró plata" y "se
 * debe", y pintar un pico de rojo se leería como un problema.
 *
 * Cada barra y cada celda dicen su número al pasar el mouse o tocarla, en una
 * línea fija arriba del gráfico y no en un globito: en el celular un globito
 * queda debajo del dedo.
 */

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

function Detalle({ texto, ayuda }: { texto: string | null; ayuda: string }) {
  return (
    <p className="cifra h-5 truncate text-xs text-tinta" aria-live="polite">
      {texto ?? <span className="font-sans text-tinta-suave">{ayuda}</span>}
    </p>
  );
}

/* ── Día de la semana × hora ─────────────────────────────────────────────── */

export function MapaDeHoras({
  celdas,
}: {
  celdas: { dia: number; hora: number; ventas: number; cobradoCentavos: number }[];
}) {
  const [activa, setActiva] = useState<{ dia: number; hora: number } | null>(null);
  const indice = new Map(celdas.map((c) => [`${c.dia}-${c.hora}`, c]));
  const maximo = Math.max(1, ...celdas.map((c) => c.ventas));
  // En orden de jornada (6 … 23, 0 … 5: la madrugada al final) y sólo las
  // horas en que el kiosco vendió alguna vez: veinticuatro columnas con
  // horas vacías achican lo que importa.
  const conVentas = new Set(celdas.map((c) => c.hora));
  const columnas = ordenDeJornada().filter((h) => conVentas.has(h));

  const pico = celdas.reduce<(typeof celdas)[number] | null>(
    (mejor, c) => (!mejor || c.ventas > mejor.ventas ? c : mejor),
    null,
  );
  const elegida = activa ? indice.get(`${activa.dia}-${activa.hora}`) : null;

  /** Cinco escalones de la tinta sobre el papel: más oscuro es más ventas. */
  const fondo = (ventas: number) => {
    if (ventas === 0) return "var(--color-papel-hondo)";
    const paso = Math.ceil((ventas / maximo) * 5); // 1…5
    return `color-mix(in srgb, var(--color-tinta) ${[0, 14, 30, 48, 68, 88][paso]}%, var(--color-tarjeta))`;
  };

  return (
    <div>
      <Detalle
        ayuda={
          pico
            ? `El pico es el ${DIA_LARGO[pico.dia]} a las ${pico.hora} h. Tocá una celda para ver la hora.`
            : "Todavía no hay ventas del mostrador en este período."
        }
        texto={
          activa
            ? `${DIA_LARGO[activa.dia]} de ${activa.hora} a ${activa.hora + 1} h · ${elegida?.ventas ?? 0} ventas · ${formatearCentavos(elegida?.cobradoCentavos ?? 0)}`
            : null
        }
      />
      <div className="-mx-1 mt-1 overflow-x-auto px-1">
        <div
          className="grid min-w-[22rem] gap-[2px]"
          style={{ gridTemplateColumns: `2.25rem repeat(${columnas.length}, minmax(0, 1fr))` }}
          onMouseLeave={() => setActiva(null)}
        >
          <span />
          {columnas.map((h) => (
            <span key={h} className="cifra text-center text-[0.6rem] text-tinta-suave">
              {columnas.indexOf(h) % 2 === 0 ? h : ""}
            </span>
          ))}
          {DIAS.map((nombre, dia) => (
            <div key={nombre} className="contents">
              <span className="flex items-center text-[0.7rem] text-tinta-suave">{nombre}</span>
              {columnas.map((hora) => {
                const c = indice.get(`${dia}-${hora}`);
                const esta = activa?.dia === dia && activa?.hora === hora;
                return (
                  <button
                    key={hora}
                    type="button"
                    aria-label={`${DIA_LARGO[dia]} ${hora} h: ${c?.ventas ?? 0} ventas`}
                    onMouseEnter={() => setActiva({ dia, hora })}
                    onFocus={() => setActiva({ dia, hora })}
                    onClick={() => setActiva({ dia, hora })}
                    className={
                      "h-6 rounded-[3px] " +
                      (esta ? "ring-2 ring-acento ring-offset-1 ring-offset-tarjeta" : "")
                    }
                    style={{ background: fondo(c?.ventas ?? 0) }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {/* La leyenda: sin ella "más oscuro" no tiene escala. */}
      <div className="mt-2 flex items-center gap-1.5 text-[0.65rem] text-tinta-suave">
        <span>menos</span>
        {[0, 1, 2, 3, 4, 5].map((p) => (
          <span
            key={p}
            className="h-3 w-4 rounded-[2px]"
            style={{ background: fondo(p === 0 ? 0 : (p / 5) * maximo) }}
          />
        ))}
        <span>más ventas</span>
        <span className="ml-auto">máx. {maximo} en una hora</span>
      </div>
    </div>
  );
}
