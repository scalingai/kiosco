"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/**
 * Hoja que sube desde abajo. Se usa para todo lo que antes eran secciones de la
 * página: en el mostrador la pantalla es chica y lo que importa es la lista.
 */

/**
 * La hoja se va bajando (Agus, 01/01: «que nada aparezca de golpe»). React la saca
 * en el acto y los que la usan vacían lo de adentro al cerrarla, así que lo que
 * baja es una copia quieta, que se borra sola al terminar.
 */
function despedir(capa: HTMLElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const copia = capa.cloneNode(true) as HTMLElement;
  const scrolls = capa.querySelectorAll<HTMLElement>(".hoja-cuerpo");
  copia.querySelectorAll("[role]").forEach((n) => n.removeAttribute("role"));
  copia.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  copia.inert = true;
  copia.style.pointerEvents = "none";
  copia.dataset.saliendo = "";
  document.body.append(copia);
  copia.querySelectorAll<HTMLElement>(".hoja-cuerpo").forEach((n, i) => (n.scrollTop = scrolls[i].scrollTop));
  window.setTimeout(() => copia.remove(), 260);
}

const nadaQueEscuchar = () => () => {};

export default function Hoja({
  abierta,
  titulo,
  onCerrar,
  ancha,
  completa,
  children,
}: {
  abierta: boolean;
  titulo: string;
  onCerrar: () => void;
  /** para lo que adentro es una tabla y necesita columnas legibles */
  ancha?: boolean;
  /**
   * En la compu ocupa la pantalla entera (Vender, pedido de Agus 11/12): es
   * una pantalla de trabajo, no un formulario al paso. En el celular sigue
   * siendo la hoja que sube desde abajo.
   */
  completa?: boolean;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const capaRef = useRef<HTMLDivElement>(null);

  /*
   * `onCerrar` va por ref y NO en las dependencias del efecto. Casi todos los
   * que usan la hoja le pasan una función nueva en cada render, y con ella en
   * las dependencias el efecto corría de nuevo con cada tecla del formulario
   * de adentro: le devolvía el foco al panel y el campo lo perdía. El efecto
   * tiene que correr al abrir y al cerrar, nada más.
   */
  const cerrarRef = useRef(onCerrar);
  useEffect(() => {
    cerrarRef.current = onCerrar;
  });

  useEffect(() => {
    if (!abierta) return;

    function alTeclear(evento: KeyboardEvent) {
      if (evento.key === "Escape") cerrarRef.current();
    }
    document.addEventListener("keydown", alTeclear);

    // Sin esto, el fondo sigue scrolleando detrás de la hoja. Y al sacarle la
    // barra al body la página salta: se compensa con el mismo ancho de padding.
    const overflowPrevio = document.body.style.overflow;
    const paddingPrevio = document.body.style.paddingRight;
    const anchoBarra = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (anchoBarra > 0) document.body.style.paddingRight = `${anchoBarra}px`;

    // Si adentro hay un campo que ya tomó el cursor (`autoFocus`: el buscador de
    // Vender), se lo deja ahí: robárselo obligaba a hacer click antes de escribir.
    // Con el dedo no: en el celular abriría el teclado encima de la hoja.
    const panel = panelRef.current;
    const campoListo = panel !== document.activeElement && panel?.contains(document.activeElement);
    if (!campoListo || !window.matchMedia("(pointer: fine)").matches) panel?.focus();

    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = overflowPrevio;
      document.body.style.paddingRight = paddingPrevio;
    };
  }, [abierta]);

  /*
   * El portal va al `document.body`, que en el servidor no existe. Una página
   * que se abre con la hoja ya abierta (`/reponer?nueva=compra`) se dibujaba
   * primero en el servidor y reventaba con 500. Esto da `false` en el
   * servidor y durante la hidratación, y `true` ya en el navegador.
   */
  const enNavegador = useSyncExternalStore(
    nadaQueEscuchar,
    () => true,
    () => false,
  );

  useLayoutEffect(() => {
    const capa = capaRef.current;
    if (!abierta || !capa) return;
    const desde = performance.now();
    return () => {
      // Menos que esto no es un cierre: es React montando dos veces en desarrollo.
      if (performance.now() - desde > 80) despedir(capa);
    };
  }, [abierta, enNavegador]);

  if (!abierta || !enNavegador) return null;

  /*
   * Al body, por portal. Dibujada donde se la llama, la hoja quedaba adentro
   * del contexto de apilamiento de la página y el micrófono flotante del
   * layout le pasaba por encima: tapaba justo el botón principal, que en el
   * celular está abajo a la derecha.
   */
  return createPortal(
    <div
      ref={capaRef}
      className={
        "hoja-capa fixed inset-0 z-50 flex items-end justify-center sm:items-center" +
        (completa ? " escritorio:items-stretch" : "")
      }
    >
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onCerrar}
        className="hoja-velo absolute inset-0 bg-[#2b1420]/45"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={
          "hoja-panel relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[1.9rem] border border-white/60 shadow-2xl outline-none sm:rounded-[1.9rem] " +
          (completa
            ? "hoja-completa max-w-5xl escritorio:h-dvh escritorio:max-h-none escritorio:max-w-none escritorio:rounded-none escritorio:border-0"
            : ancha
              ? "max-w-5xl"
              : "max-w-2xl")
        }
      >
        <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-tinta/20 sm:hidden" />
        <div className={"flex shrink-0 items-center justify-between px-5 pb-2 pt-4 sm:pt-3" + (completa ? " escritorio:px-8" : "")}>
          <h2 className="font-display text-xl leading-none">{titulo}</h2>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="-mr-1.5 flex h-10 w-10 items-center justify-center rounded-full border border-white/80 bg-white/60 text-tinta shadow-sm transition-transform active:scale-90"
          >
            <svg viewBox="0 0 24 24" className="h-[1.1rem] w-[1.1rem]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div
          // Lo que va pegado arriba (el buscador de Vender) pone su fondo recién al bajar.
          onScroll={(e) => e.currentTarget.toggleAttribute("data-bajado", e.currentTarget.scrollTop > 6)}
          className={"hoja-cuerpo overflow-y-auto px-5 pb-4 pt-2" + (completa ? " flex-1 escritorio:px-8" : "")}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
