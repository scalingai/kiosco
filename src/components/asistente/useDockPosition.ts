/*
 * Copiado de AppGenda (naviacloud: src/components/aura/use-dock-position.ts, el globito de
 * Aura), por pedido de Agus el 01/12: «que reúses la misma burbuja flotante de AppGenda».
 * Lo único adaptado es la geometría del kiosco: la columna del menú mide 96 px y aparece en
 * el corte `escritorio`, no en el `md` de AppGenda. Los comentarios de abajo son los de allá.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { altoPantalla } from "@/lib/alto-pantalla";

export type DockSide = "left" | "right";

/** Dónde vive el globito: contra qué pared, y a qué altura (fracción del alto de pantalla). */
export type DockPosition = {
  side: DockSide;
  /** Centro del botón como fracción del viewport: 0 = arriba de todo, 1 = abajo de todo. */
  y: number;
};

/** Lo que necesitan la burbuja y el panel para acomodarse al botón. */
export type DockAnchor = DockPosition & { size: number };

const STORAGE_KEY = "osito-asistente-pos-v1";

/**
 * Banda vertical permitida: ni pegado al techo ni al piso.
 *
 * Arrancó en 0.2–0.8 y Mateo la abrió a 0.12–0.88 el 2026-08-24, marcando el área a mano sobre
 * una captura. El límite de arriba cae justo debajo del topbar fijo del dashboard; el de abajo
 * deja ~12 % de aire sobre el piso. En un celular de 812 px eso son ~570 px de recorrido para el
 * centro del botón, contra ~440 px de antes.
 *
 * Ojo con leer estos números como píxeles: son FRACCIONES del alto de la ventana, así que en una
 * ventana corta (un pane angosto, el navegador a media pantalla) el mismo porcentaje es mucho
 * menos recorrido real. Esa es la mitad de por qué la banda "se sentía chica".
 */
export const DOCK_MIN_Y = 0.12;
export const DOCK_MAX_Y = 0.86; // 0.88 en AppGenda: acá abajo va la burbuja de «Nueva venta»
/** Separación de las paredes, en px. */
export const DOCK_EDGE_GAP = 16;
/**
 * Ancho del sidebar fijo del dashboard (`w-60` del `<aside>` en `dashboard/shell.tsx`) y el
 * breakpoint a partir del cual existe (`hidden md:block` = el `md` de Tailwind).
 *
 * ── POR QUÉ EL GLOBITO TIENE QUE SABER ESTO ───────────────────────────────────────────────
 * El imán lo mandaba a la pared izquierda del VIEWPORT (x = 16 px). En desktop ahí no hay
 * pared: hay sidebar, 240 px de ancho y `z-50` contra el `z-40` del globito. O sea que el
 * globito aterrizaba DEBAJO del sidebar, y como el sidebar se queda con los eventos de
 * puntero, no había forma de volver a agarrarlo: quedaba enterrado hasta borrar el
 * `localStorage`. Reportado por Mateo el 2026-08-26.
 *
 * Se arregla del lado del layout y no subiéndole el `z-index`: ponerlo por encima del
 * sidebar lo dejaría agarrable, sí, pero tapando el menú. El lugar correcto para el globito
 * es el área de contenido, que es lo que estas constantes definen.
 *
 * El sidebar NO colapsa (`isCollapsed={false}` está hardcodeado en el shell), así que 240 es
 * un número estable y no un valor de un estado que puede cambiar. Si algún día colapsa, esto
 * tiene que pasar a medirse del DOM.
 */
const SIDEBAR_W = 96;   // la columna del menú del kiosco (`escritorio:pl-24`)

/**
 * El corte `escritorio` del kiosco (globals.css): compu, o tablet acostada. Es donde aparece
 * la columna del menú y donde el chat deja de ser pantalla completa.
 */
export function esEscritorio(viewportW: number, viewportH: number): boolean {
  return viewportW >= 1280 || (viewportW >= 768 && viewportW > viewportH);
}

/**
 * Geometría del panel de chat, copiada de `aura-chat-panel.tsx`.
 *
 * Duplicada y no importada porque allá son clases de Tailwind
 * (`md:bottom-[96px]`, `top-[13vh]`), que no se pueden leer desde acá. Si alguna
 * de las dos cambia hay que mover la otra: lo vigila un test.
 */
const PANEL_BOTTOM_GAP = 96;
const SHEET_TOP_VH = 0.13;

