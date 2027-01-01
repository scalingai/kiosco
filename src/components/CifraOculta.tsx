"use client";

import { useEffect, useState, type ReactNode } from "react";

const CLAVE = "kiosco:cifras-ocultas";
const EVENTO = "kiosco:cifras-ocultas";

/**
 * Una cifra que se tapa con un ojito: la computadora del mostrador la ve
 * cualquiera que esté del otro lado, y lo cobrado del día no es para el
 * cliente. La elección se recuerda en este navegador y vale para todas las
 * cifras ocultables a la vez: tapar una y dejar la de al lado a la vista no
 * protege nada.
 */
export default function CifraOculta({ children }: { children: ReactNode }) {
  const [oculta, setOculta] = useState(false);

  useEffect(() => {
    const leer = () => setOculta(localStorage.getItem(CLAVE) === "1");
    leer();
    window.addEventListener(EVENTO, leer);
    window.addEventListener("storage", leer);
    return () => {
      window.removeEventListener(EVENTO, leer);
      window.removeEventListener("storage", leer);
    };
  }, []);

  function alternar() {
    localStorage.setItem(CLAVE, oculta ? "0" : "1");
    window.dispatchEvent(new Event(EVENTO));
  }

  return (
    <span className="inline-flex items-center gap-2">
      <span>{oculta ? "****" : children}</span>
      <button
        type="button"
        onClick={alternar}
        aria-label={oculta ? "Mostrar la cifra" : "Ocultar la cifra"}
        aria-pressed={oculta}
        className={
          "ojito inline-flex items-center gap-1.5 rounded-full p-1.5 font-sans text-sm font-medium tracking-normal text-tinta-suave hover:bg-papel-hondo " +
          (oculta ? "border border-current px-3" : "")
        }
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {oculta && <path d="M3 3l18 18" />}
        </svg>
        {oculta && "Mostrar"}
      </button>
    </span>
  );
}
