"use client";

import { useEffect, useRef, type RefObject } from "react";
import { lugarSiguiente, type Direccion } from "@/lib/flechas";

const FLECHAS: Record<string, Direccion> = {
  ArrowUp: "arriba",
  ArrowDown: "abajo",
  ArrowLeft: "izquierda",
  ArrowRight: "derecha",
};

/**
 * Manejar el mostrador con el teclado, sin mouse (Agus, 24/12).
 *
 * El cursor NO se va nunca del buscador: lo que se mueve es una marca
 * (`data-marcado`). Así, en cualquier momento, se escribe otro producto o se
 * pasa el lector y anda como siempre. Por lo mismo, tipear cualquier cosa
 * borra la marca: el Enter con el que termina un escaneo tiene que cargar ESE
 * código, no apretar lo que estaba marcado.
 *
 * La marca se pone directo en el elemento y no en estado de React: mover una
 * flecha no tiene por qué volver a dibujar el catálogo entero.
 *
 * Se puede marcar todo botón adentro de un `[data-zona]`, y cada renglón del
 * carrito (`[data-fila]`) entero, no sus botones de adentro.
 */
export function useFlechas(
  raiz: RefObject<HTMLElement | null>,
  campo: RefObject<HTMLInputElement | null>,
  limpiarBusqueda: () => void,
  /** con dos cajas abiertas, las teclas son de una sola */
  activa = true,
) {
  const limpiar = useRef(limpiarBusqueda);
  useEffect(() => {
    limpiar.current = limpiarBusqueda;
  });

  useEffect(() => {
    if (!activa) return;
    let marcado: HTMLElement | null = null;

    function marcar(el: HTMLElement | null) {
      marcado?.removeAttribute("data-marcado");
      marcado = el;
      if (!el) return;
      el.setAttribute("data-marcado", "");
      el.scrollIntoView({ block: "nearest" });
      campo.current?.focus({ preventScroll: true });
    }

    function marcables(): HTMLElement[] {
      const todos =
        raiz.current?.querySelectorAll<HTMLElement>(
          "[data-zona] button:not(:disabled):not([data-sin-flecha]), [data-zona] [data-fila]",
        ) ?? [];
      return [...todos].filter(
        (el) =>
          el.getClientRects().length > 0 &&
          (el.hasAttribute("data-fila") || !el.closest("[data-fila]")),
      );
    }

    const zonaDe = (el: HTMLElement) =>
      el.closest<HTMLElement>("[data-zona]")?.dataset.zona ?? "";

    function siguiente(lista: HTMLElement[], desde: HTMLElement, dir: Direccion) {
      const lugares = lista.map((el) => {
        const r = el.getBoundingClientRect();
        return { izq: r.left, der: r.right, arr: r.top, aba: r.bottom, zona: zonaDe(el) };
      });
      return lista[lugarSiguiente(lugares, lista.indexOf(desde), dir)] ?? null;
    }

    /** Aprieta el −, el + o la × del renglón marcado. */
    function tocarEnFila(fila: HTMLElement, cual: string) {
      const lista = marcables();
      const vecino = siguiente(lista, fila, "arriba") ?? siguiente(lista, fila, "abajo");
      fila.querySelector<HTMLElement>(`[${cual}]`)?.click();
      // Si el renglón se fue, la marca pasa al de al lado (si es un renglón).
      requestAnimationFrame(() => {
        if (marcado !== fila || fila.isConnected) return;
        marcar(vecino?.isConnected && vecino.hasAttribute("data-fila") ? vecino : null);
      });
    }

    function alTeclear(e: KeyboardEvent) {
      const base = raiz.current;
      const buscador = campo.current;
      if (!base || !buscador || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      // Si hay otra hoja abierta encima, las teclas son de ella.
      const hojas = document.querySelectorAll("[role='dialog'][aria-modal='true']");
      const ultima = hojas[hojas.length - 1];
      if (ultima && !(ultima.closest(".hoja-capa") ?? ultima).contains(base)) return;

      if (marcado && (!marcado.isConnected || marcado.matches(":disabled"))) marcar(null);

      function mia() {
        e.preventDefault();
        e.stopPropagation();
      }

      const destino = e.target as HTMLElement | null;
      if (destino !== buscador && destino?.closest("input, textarea, select, [contenteditable='true']")) {
        // El precio, el descuento o «paga con»: Enter o Esc vuelven al buscador.
        if (destino.closest("[data-suelta]") && (e.key === "Enter" || e.key === "Escape")) {
          mia();
          marcar(null);
          buscador.focus();
          // Seleccionado: lo que se escriba ahora es otro producto.
          buscador.select();
        }
        return;
      }

      const dir = FLECHAS[e.key];
      if (dir) {
        const lista = marcables();
        if (!marcado) {
          const de = (zona: string) => lista.filter((el) => zonaDe(el) === zona);
          if (dir === "abajo") {
            const primero = de("buscar")[0] ?? de("cobro")[0];
            if (!primero) return;
            mia();
            marcar(primero);
          } else if (dir === "derecha" && buscador.value === "") {
            // Sin nada escrito, a la derecha está el carrito: el último
            // renglón es el que se acaba de pasar.
            const cobro = de("cobro");
            const ultimo = cobro.filter((el) => el.hasAttribute("data-fila")).at(-1) ?? cobro[0];
            if (!ultimo) return;
            mia();
            marcar(ultimo);
          }
          return;
        }
        mia();
        const proximo = siguiente(lista, marcado, dir);
        if (proximo) marcar(proximo);
        // Arriba de todo se vuelve a escribir.
        else if (dir === "arriba" && zonaDe(marcado) === "buscar") marcar(null);
        return;
      }

      if (e.key === "F9") {
        const cobrar = base.querySelector<HTMLElement>("[data-cobrar]:not(:disabled)");
        mia();
        // Sólo lo marca: cobrar pide además el Enter, para que una tecla
        // apretada sin querer no cierre una venta.
        if (cobrar) marcar(cobrar);
        return;
      }

      if (e.key === "Escape") {
        if (!marcado && buscador.value === "") return; // cierra la hoja, como siempre
        mia();
        if (marcado) marcar(null);
        else limpiar.current();
        return;
      }

      if (!marcado) return;

      if (e.key === "Enter") {
        mia();
        // Dejar el Enter apretado no puede cobrar ni sumar de a diez.
        if (e.repeat || marcado.hasAttribute("data-fila")) return;
        const boton = marcado;
        const eraCobrar = boton.closest("[data-cobrar-zona]") !== null;
        if (eraCobrar) marcar(null);
        boton.click();
        // Lo escrito queda seleccionado: Enter de nuevo suma otro, y escribir
        // o escanear empieza de cero.
        requestAnimationFrame(() => {
          if (document.activeElement === campo.current) campo.current?.select();
        });
        return;
      }

      if (marcado.hasAttribute("data-fila")) {
        const cual =
          e.key === "+" ? "data-mas" : e.key === "-" ? "data-menos" : e.key === "Delete" ? "data-sacar" : null;
        if (cual) {
          mia();
          tocarEnFila(marcado, cual);
          return;
        }
      }

      // Cualquier otra tecla que escriba (también el lector) apaga la marca.
      if (e.key.length === 1 || e.key === "Backspace") marcar(null);
    }

    const alTocar = () => marcar(null);
    // En captura: antes que la hoja (Esc) y que el propio buscador (Enter).
    document.addEventListener("keydown", alTeclear, true);
    document.addEventListener("pointerdown", alTocar, true);
    return () => {
      document.removeEventListener("keydown", alTeclear, true);
      document.removeEventListener("pointerdown", alTocar, true);
      marcado?.removeAttribute("data-marcado");
    };
  }, [raiz, campo, activa]);
}
