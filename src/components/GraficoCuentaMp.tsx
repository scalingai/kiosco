"use client";

import { useState } from "react";
import { formatearCentavos } from "@/lib/plata";

/*
 * Lo que entró y lo que salió de la cuenta, día por día. Mismas reglas que los
 * gráficos del Inicio: sin librería y el detalle en una línea fija arriba, no
 * en un globito que en el celular queda debajo del dedo. Verde = entró, rojo =
 * salió (los dos ya significan eso en el resto de la app).
 */

const corto = (centavos: number) => {
  const p = centavos / 100;
  if (p >= 1_000_000) return `$${(p / 1_000_000).toFixed(1).replace(".", ",")} M`;
  return p >= 1000 ? `$${Math.round(p / 1000)} mil` : `$${Math.round(p)}`;
};

function topeRedondo(maximo: number): number {
  if (maximo <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(maximo));
  return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= maximo) ?? maximo;
}

export default function GraficoCuentaMp({ dias }: { dias: { dia: string; entro: number; salio: number }[] }) {
  const [activo, setActivo] = useState<string | null>(null);
  const tope = topeRedondo(Math.max(...dias.map((d) => Math.max(d.entro, d.salio))));
  const alto = 150;
  const util = alto - 14;
  const nombre = (f: string) => `${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;
  const d = dias.find((x) => x.dia === activo);

  return (
    <div>
      <p className="cifra h-5 truncate text-xs text-tinta" aria-live="polite">
        {d ? (
          `${nombre(d.dia)} · entró ${formatearCentavos(d.entro)} · salió ${formatearCentavos(d.salio)}`
        ) : (
          <span className="font-sans text-tinta-suave">Tocá un día para ver cuánto entró y cuánto salió.</span>
        )}
      </p>
      <div className="relative mt-1" style={{ height: alto }} onMouseLeave={() => setActivo(null)}>
        {[0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-linea" style={{ bottom: f * util }}>
            <span className="cifra absolute -top-3.5 left-0 text-[0.6rem] text-tinta-suave">{corto(tope * f)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-linea-fuerte">
          {dias.map((x) => (
            <button
              key={x.dia}
              type="button"
              aria-label={`${nombre(x.dia)}: entró ${formatearCentavos(x.entro)}, salió ${formatearCentavos(x.salio)}`}
              onMouseEnter={() => setActivo(x.dia)}
              onFocus={() => setActivo(x.dia)}
              onClick={() => setActivo(x.dia)}
              className={"flex h-full min-w-0 flex-1 items-end justify-center gap-[1px] " + (activo === x.dia ? "bg-papel-hondo" : "")}
            >
              <span className="w-full max-w-3 rounded-t-[3px] bg-pago" style={{ height: (x.entro / tope) * util }} />
              <span className="w-full max-w-3 rounded-t-[3px] bg-deuda" style={{ height: (x.salio / tope) * util }} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-[2px]">
        {dias.map((x, i) => (
          <span key={x.dia} className={"cifra min-w-0 flex-1 text-center text-[0.6rem] text-tinta-suave" + (i % 2 ? " max-sm:invisible" : "")}>
            {Number(x.dia.slice(8))}
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex gap-x-4 text-[0.7rem] text-tinta-suave">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-pago" />Entró</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px] bg-deuda" />Salió</span>
      </div>
    </div>
  );
}
