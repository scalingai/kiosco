"use client";

import { useEffect, useRef } from "react";

const FORMA = /^(\D*?)([\d.]+)((?:,\d+)?\D*)$/;

/**
 * La misma cifra ya escrita («$ 1.250,50», «82», «35%») que llega contando, y
 * que al cambiar va de la anterior a la nueva. Cuenta la parte entera y deja lo
 * demás como vino. Lo que se dibuja de entrada es el valor de verdad: si la
 * animación no corre, queda la cifra buena y nunca un cero.
 */
export default function CifraViva({ texto }: { texto: string }) {
  const nodo = useRef<HTMLSpanElement>(null);
  const va = useRef(0);

  useEffect(() => {
    const el = nodo.current;
    const partes = FORMA.exec(texto);
    if (!el || !partes || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [, antes, entero, despues] = partes;
    const hasta = Number(entero.replaceAll(".", ""));
    const desde = va.current;
    if (desde === hasta) return;
    const inicio = performance.now();
    let cuadro = requestAnimationFrame(function paso(ahora) {
      const t = Math.min(1, Math.max(0, (ahora - inicio) / 1400));
      // Por dónde va: si se corta a la mitad, sigue desde ahí.
      va.current = desde + (hasta - desde) * (1 - (1 - t) ** 3);
      el.textContent = t < 1 ? antes + Math.round(va.current).toLocaleString("es-AR") + despues : texto;
      if (t < 1) cuadro = requestAnimationFrame(paso);
    });
    return () => {
      cancelAnimationFrame(cuadro);
      el.textContent = texto;
    };
  }, [texto]);

  return <span ref={nodo}>{texto}</span>;
}
