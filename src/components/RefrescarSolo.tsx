"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Vuelve a pedir la página al servidor cada tanto, sin recargar ni perder lo
 * que está abierto (`router.refresh()` conserva el estado de los componentes).
 *
 * Con la pestaña escondida no pide nada: nadie la está mirando, y al volver
 * refresca enseguida.
 */
export default function RefrescarSolo({ cadaMs }: { cadaMs: number }) {
  const router = useRouter();

  useEffect(() => {
    const refrescar = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const reloj = setInterval(refrescar, cadaMs);
    document.addEventListener("visibilitychange", refrescar);
    return () => {
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", refrescar);
    };
  }, [router, cadaMs]);

  return null;
}