/**
 * Dónde se para el globito MIENTRAS el chat está abierto.
 *
 * ── Por qué hace falta ────────────────────────────────────────────────────
 * El panel es `z-50` y el globito `z-40`, así que al abrir el chat el globito
 * quedaba tapado por la propia ventana — y con él la cruz de cerrar. Como la
 * altura la elige quien lo arrastró, no había una posición guardada que salvara
 * el caso: cualquiera podía terminar detrás del panel.
 *
 * La solución es la que pidió Mateo el 2026-08-27: que se acomode CONTRA la
 * ventana en vez de esquivarla por suerte. Cada breakpoint tiene su banda libre:
 *
 *   · Desktop → el panel flota con su borde inferior a 96 px del piso, así que
 *     esa franja está vacía. El globito va centrado ahí, y los 24 px que le
 *     quedan abajo son los mismos que el panel deja al costado (`md:right-6`).
 *
 *   · Celular → la hoja sube desde abajo hasta `13vh`: DEBAJO no hay lugar, la
 *     banda libre es la de ARRIBA. Va centrado en ella. Es lo más cerca de
 *     "justo al lado de la ventana" que admite la forma de esa pantalla.
 *
 * Devuelve la coordenada del BORDE SUPERIOR, igual que `restingY`.
 */
export function restingYConChatAbierto(viewportH: number, viewportW: number, size: number): number {
  if (esEscritorio(viewportW, viewportH)) {
    return viewportH - PANEL_BOTTOM_GAP + (PANEL_BOTTOM_GAP - size) / 2;
  }
  return Math.max(DOCK_EDGE_GAP, (SHEET_TOP_VH * viewportH - size) / 2);
}

/**
 * Dónde empieza de verdad la pared izquierda: el borde del área de contenido.
 * En celular no hay sidebar, así que es el borde de la pantalla y punto.
 */
export function leftWall(viewportW: number, viewportH = typeof window === "undefined" ? 0 : altoPantalla()): number {
  return esEscritorio(viewportW, viewportH) ? SIDEBAR_W + DOCK_EDGE_GAP : DOCK_EDGE_GAP;
}
/**
 * Por debajo de esto, el gesto es un TOQUE y no un arrastre. Sin este umbral el botón deja de
 * poder abrirse: cualquier micro-movimiento del dedo (o el temblor del mouse al hacer click)
 * cuenta como drag y se come el click.
 */
const DRAG_THRESHOLD_PX = 5;

const DEFAULT_POSITION: DockPosition = { side: "right", y: DOCK_MAX_Y };

/**
 * Recorta el centro del botón para que el botón ENTERO quede dentro de la banda 20 %–80 %.
 *
 * Ojo con el `size / 2`: sin él alcanzaría con que el CENTRO esté sobre la línea del 80 %, y
 * media pastilla quedaría colgando afuera. La banda es un contenedor, no una guía.
 *
 * Si la pantalla es tan baja que la banda mide menos que el botón (celular apaisado, teclado
 * abierto), no hay posición válida: lo centramos en la banda en vez de devolver un rango dado
 * vuelta, que lo mandaría a saltar de un borde al otro.
 */
function clampCenterY(centerPx: number, viewportH: number, size: number): number {
  const top = DOCK_MIN_Y * viewportH + size / 2;
  const bottom = DOCK_MAX_Y * viewportH - size / 2;
  if (bottom <= top) return (DOCK_MIN_Y + DOCK_MAX_Y) * viewportH / 2;
  return Math.min(bottom, Math.max(top, centerPx));
}

/**
 * Recorta el centro horizontal para que no se salga del ÁREA DE CONTENIDO mientras lo
 * arrastrás. El recorte incluye el sidebar a propósito: si el globito pudiera meterse ahí
 * durante el gesto, se vería pasar por debajo del menú antes de rebotar.
 */
function clampCenterX(centerPx: number, viewportW: number, size: number): number {
  const left = leftWall(viewportW) + size / 2;
  const right = viewportW - DOCK_EDGE_GAP - size / 2;
  if (right <= left) return viewportW / 2;
  return Math.min(right, Math.max(left, centerPx));
}

/**
 * Dos globitos (P y D, Agus 03/12): cada uno recuerda su lugar con su propia clave y arranca en su
 * altura, así no quedan uno encima del otro. El de P usa la clave de siempre.
 */
export type DockOpciones = { guardarEn?: string; yInicial?: number };

function defecto(o: DockOpciones): DockPosition {
  return typeof o.yInicial === "number"
    ? { side: "right", y: Math.min(DOCK_MAX_Y, Math.max(DOCK_MIN_Y, o.yInicial)) }
    : DEFAULT_POSITION;
}

