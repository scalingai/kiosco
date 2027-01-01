"use client";

import { useTransition } from "react";
import { entrarComoEmpleado } from "@/app/(panel)/entrar/acciones";

/**
 * Pasar de un usuario al otro: a empleado con un toque, a administrador con el
 * PIN. Carga la página entera a propósito: si no, los costos y la charla de P
 * que ya estaban en memoria seguirían ahí para el empleado.
 */
export default function CambiarUsuario({ esEmpleado, redondo = false }: { esEmpleado: boolean; redondo?: boolean }) {
  const [pendiente, empezar] = useTransition();

  function cambiar() {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- carga entera a propósito
    if (esEmpleado) return window.location.assign("/entrar");
    empezar(async () => {
      const r = await entrarComoEmpleado();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- carga entera a propósito
      if (r.ok) window.location.assign("/ventas");
    });
  }

  const dibujo = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={redondo ? "h-6 w-6" : "h-5 w-5"}
      aria-hidden
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );

  if (redondo) {
    return (
      <button type="button" disabled={pendiente} onClick={cambiar} className="flex min-h-control-g items-center gap-2 rounded-full px-4 text-sm font-medium active:bg-tinta/10 disabled:opacity-45">
        {dibujo}
        {esEmpleado ? "Soy admin" : "Empleado"}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={cambiar}
      title={esEmpleado ? "Entrar como administrador (pide el PIN)" : "Pasar a empleado"}
      className="group flex w-full flex-col items-center gap-1 rounded-2xl py-1 disabled:opacity-45"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.07] text-emerald-50/80 backdrop-blur transition-colors group-hover:bg-white/15 group-hover:text-white">
        {dibujo}
      </span>
      <span className="text-center text-[0.7rem] leading-tight text-emerald-50/70 group-hover:text-white">
        {esEmpleado ? "Soy admin" : "Pasar a empleado"}
      </span>
    </button>
  );
}
