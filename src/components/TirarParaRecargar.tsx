"use client";

import { useEffect, useRef, useState } from "react";

/** Cuánto hay que tirar (en px de dedo) para que suelte y recargue. */
const UMBRAL = 80;
/** El dedo se mueve más que la flechita: se siente como una goma. */
const RESISTENCIA = 0.5;

/**
 * Tirar la pantalla para abajo recarga, como en cualquier pestaña del
 * navegador (pedido de los socios, 2026-12-09).
 *
 * Instalada en la pantalla de inicio la app abre sin barra del navegador
 * (`display: standalone`), y ahí ni Android ni iPhone traen el gesto: no había
 * cómo traer un precio o un código recién cargado sin cerrar la app.
 *
 * Recarga la página entera y no `router.refresh()` a propósito: el mostrador
 * arma su lista de códigos al abrirse, y lo que se quiere al tirar es
 * justamente que vea lo que se cargó recién.
 *
 * Sólo arranca con el dedo sobre la hoja de trabajo (`main`) y con todo
 * arriba de todo. Las hojas flotantes (la venta, el chat) quedan afuera: ahí
 * tirar para abajo es scrollear, y recargar con un carrito armado lo perdería.
 */
export default function TirarParaRecargar() {
  const [tirado, setTirado] = useState(0);
  const [recargando, setRecargando] = useState(false);
  const inicio = useRef<number | null>(null);
  const tiradoRef = useRef(0);

  useEffect(() => {
    const enLaHoja = (objetivo: EventTarget | null) => {
      if (!(objetivo instanceof Element)) return false;
      if (!objetivo.closest("main")) return false;
      // Si algo de lo que está debajo del dedo ya scrolleó, el gesto es de él.
      for (let el: Element | null = objetivo; el; el = el.parentElement) {
        if (el.scrollTop > 0) return false;
      }
      return true;
    };

    const alTocar = (e: TouchEvent) => {
      if (e.touches.length !== 1 || window.scrollY > 0 || !enLaHoja(e.target)) {
        inicio.current = null;
        return;
      }
      inicio.current = e.touches[0].clientY;
    };

    const alMover = (e: TouchEvent) => {
      if (inicio.current == null) return;
      const delta = (e.touches[0].clientY - inicio.current) * RESISTENCIA;
      if (delta <= 0 || window.scrollY > 0) {
        tiradoRef.current = 0;
        setTirado(0);
        return;
      }
      // Que la página no rebote ni scrollee mientras se tira.
      if (e.cancelable) e.preventDefault();
      tiradoRef.current = Math.min(delta, UMBRAL * 1.5);
      setTirado(tiradoRef.current);
    };

    const alSoltar = () => {
      if (inicio.current == null) return;
      inicio.current = null;
      if (tiradoRef.current >= UMBRAL) {
        setRecargando(true);
        window.location.reload();
        return;
      }
      tiradoRef.current = 0;
      setTirado(0);
    };

    window.addEventListener("touchstart", alTocar, { passive: true });
    window.addEventListener("touchmove", alMover, { passive: false });
    window.addEventListener("touchend", alSoltar);
    window.addEventListener("touchcancel", alSoltar);
    return () => {
      window.removeEventListener("touchstart", alTocar);
      window.removeEventListener("touchmove", alMover);
      window.removeEventListener("touchend", alSoltar);
      window.removeEventListener("touchcancel", alSoltar);
    };
  }, []);

  if (tirado === 0 && !recargando) return null;

  const listo = recargando || tirado >= UMBRAL;
  const y = recargando ? UMBRAL : tirado;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center"
      style={{ transform: `translateY(${y - 44}px)` }}
    >
      <div
        className={`flex size-10 items-center justify-center rounded-full bg-papel text-lg shadow-lg ${
          recargando ? "animate-spin" : ""
        }`}
        style={{
          transform: recargando ? undefined : `rotate(${(tirado / UMBRAL) * 270}deg)`,
          opacity: Math.min(1, tirado / (UMBRAL * 0.6)) || 1,
        }}
      >
        <span className={listo ? "text-marca" : "text-tinta/60"}>↻</span>
      </div>
    </div>
  );
}
