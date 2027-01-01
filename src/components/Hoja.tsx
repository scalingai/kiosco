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
function despedir(capa: HTMLElement, lugar?: DOMRect) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const copia = capa.cloneNode(true) as HTMLElement;
  const scrolls = capa.querySelectorAll<HTMLElement>(".hoja-cuerpo");
  copia.querySelectorAll("[role]").forEach((n) => n.removeAttribute("role"));
  copia.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  copia.inert = true;
  copia.style.pointerEvents = "none";
  copia.dataset.saliendo = "";
  // Un panel que se va solo (la caja 2) queda quieto donde estaba mientras baja.
  if (lugar) {
    copia.style.cssText += `position:fixed;margin:0;z-index:55;left:${lugar.left}px;top:${lugar.top}px;width:${lugar.width}px;height:${lugar.height}px;`;
  }
  document.body.append(copia);
  copia.querySelectorAll<HTMLElement>(".hoja-cuerpo").forEach((n, i) => (n.scrollTop = scrolls[i].scrollTop));
  window.setTimeout(() => copia.remove(), 260);
}

const nadaQueEscuchar = () => () => {};

/** Un panel de la hoja. Casi siempre hay uno; en Vender puede haber dos, uno por caja. */
export type PanelDeHoja = {
  clave: string | number;
  titulo: string;
  onCerrar: () => void;
  contenido: React.ReactNode;
  /**
   * En el celular no muestra el título: la × queda flotando arriba a la derecha
   * y el contenido arranca a su altura (el buscador de Vender, Agus 01/01).
   */
  sinTitulo?: boolean;
  /** botones al lado de la × */
  acciones?: React.ReactNode;
  /** con dos paneles: el que recibe el lector y el teclado */
  activo?: boolean;
  alTocar?: () => void;
};

function Panel({
  panel,
  ancha,
  completa,
  partida,
  panelRef,
}: {
  panel: PanelDeHoja;
  ancha?: boolean;
  completa?: boolean;
  /** hay otro al lado */
  partida: boolean;
  panelRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const propio = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const nodo = propio.current;
    if (!nodo) return;
    if (panelRef) panelRef.current = nodo;
    const desde = performance.now();
    return () => {
      // Si se va la hoja entera, la despedida la hace ella.
      if (nodo.closest("[data-cerrando]") || performance.now() - desde <= 80) return;
      despedir(nodo, nodo.getBoundingClientRect());
    };
  }, [panelRef]);

  return (
    <div
      ref={propio}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={panel.titulo}
      data-inactivo={partida && !panel.activo ? "" : undefined}
      onPointerDownCapture={panel.alTocar}
      onFocusCapture={panel.alTocar}
      className={
        "hoja-panel relative max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[1.9rem] border border-white/60 shadow-2xl outline-none sm:rounded-[1.9rem] " +
        // En una pantalla chica entra una sola: la otra espera, no se pierde.
        (partida && !panel.activo ? "hidden escritorio:flex " : "flex ") +
        (completa
          ? "hoja-completa max-w-5xl escritorio:h-full escritorio:max-h-none escritorio:min-w-0 escritorio:max-w-none escritorio:flex-1"
          : ancha
            ? "max-w-5xl"
            : "max-w-2xl")
      }
    >
      <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-tinta/20 sm:hidden" />
      <div className={"shrink-0 items-center justify-between gap-3 " + (panel.sinTitulo ? "absolute right-5 top-4 z-30 flex escritorio:static escritorio:px-5 escritorio:pb-2 escritorio:pt-3" : "flex px-5 pb-2 pt-4 sm:pt-3") + (completa && !partida ? " escritorio:px-8" : "")}>
        <h2 className={"font-display text-xl leading-none" + (panel.sinTitulo ? " hidden escritorio:block" : "")}>{panel.titulo}</h2>
        <div className="flex items-center gap-2">
          {panel.acciones}
          <button
            type="button"
            onClick={panel.onCerrar}
            aria-label="Cerrar"
            className={
              "flex items-center justify-center rounded-full border border-white/80 text-tinta shadow-sm transition-transform active:scale-90 " +
              (panel.sinTitulo ? "h-12 w-12 bg-white/90 escritorio:-mr-1.5 escritorio:h-10 escritorio:w-10 escritorio:bg-white/60" : "-mr-1.5 h-10 w-10 bg-white/60")
            }
          >
            <svg viewBox="0 0 24 24" className="h-[1.1rem] w-[1.1rem]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </div>
      <div
        // Lo que va pegado arriba (el buscador de Vender) pone su fondo recién al bajar.
        onScroll={(e) => e.currentTarget.toggleAttribute("data-bajado", e.currentTarget.scrollTop > 6)}
        className={"hoja-cuerpo overflow-y-auto px-5 pb-4 " + (panel.sinTitulo ? "escritorio:pt-2" : "pt-2") + (completa ? " flex-1" + (partida ? "" : " escritorio:px-8") : "")}
      >
        {panel.contenido}
      </div>
    </div>
  );
}

