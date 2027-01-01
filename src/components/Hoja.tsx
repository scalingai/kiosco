"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/**
 * Hoja que sube desde abajo. Se usa para todo lo que antes eran secciones de la
 * página: en el mostrador la pantalla es chica y lo que importa es la lista.
 */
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
    <div
      className={
        "fixed inset-0 z-50 flex items-end justify-center sm:items-center" +
        (completa ? " escritorio:items-stretch" : "")
      }
    >
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onCerrar}
        className="absolute inset-0 bg-tinta/35"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={
          "relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border border-linea bg-papel shadow-2xl outline-none sm:rounded-3xl " +
          (completa
            ? "max-w-5xl escritorio:h-dvh escritorio:max-h-none escritorio:max-w-none escritorio:rounded-none escritorio:border-0"
            : ancha
              ? "max-w-5xl"
              : "max-w-2xl")
        }
      >
        <div className="flex items-center justify-between border-b border-linea px-5 py-3.5">
          <h2 className="font-display text-xl leading-none">{titulo}</h2>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="-mr-2 rounded-full px-2.5 py-1 text-2xl leading-none text-tinta-suave"
          >
            ×
          </button>
        </div>
        <div className={"overflow-y-auto px-5 py-4" + (completa ? " escritorio:flex-1 escritorio:px-8" : "")}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
