"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { lugarEnElMenu } from "@/components/Menu";

const SUAVE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * Los bloques de la pantalla que se animan por separado. Se baja hasta la caja
 * de vidrio y no más arriba: la opacidad en un padre le apaga el desenfoque y
 * el vidrio aparece de golpe al final.
 */
function bloques(nodo: Element, conSolapas: boolean, lista: HTMLElement[] = []): HTMLElement[] {
  for (const h of Array.from(nodo.children)) {
    if (!(h instanceof HTMLElement)) continue;
    if (h.matches(".solapas-arriba") && !conSolapas) continue;
    const hoja = h.matches(".vidrio, .aparece, section") || !h.querySelector(".vidrio, .aparece, section, .solapas-arriba");
    if (!hoja) {
      bloques(h, conSolapas, lista);
      continue;
    }
    const r = h.getBoundingClientRect();
    if (r.height && r.bottom > 0 && r.top < window.innerHeight) lista.push(h);
  }
  return lista;
}

/**
 * El paso de una pantalla a otra (Agus, 01/01). Al tocar un link interno la que
 * está se corre y se apaga en el momento —mientras el servidor contesta— y la
 * nueva entra del lado que le toca: de Inicio a Ventas viene de la derecha, a la
 * vuelta, de la izquierda. Entre solapas de una misma sección la barra de
 * solapas queda quieta.
 *
 * Sólo con toques: el «atrás» del iPhone ya trae su propia animación. Y no se usa
 * `<ViewTransition>` porque anima una foto de la página, sin el desenfoque.
 */
export default function PasoDePagina() {
  const ruta = usePathname();
  const paso = useRef<{ lado: number; otraSeccion: boolean; salida: Animation[]; reloj: number } | null>(null);

  useEffect(() => {
    function soltar() {
      if (!paso.current) return;
      window.clearTimeout(paso.current.reloj);
      paso.current.salida.forEach((a) => a.cancel());
      paso.current = null;
    }
    function alTocar(e: MouseEvent) {
      if (e.defaultPrevented && !(e.target as Element).closest?.("a")) return;
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download") || link.origin !== location.origin) return;
      if (link.pathname === location.pathname || link.pathname.startsWith("/api/")) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const main = document.querySelector("main");
      if (!main) return;
      soltar();

      const de = lugarEnElMenu(location.pathname);
      const a = lugarEnElMenu(link.pathname);
      let lado = Math.sign(a - de);
      if (!lado) {
        const solapas = Array.from(document.querySelectorAll<HTMLAnchorElement>(".solapas-arriba a")).map((s) => s.pathname);
        lado = Math.sign(solapas.indexOf(link.pathname) - solapas.indexOf(location.pathname)) || 1;
      }
      const salida = bloques(main, a !== de).map((b) =>
        b.animate({ opacity: 0.2, translate: `${-26 * lado}px 0` }, { duration: 240, easing: "ease-in", fill: "forwards" }),
      );
      // Si no llega a cambiar de pantalla, la que estaba vuelve sola.
      paso.current = { lado, otraSeccion: a !== de, salida, reloj: window.setTimeout(soltar, 8000) };
    }
    document.addEventListener("click", alTocar, true);
    return () => document.removeEventListener("click", alTocar, true);
  }, []);

  useLayoutEffect(() => {
    const p = paso.current;
    const main = document.querySelector("main");
    if (!p || !main) return;
    paso.current = null;
    window.clearTimeout(p.reloj);
    p.salida.forEach((a) => a.cancel());
    bloques(main, p.otraSeccion).forEach((b, i) => {
      const delay = Math.min(i, 7) * 35;
      // `Aparece` ya trae su propio fundido: acá sólo se le suma de qué lado viene.
      const desde: Keyframe = { translate: `${44 * p.lado}px 0` };
      if (!b.matches(".aparece")) desde.opacity = 0;
      b.animate([desde, {}], { duration: 520, delay, easing: SUAVE, fill: "backwards" });
    });
  }, [ruta]);

  return null;
}