/** El velo y los paneles. Es un componente aparte para despedirse con todo todavía en pantalla. */
function Capa({
  paneles,
  onVelo,
  ancha,
  completa,
  panelRef,
}: {
  paneles: PanelDeHoja[];
  onVelo: () => void;
  ancha?: boolean;
  completa?: boolean;
  panelRef: React.RefObject<HTMLDivElement | null>;
}) {
  const capaRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const capa = capaRef.current;
    if (!capa) return;
    const desde = performance.now();
    return () => {
      // Menos que esto no es un cierre: es React montando dos veces en desarrollo.
      if (performance.now() - desde <= 80) return;
      despedir(capa);
      capa.dataset.cerrando = "";
    };
  }, []);

  return (
    <div
      ref={capaRef}
      className={
        "hoja-capa fixed inset-0 z-50 flex items-end justify-center sm:items-center" +
        (completa ? " escritorio:items-stretch escritorio:gap-3 escritorio:p-3" : "")
      }
    >
      <button
        type="button"
        aria-label="Cerrar"
        tabIndex={-1}
        onClick={onVelo}
        className="hoja-velo absolute inset-0 bg-[#2b1420]/45"
      />
      {paneles.map((panel, i) => (
        <Panel
          key={panel.clave}
          panel={panel}
          ancha={ancha}
          completa={completa}
          partida={paneles.length > 1}
          panelRef={i === 0 ? panelRef : undefined}
        />
      ))}
    </div>
  );
}

export default function Hoja({
  abierta,
  titulo,
  onCerrar,
  ancha,
  completa,
  paneles,
  onVelo,
  children,
}: {
  abierta: boolean;
  titulo: string;
  onCerrar: () => void;
  /** para lo que adentro es una tabla y necesita columnas legibles */
  ancha?: boolean;
  /**
   * En la compu ocupa casi toda la pantalla (Vender, pedido de Agus 11/12): es
   * una pantalla de trabajo, no un formulario al paso. En el celular sigue
   * siendo la hoja que sube desde abajo.
   */
  completa?: boolean;
  /** en vez de `children`, cuando puede haber dos lado a lado (las cajas de Vender) */
  paneles?: PanelDeHoja[];
  /** tocar afuera; si no se dice, cierra */
  onVelo?: () => void;
  children?: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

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

  if (!abierta || !enNavegador) return null;

  /*
   * Al body, por portal. Dibujada donde se la llama, la hoja quedaba adentro
   * del contexto de apilamiento de la página y el micrófono flotante del
   * layout le pasaba por encima: tapaba justo el botón principal, que en el
   * celular está abajo a la derecha.
   */
  return createPortal(
    <Capa
      paneles={paneles ?? [{ clave: "unica", titulo, onCerrar, contenido: children }]}
      onVelo={onVelo ?? onCerrar}
      ancha={ancha}
      completa={completa}
      panelRef={panelRef}
    />,
    document.body,
  );
}
