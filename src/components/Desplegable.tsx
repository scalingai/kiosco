"use client";

import { useState, type ReactNode } from "react";

/** Lo que va abajo de un botón y se abre despacio. */
export default function Desplegable({
  abrir,
  cerrar,
  abierto: deEntrada = false,
  children,
}: {
  abrir: string;
  cerrar: string;
  abierto?: boolean;
  children: ReactNode;
}) {
  const [abierto, setAbierto] = useState(deEntrada);
  return (
    <div>
      <div className="flex justify-center py-1">
        <button
          type="button"
          onClick={() => setAbierto((a) => !a)}
          aria-expanded={abierto}
          className="vidrio flex min-h-control-g items-center gap-2 rounded-full! px-5 text-sm font-medium transition-transform active:scale-95"
        >
          {abierto ? cerrar : abrir}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={"h-4 w-4 transition-transform duration-500 " + (abierto ? "rotate-180" : "")}>
            <path d="m5 9 7 7 7-7" />
          </svg>
        </button>
      </div>
      <div inert={!abierto} className={"grid transition-[grid-template-rows] duration-700 ease-[cubic-bezier(.22,1,.36,1)] " + (abierto ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="min-h-0 space-y-3 overflow-hidden">{children}</div>
      </div>
    </div>
  );
}
