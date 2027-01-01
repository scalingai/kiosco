"use client";

import { useEffect, useRef } from "react";
import { aireDelTeclado, altoQueFalta, fijarAltoTrabado } from "@/lib/alto-pantalla";

const CAMPO = "textarea, [contenteditable='true'], select, input:not([type='checkbox'], [type='radio'], [type='file'], [type='range'])";

/** Mide la pantalla con una caja invisible y avisa cuando el iPhone la dejó corta (ver `alto-pantalla.ts`). */
export default function AltoPantalla() {
  const regla = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const caja = regla.current;
    // Sólo la app instalada en el celular: en una ventana común, achicarla es a propósito.
    if (!caja || !window.matchMedia("(display-mode: standalone) and (pointer: coarse)").matches) return;
    const raiz = document.documentElement;
    const mayores = new Map<number, number>();
    let espera: ReturnType<typeof setTimeout> | undefined;
    let antes = 0;

    const mirar = () => {
      const { width, height } = caja.getBoundingClientRect();
      const ancho = Math.round(width);
      const mayor = Math.max(height, mayores.get(ancho) ?? 0);
      mayores.set(ancho, mayor);
      const escribiendo = Boolean(document.activeElement?.matches(CAMPO));
      const aire = escribiendo ? aireDelTeclado(height, mayor) : null;
      if (aire === null) raiz.style.removeProperty("--aire-teclado");
      else raiz.style.setProperty("--aire-teclado", `${aire}px`);
      const falta = altoQueFalta(height, mayor, escribiendo);
      if (falta === antes) return;
      antes = falta;
      raiz.style.setProperty("--sobra", `${falta}px`);
      raiz.toggleAttribute("data-alto-trabado", falta > 0);
      fijarAltoTrabado(falta > 0 ? mayor : null);
      // Las burbujas P y D se acomodan con el aviso de siempre.
      window.dispatchEvent(new Event("resize"));
    };
    // Al salir de un campo se espera a que el teclado termine de bajar.
    const alSalir = () => {
      clearTimeout(espera);
      espera = setTimeout(mirar, 400);
    };
    const observador = new ResizeObserver(mirar);
    observador.observe(caja);
    document.addEventListener("focusin", mirar);
    document.addEventListener("focusout", alSalir);
    return () => {
      clearTimeout(espera);
      observador.disconnect();
      document.removeEventListener("focusin", mirar);
      document.removeEventListener("focusout", alSalir);
    };
  }, []);

  // Con `style` y no con clases: la regla que corrige a los demás no la tiene que tocar.
  return <div ref={regla} aria-hidden style={{ position: "fixed", inset: 0, visibility: "hidden", pointerEvents: "none" }} />;
}
