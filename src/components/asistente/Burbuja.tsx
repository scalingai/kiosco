"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import Chat, { NOMBRE_DE, type EstadoChat } from "@/components/asistente/Chat";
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
 *
 * Una sola burbuja (Agus, 01/01: «dejá una sola, sin letra, y poné un tab arriba»). Los dos socios
 * siguen teniendo cada uno su asistente, su charla y su borrador: se pasa de uno a otro con las
 * pestañas de la cabecera. Las dos charlas quedan montadas, así que la pestaña de al lado dice si
 * el otro está trabajando. El empleado tiene sólo la de D.
 */
const ELEGIDO = "osito-asistente-quien-v1";

export default function BurbujaAsistente({ configurado, quienes }: { configurado: boolean; quienes: Quien[] }) {
  const ruta = usePathname();
  const [montado, setMontado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [grande, setGrande] = useState(false);
  const [elegido, setElegido] = useState<Quien>(quienes[0]);
  const [estados, setEstados] = useState<Partial<Record<Quien, EstadoChat>>>({});
  const panelRef = useRef<HTMLDivElement>(null);
  const burbujaRef = useRef<HTMLButtonElement>(null);
  // La burbuja no se corre al abrir: se achica en su lugar y el chat sale de ahí.
  const { anchor, style, handlers, consumeDragClick } = useDockPosition(LADO);

  // La posición y la pestaña salen de localStorage: recién en el cliente.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const q = localStorage.getItem(ELEGIDO) as Quien | null;
        if (q && quienes.includes(q)) setElegido(q);
      } catch {
        // sin localStorage: arranca en la primera
      }
      setMontado(true);
    }, 0);
    return () => clearTimeout(t);
  }, [quienes]);

  // Con el chat abierto en el celular, la página de atrás no scrollea.
  useEffect(() => {
    if (!abierto) return;
    const previo = document.body.style.overflow;
    if (window.matchMedia("(max-width: 767px)").matches) document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previo;
    };
  }, [abierto]);

  const caja = (q: Quien) => panelRef.current?.querySelector<HTMLElement>(`[data-quien="${q}"] textarea`);

  function elegir(q: Quien) {
    // Si estabas escribiendo, el cursor pasa a la otra caja en el mismo toque (el teclado no baja).
    const escribiendo = document.activeElement instanceof HTMLTextAreaElement;
    flushSync(() => setElegido(q));
    if (escribiendo) caja(q)?.focus({ preventScroll: true });
    try {
      localStorage.setItem(ELEGIDO, q);
    } catch {
      // no se recuerda y listo
    }
  }

  /** El chat crece desde el centro de la burbuja, y al cerrar vuelve ahí. */
  function apuntarALaBurbuja() {
    const p = panelRef.current;
    const b = burbujaRef.current;
    if (!p || !b) return;
    const r = b.getBoundingClientRect();
    // offset*: dónde está el panel sin contar que cerrado está achicado.
    p.style.transformOrigin = `${r.left + r.width / 2 - p.offsetLeft}px ${r.top + r.height / 2 - p.offsetTop}px`;
  }

  const anotarEstado = useCallback(
    (q: Quien, e: EstadoChat) => setEstados((p) => (p[q]?.texto === e.texto ? p : { ...p, [q]: e })),
    [],
  );

  if (!montado || ruta.startsWith("/entrar")) return null;

  return (
    <>
        <button
          ref={burbujaRef}
          type="button"
          data-escondida={abierto || undefined}
          tabIndex={abierto ? -1 : undefined}
          aria-hidden={abierto}
          {...handlers}
          onClick={() => {
            if (consumeDragClick()) return; // fue un arrastre, no un toque
            // Abrir y dejar el cursor en la caja para escribir sin otro toque (Agustín D, 24/12).
            // Tiene que pasar DENTRO del toque: el iPhone sólo saca el teclado si el foco
            // llega en el mismo gesto, por eso el flushSync (el panel deja de ser invisible
            // antes de enfocar) y no un efecto después del render.
            apuntarALaBurbuja();
            flushSync(() => setAbierto(true));
            caja(elegido)?.focus({ preventScroll: true });
          }}
          aria-label="Abrir el asistente"
          title="Asistente (podés moverlo)"
          style={style}
          className="z-40 flex select-none items-center justify-center vidrio burbuja burbuja-chat text-marca hover:brightness-105 active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
        >
          <Chispa size={24} />
        </button>

      <div
        ref={panelRef}
        role="dialog"
        aria-label={`Asistente de ${NOMBRE_DE[elegido]}`}
        aria-hidden={!abierto}
        data-abierto={abierto || undefined}
        className={
          "chat-vidrio fixed z-50 flex flex-col overflow-hidden " +
          // Celular: pantalla completa, con los márgenes del notch y de la barra de gestos.
          "inset-0 pt-[env(safe-area-inset-top,0px)] " +
          // Compu: la ventana flotante contra la pared donde quedó el globito.
          "escritorio:inset-auto escritorio:bottom-6 escritorio:rounded-[1.6rem] escritorio:border escritorio:border-white/60 escritorio:pt-0 escritorio:shadow-2xl escritorio:shadow-black/15 " +
          (grande
            ? "escritorio:top-6 escritorio:h-auto escritorio:w-[min(960px,calc(100vw-9rem))] "
            : "escritorio:h-[min(720px,calc(100dvh-3rem))] escritorio:w-[420px] ") +
          (anchor.side === "left" ? "escritorio:left-[7.5rem]" : "escritorio:right-6")
        }
      >
        {quienes.map((q) => (
          <div key={q} data-quien={q} className={"min-h-0 flex-1 " + (q === elegido ? "" : "hidden")}>
            <Chat
              quien={q}
              configurado={configurado}
              pestanas={{ quienes, estados, elegir }}
              onEstado={anotarEstado}
              onCerrar={() => {
                // Primero se suelta el campo: si el panel se esconde con el teclado
                // abierto, el iPhone no devuelve el alto de la pantalla.
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                setAbierto(false);
              }}
              grande={grande}
              onGrande={() => setGrande((g) => !g)}
              abierto={abierto && q === elegido}
            />
          </div>
        ))}
      </div>
    </>
  );
}
