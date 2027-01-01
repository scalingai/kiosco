"use client";

import { useEffect, useRef } from "react";
import { formatearCentavos } from "@/lib/plata";

/**
 * Un número que llega contando, y que cuando cambia va del anterior al nuevo en
 * vez de saltar. Lo que se dibuja de entrada es el valor de verdad: si la
 * animación no corre, queda la cifra buena y nunca un cero.
 */
export default function CifraQueCuenta({ valor, plata = false }: { valor: number; plata?: boolean }) {
  const nodo = useRef<HTMLSpanElement>(null);
  const anterior = useRef(0);
  const escribir = (v: number) => (plata ? formatearCentavos(Math.round(v / 100) * 100) : String(Math.round(v)));

  useEffect(() => {
    const el = nodo.current;
    const desde = anterior.current;
    if (!el || desde === valor || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const texto = (v: number) => (plata ? formatearCentavos(Math.round(v / 100) * 100) : String(Math.round(v)));
    const inicio = performance.now();
    let cuadro = requestAnimationFrame(function paso(ahora) {
      const t = Math.min(1, Math.max(0, (ahora - inicio) / 1700));
      // Por dónde va: si se corta a la mitad, sigue desde ahí.
      anterior.current = desde + (valor - desde) * (1 - (1 - t) ** 3);
      el.textContent = texto(anterior.current);
      if (t < 1) cuadro = requestAnimationFrame(paso);
    });
    return () => {
      cancelAnimationFrame(cuadro);
      el.textContent = texto(valor);
    };
  }, [valor, plata]);

  return <span ref={nodo}>{escribir(valor)}</span>;
}