function readStored(o: DockOpciones = {}): DockPosition {
  const DEFAULT_POSITION = defecto(o);
  if (typeof window === "undefined") return DEFAULT_POSITION;
  try {
    const raw = window.localStorage.getItem(o.guardarEn ?? STORAGE_KEY);
    if (!raw) return DEFAULT_POSITION;
    const parsed = JSON.parse(raw) as Partial<DockPosition>;
    return {
      side: parsed.side === "left" ? "left" : "right",
      y:
        typeof parsed.y === "number" && Number.isFinite(parsed.y)
          ? Math.min(DOCK_MAX_Y, Math.max(DOCK_MIN_Y, parsed.y))
          : DEFAULT_POSITION.y,
    };
  } catch {
    // localStorage puede tirar (modo privado, storage lleno) — nunca debe romper el render.
    return DEFAULT_POSITION;
  }
}

function writeStored(position: DockPosition, guardarEn = STORAGE_KEY) {
  try {
    window.localStorage.setItem(guardarEn, JSON.stringify(position));
  } catch {
    /* sin persistencia — el globito sigue funcionando, sólo se olvida al recargar */
  }
}

/**
 * `useDockPosition` — arrastre del globito de Aura con imán a las paredes laterales.
 *
 * Reglas (pedido de Mateo, 2026-08-24):
 *   - se mueve libre DENTRO de la banda mientras lo tenés agarrado — no puede escaparse de ella
 *     ni siquiera a mitad del gesto: el recorte se aplica en cada `pointermove`, no al soltar;
 *   - al soltar, salta a la pared izquierda o derecha, la que quedó más cerca — nunca queda
 *     flotando en el medio;
 *   - vertical NO tiene imán: queda donde lo soltaste, dentro del 20 %–80 % del alto;
 *   - la posición se recuerda por dispositivo (`localStorage`), si no hay que reacomodarlo en cada
 *     navegación y moverlo no sirve para nada.
 *
 * Usa Pointer Events, que unifican mouse y touch en un solo camino: el mismo código anda en
 * desktop y en celular, que es donde más tapa contenido.
 */
/**
 * `margenDerecho`: px que hay que dejar libres a la derecha. Con el riel de notificaciones abierto en
 * escritorio es su ancho: sin esto el globito quedaba encima de las notificaciones (27/10).
 */
