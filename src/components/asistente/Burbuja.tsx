"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import Chat, { NOMBRE_DE } from "@/components/asistente/Chat";
import type { Quien } from "@/lib/asistente";
import { useDockPosition } from "@/components/asistente/useDockPosition";

/** 48 px, como el de AppGenda: es un símbolo, no tiene que competir con el contenido. */
const LADO = 48;

/** La chispa de Aura (AppGenda, aura-dock.tsx): la misma burbuja, el mismo dibujo. */
function Chispa({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width={size} height={size} aria-hidden="true" className="block">
      <path d="M12 1.2c0 5.5 4.4 9.9 9.9 9.9-5.5 0-9.9 4.4-9.9 9.9 0-5.5-4.4-9.9-9.9-9.9 5.5 0 9.9-4.4 9.9-9.9Z" />
      <path
        d="M19.4 14.6c0 2.2 1.8 4 4 4-2.2 0-4 1.8-4 4 0-2.2-1.8-4-4-4 2.2 0 4-1.8 4-4Z"
        opacity=".92"
        transform="scale(0.78) translate(5.5, 3.2)"
      />
    </svg>
  );
}

/**
 * El asistente del kiosco, como el globito de Aura en AppGenda (Agus, 01/12: «reusá la misma
 * burbuja flotante»): un globito de vidrio que se puede arrastrar (imán a las paredes, la
 * posición se recuerda) y que abre el chat encima de la pantalla en la que estás.
 *
 * El chat es un PANEL y no una página, y eso es lo que arregla lo que estaba mal:
 *   · no hay título repetido ni solapa: no es una sección más;
 *   · un solo scroll, el de la charla, adentro del panel;
 *   · en el celular es pantalla completa (con los márgenes del notch); en la compu, una
 *     ventana flotante contra la pared donde quedó el globito, que se puede agrandar.
 *
 * El panel queda SIEMPRE montado aunque esté cerrado: el stream sigue vivo, así que al
 * abrirlo la charla ya está al día y no se pierde lo que el asistente hizo mientras tanto.
 */
/**
 * Dos globitos, uno por socio (Agus, 03/12: «mi socio y yo tenemos que usar siempre el mismo»; los dos
 * se llaman Agustín): «P» abre el asistente de Agustin P y «D» el de Agustin D. Mismo PIN; cada uno
 * con su charla, su lugar en la pantalla y su borrador. El de P es el de siempre (misma posición
 * guardada); el de D arranca un poco más arriba para no taparlo.
 */
const DOCK: Record<Quien, { guardarEn?: string; yInicial?: number }> = {
  p: {},
  d: { guardarEn: "osito-asistente-pos-d-v1", yInicial: 0.76 },
};

export default function BurbujaAsistente({ configurado, quien = "p" }: { configurado: boolean; quien?: Quien }) {
  const ruta = usePathname();
  const [montado, setMontado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [grande, setGrande] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const { anchor, style, handlers, consumeDragClick } = useDockPosition(LADO, abierto, 0, DOCK[quien]);

  // La posición sale de localStorage: recién en el cliente.
  useEffect(() => {
    const t = setTimeout(() => setMontado(true), 0);
    return () => clearTimeout(t);
  }, []);

  // Con el chat abierto en el celular, la página de atrás no scrollea.
  useEffect(() => {
    if (!abierto) return;
    const previo = document.body.style.overflow;
    if (window.matchMedia("(max-width: 767px)").matches) document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previo;
    };
  }, [abierto]);

  if (!montado || ruta.startsWith("/entrar")) return null;

  return (
    <>
      {!abierto && (
        <button
          type="button"
          {...handlers}
          onClick={() => {
            if (consumeDragClick()) return; // fue un arrastre, no un toque
            // Abrir y dejar el cursor en la caja para escribir sin otro toque (Agustín D, 24/12).
            // Tiene que pasar DENTRO del toque: el iPhone sólo saca el teclado si el foco
            // llega en el mismo gesto, por eso el flushSync (el panel deja de ser invisible
            // antes de enfocar) y no un efecto después del render.
            flushSync(() => setAbierto(true));
            panelRef.current?.querySelector("textarea")?.focus({ preventScroll: true });
          }}
          aria-label={`Abrir el asistente de ${NOMBRE_DE[quien]}`}
          title={`Asistente de ${NOMBRE_DE[quien]} (podés moverlo)`}
          style={style}
          className="z-40 flex select-none items-center justify-center vidrio burbuja text-marca transition-[filter] hover:brightness-105 active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
        >
          <span className="relative z-10 flex items-center justify-center">
            <Chispa size={16} />
            <span className="ml-0.5 text-lg font-semibold leading-none">{quien.toUpperCase()}</span>
          </span>
        </button>
      )}

      <div
        ref={panelRef}
        role="dialog"
        aria-label={`Asistente de ${NOMBRE_DE[quien]}`}
        aria-hidden={!abierto}
        className={
          "fixed z-50 flex flex-col overflow-hidden bg-papel " +
          // Celular: pantalla completa, con los márgenes del notch y de la barra de gestos.
          "inset-0 pt-[env(safe-area-inset-top,0px)] " +
          // Compu: la ventana flotante contra la pared donde quedó el globito.
          "escritorio:inset-auto escritorio:bottom-6 escritorio:rounded-2xl escritorio:border escritorio:border-linea escritorio:pt-0 escritorio:shadow-2xl escritorio:shadow-black/15 " +
          "escritorio:transition-[width,height] escritorio:duration-300 " +
          (grande
            ? "escritorio:top-6 escritorio:h-auto escritorio:w-[min(960px,calc(100vw-9rem))] "
            : "escritorio:h-[min(720px,calc(100dvh-3rem))] escritorio:w-[420px] ") +
          (anchor.side === "left" ? "escritorio:left-[7.5rem] " : "escritorio:right-6 ") +
          (abierto ? "" : "pointer-events-none invisible opacity-0")
        }
      >
        <Chat
          quien={quien}
          configurado={configurado}
          onCerrar={() => {
            // Primero se suelta el campo: si el panel se esconde con el teclado
            // abierto, el iPhone no devuelve el alto de la pantalla.
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            setAbierto(false);
          }}
          grande={grande}
          onGrande={() => setGrande((g) => !g)}
          abierto={abierto}
        />
      </div>
    </>
  );
}
