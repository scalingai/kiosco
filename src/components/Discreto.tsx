"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Con el ojito cerrado (`CifraOculta`), borronea todas las cifras de adentro y
 * no sólo la grande: el Inicio está lleno de números del negocio y la compu
 * del mostrador la ve cualquiera que esté del otro lado. La que lleva el ojito
 * no se borronea: ya va con asteriscos, y borronear el botón era no poder volver.
 */
const CLAVE = "kiosco:cifras-ocultas";

export default function Discreto({ children }: { children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const leer = () => {
      if (caja.current) caja.current.dataset.tapado = localStorage.getItem(CLAVE) === "1" ? "si" : "no";
    };
    leer();
    window.addEventListener(CLAVE, leer);
    window.addEventListener("storage", leer);
    return () => {
      window.removeEventListener(CLAVE, leer);
      window.removeEventListener("storage", leer);
    };
  }, []);
  return (
    <div ref={caja} className="group/discreto space-y-3 data-[tapado=si]:[&_.cifra:not(:has(.ojito))]:blur-[7px] data-[tapado=si]:[&_.cifra-suelta]:blur-[6px] data-[tapado=si]:[&_.cifra]:select-none">
      {children}
    </div>
  );
}