export function useDockPosition(size: number, chatAbierto = false, margenDerecho = 0, opciones: DockOpciones = {}) {
  const { guardarEn, yInicial } = opciones;
  const [position, setPosition] = useState<DockPosition>(() => readStored({ guardarEn, yInicial }));
  /** Centro del botón en px mientras se arrastra; `null` = quieto contra su pared. */
  const [dragCenter, setDragCenter] = useState<{ x: number; y: number } | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window === "undefined" ? 0 : window.innerWidth,
    h: typeof window === "undefined" ? 0 : altoPantalla(),
  }));

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    /** Offset puntero→centro, para que el botón no pegue un salto al agarrarlo. */
    offsetX: number;
    offsetY: number;
    moved: boolean;
  } | null>(null);
  /**
   * Cuándo terminó el último arrastre. El `pointerup` de un arrastre dispara igual un `click`
   * que hay que comerse, pero NO siempre: si soltás afuera del botón, o en touch cuando el
   * navegador decide no sintetizarlo, ese click nunca llega.
   *
   * Por eso es un timestamp y no un booleano. Con un flag, esa vez que el click no llega lo deja
   * armado para siempre y **se come el próximo toque legítimo**: movés el globito y el primer
   * tap para abrir el chat no hace nada. La ventana se vence sola.
   */
  const dragEndedAtRef = useRef(0);

  // El viewport puede cambiar por rotación o resize. Guardamos la altura como FRACCIÓN, así que
  // la posición sobrevive sola; acá sólo re-leemos las dimensiones para recalcular los px.
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: altoPantalla() });
    onResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    // Sólo botón principal del mouse; en touch/pen `button` es 0 igual.
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - (rect.left + rect.width / 2),
      offsetY: e.clientY - (rect.top + rect.height / 2),
      moved: false,
    };
  }, []);

  /** Centro que le corresponde al puntero, ya recortado a la banda y a la pantalla. */
  const centerFromPointer = useCallback(
    (e: React.PointerEvent<HTMLElement>, g: { offsetX: number; offsetY: number }) => ({
      x: clampCenterX(e.clientX - g.offsetX, window.innerWidth, size),
      y: clampCenterY(e.clientY - g.offsetY, altoPantalla(), size),
    }),
    [size],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      if (!g) return;
      if (!g.moved) {
        const dist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
        if (dist < DRAG_THRESHOLD_PX) return; // todavía es un toque
        g.moved = true;
      }
      // El recorte va ACÁ, no al soltar: el botón se frena contra el borde de la banda mientras
      // el dedo sigue de largo, en vez de escaparse y volver de un salto.
      setDragCenter(centerFromPointer(e, g));
    },
    [centerFromPointer],
  );

  const endGesture = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      gestureRef.current = null;
      if (!g) return;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (!g.moved) {
        setDragCenter(null);
        return; // fue un toque: dejamos pasar el click para que abra el chat
      }
      dragEndedAtRef.current = Date.now();

      const center = centerFromPointer(e, g);
      // La mitad del ÁREA DE CONTENIDO, no la de la ventana: con el sidebar ocupando los
      // primeros 240 px, la mitad del viewport cae corrida a la izquierda y el globito se
      // iría a la derecha desde antes del centro visual.
      const medio = (leftWall(window.innerWidth) + window.innerWidth - DOCK_EDGE_GAP) / 2;
      const next: DockPosition = {
        // El imán: la pared más cercana.
        side: center.x < medio ? "left" : "right",
        // Vertical sin imán, sólo acotado a la banda (ya viene recortado de `centerFromPointer`).
        y: center.y / altoPantalla(),
      };
      setPosition(next);
      writeStored(next, guardarEn);
      setDragCenter(null);
    },
    [centerFromPointer, guardarEn],
  );

  /** El botón llama a esto en su `onClick`: `true` = venía de un arrastre, no abrir el chat. */
  const consumeDragClick = useCallback(() => {
    // El click sintético llega en el mismo tick que el pointerup; 350 ms es holgado para él y
    // corto para cualquier toque de verdad.
    const esColetazoDelArrastre = Date.now() - dragEndedAtRef.current < 350;
    if (esColetazoDelArrastre) dragEndedAtRef.current = 0;
    return esColetazoDelArrastre;
  }, []);

  // Posición en px. Mientras arrastra manda el puntero (ya recortado); quieto, manda la pared.
  // Ojo: esto además DESENTIERRA solo a quien ya quedó con el globito debajo del sidebar —
  // tiene `side: "left"` guardado en `localStorage` y al próximo render aparece del lado
  // correcto, sin que haya que limpiarle nada.
  const restingX =
    position.side === "left"
      ? leftWall(viewport.w)
      : Math.max(leftWall(viewport.w), viewport.w - size - DOCK_EDGE_GAP - margenDerecho);
  const restingY = clampCenterY(position.y * viewport.h, viewport.h, size) - size / 2;

  const dragging = dragCenter !== null;
  // Con el chat abierto el globito queda CLAVADO contra la ventana: ni la altura
  // guardada ni un arrastre lo mueven de ahí. Si el arrastre ganara, volvería a
  // poder meterse detrás del panel, que es justo lo que esto evita. Lo que sí se
  // guarda es a dónde lo llevaste: aplica en cuanto cerrás.
  const fijoPorChat = chatAbierto ? restingYConChatAbierto(viewport.h, viewport.w, size) : null;
  const x = dragCenter && fijoPorChat === null ? dragCenter.x - size / 2 : restingX;
  const y =
    fijoPorChat !== null
      ? fijoPorChat
      : dragCenter
        ? dragCenter.y - size / 2
        : restingY;

  return {
    /** Para la burbuja y el panel: de qué lado quedó y a qué altura. */
    anchor: { ...position, size } as DockAnchor,
    dragging,
    /** Se pega tal cual al contenedor del botón. */
    style: {
      position: "fixed",
      left: 0,
      top: 0,
      width: size,
      height: size,
      // `translate` y no `transform`: así el `scale` de la animación de abrir no lo corre de lugar.
      translate: `${x}px ${y}px`,
      // Sin transición mientras arrastra (tiene que seguir el dedo), con transición al soltar
      // para que se vea el imán.
      transition: dragging ? "none" : "translate 260ms cubic-bezier(0.22, 1, 0.36, 1)",
      touchAction: "none", // sin esto, en celular el navegador scrollea en vez de dejarte arrastrar
      cursor: dragging ? "grabbing" : "grab",
    } as React.CSSProperties,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endGesture,
      onPointerCancel: endGesture,
    },
    consumeDragClick,
  };
}
