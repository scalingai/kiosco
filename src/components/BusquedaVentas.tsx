"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * El buscador de Ventas es una lupita al lado de las solapas (Agus, 29/12:
 * «que sea solo una lupita… para aprovechar mejor el alto de la tabla»). La
 * lupa vive en la cabecera y la tabla más abajo, así que el texto se comparte
 * por contexto: sigue buscando en lo que ya está dibujado, como antes.
 */
const Contexto = createContext<{ busqueda: string; setBusqueda: (t: string) => void }>({
  busqueda: "",
  setBusqueda: () => {},
});

export function ProveedorBusqueda({ children }: { children: ReactNode }) {
  const [busqueda, setBusqueda] = useState("");
  return <Contexto.Provider value={{ busqueda, setBusqueda }}>{children}</Contexto.Provider>;
}

export function useBusquedaVentas() {
  return useContext(Contexto);
}

export function LupaVentas() {
  const { busqueda, setBusqueda } = useBusquedaVentas();
  const [abierta, setAbierta] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const visible = abierta || busqueda !== "";

  useEffect(() => {
    if (abierta) campo.current?.focus();
  }, [abierta]);

  if (!visible) {
    return (
      <button
        type="button"
        onClick={() => setAbierta(true)}
        aria-label="Buscar en las ventas"
        title="Buscar producto, cliente o nota"
        className="flex size-8 items-center justify-center rounded-control text-tinta-suave hover:bg-papel-hondo hover:text-tinta"
      >
        <Lupa />
      </button>
    );
  }

  return (
    <label className="flex h-8 items-center gap-1.5 rounded-control border border-linea bg-tarjeta px-2 text-tinta-suave focus-within:border-linea-fuerte">
      <Lupa />
      <input
        ref={campo}
        type="search"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setBusqueda("");
            setAbierta(false);
          }
        }}
        onBlur={() => {
          if (!busqueda) setAbierta(false);
        }}
        placeholder="Producto, cliente o nota…"
        aria-label="Buscar en las ventas"
        className="w-44 bg-transparent text-sm text-tinta outline-none sm:w-56"
      />
    </label>
  );
}

function Lupa() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
