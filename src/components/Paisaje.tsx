"use client";

import { useEffect, useRef } from "react";

/**
 * El paisaje de atrás del Inicio, para que se note el vidrio (Agus, 01/01).
 *
 * Es una foto quieta: el fondo animado de antes se sacó porque consumía mucha
 * memoria en la compu del mostrador. Lo único que se mueve es la entrada. Al bajar se
 * funde con la misma foto ya borroneada: así las tarjetas de abajo parecen
 * vidrio esmerilado sin que el navegador tenga que desenfocar nada.
 *
 * Foto: «Sunset over the Upper Mokelumne watershed» (dominio público, Wikimedia Commons).
 */
export default function Paisaje() {
  const borrosa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mirar = () => {
      if (borrosa.current) borrosa.current.style.opacity = String(Math.min(1, window.scrollY / 260));
    };
    mirar();
    window.addEventListener("scroll", mirar, { passive: true });
    return () => window.removeEventListener("scroll", mirar);
  }, []);

  return (
    <div aria-hidden className="con-paisaje pointer-events-none fixed inset-0 -z-10 m-0! overflow-hidden bg-[#5d2f42]">
      <div className="paisaje-entra absolute inset-0">
        <div className="absolute inset-0 bg-[url(/paisaje/sierras-celu.webp)] bg-cover bg-center landscape:bg-[url(/paisaje/sierras-compu.webp)]" />
        <div
          ref={borrosa}
          className="absolute inset-0 scale-105 bg-[url(/paisaje/sierras-celu-borrosa.webp)] bg-cover bg-center opacity-0 landscape:bg-[url(/paisaje/sierras-compu-borrosa.webp)]"
        />
      </div>
      {/* Sombra arriba y a la izquierda: ahí va texto blanco (la cifra y el menú de la compu). */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(30,8,20,.5),rgba(30,8,20,.12)_55%,rgba(30,8,20,.3))]" />
      <div className="absolute inset-y-0 left-0 hidden w-40 bg-linear-to-r from-black/45 to-transparent escritorio:block" />
    </div>
  );
}
