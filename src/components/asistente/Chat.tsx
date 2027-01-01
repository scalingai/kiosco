"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ajustarElAsistente,
  comoEstaElAsistente,
  contestarAlAsistente,
  escribirAlAsistente,
  frenarElAsistente,
} from "@/app/acciones";
import Hoja from "@/components/Hoja";
import Markdown from "@/components/asistente/Markdown";
import { useDictado } from "@/components/asistente/useDictado";
import {
  armarCharla,
  botonesFinales,
  preguntaPendiente,
  ESFUERZOS,
  MODELOS,
  type Bloque,
  type Boton,
  type Evento,
  type Mensaje,
  type Paso,
  type PreguntaPendiente,
} from "@/lib/charla";
import type { Quien } from "@/lib/asistente";

/** Lo que se ve cuando esta pestaña quedó con una versión vieja de la app. */
const APP_ACTUALIZADA = "La app se actualizó mientras estaba abierta. Recargá para seguir: tu mensaje no se pierde.";
/** Cada burbuja (P y D) tiene su propio borrador. */
const borradorDe = (quien: Quien) => (quien === "p" ? "asistente:borrador" : `asistente:borrador:${quien}`);

/** Cómo está un asistente: lo que dice su pestaña. */
export type EstadoChat = { texto: string; tono: "trabajando" | "apagado" | "bien" };

/** Los dos socios se llaman Agustín (Agus, 03/12): el chat dice de cuál es. */
export const NOMBRE_DE: Record<Quien, string> = { p: "Agustin P", d: "Agustin D" };

/**
 * Las acciones del servidor tiran (en vez de devolver `{ ok: false }`) cuando la app se volvió a desplegar
 * y esta pestaña tiene la versión anterior: Next no encuentra la acción vieja («Failed to find Server
 * Action»). Sin esto el chat se quedaba en «Enviando…» para siempre (Agus, 01/12).
 */
async function seguro<R>(accion: () => Promise<R>): Promise<R | { ok: false; error: string }> {
  try {
    return await accion();
  } catch {
    return { ok: false, error: APP_ACTUALIZADA };
  }
}

function recargarSinPerder(texto: string, quien: Quien) {
  try {
    if (texto.trim()) sessionStorage.setItem(borradorDe(quien), texto);
  } catch {
    // sin sessionStorage (modo privado): se recarga igual
  }
  window.location.reload();
}

/**
 * El chat con el asistente del kiosco.
 *
 * No guarda nada: lee en vivo la charla de la sesión del asistente en Agents
 * (/api/asistente/stream, que reenvía el NDJSON) y escribe con la acción
 * `escribirAlAsistente`. Si se cae la conexión, se vuelve a enganchar desde el
 * último evento que vio; si el asistente duerme, se queda con la historia y se
 * despierta solo al escribirle.
 */

type Conexion = "conectando" | "en-vivo" | "dormido" | "sin-conexion";

type Foto = { id: string; archivo: File; vista: string };

type Pendiente = { texto: string; vistas: string[] };

const SUGERENCIAS = [
  "¿Cómo vienen las ventas hoy?",
  "¿Qué productos no tienen precio?",
  "Armá paquetitos de la bolsa de gomitas",
  "¿Cuánto le debo a los proveedores?",
];

/** Achica una foto en el celular antes de mandarla: una factura se lee bien a 2000 px y pesa 10 veces menos. */
async function achicar(archivo: File): Promise<File> {
  if (!archivo.type.startsWith("image/") || archivo.type === "image/gif") return archivo;
  try {
    const bitmap = await createImageBitmap(archivo);
    const lado = Math.max(bitmap.width, bitmap.height);
    const escala = Math.min(1, 2000 / lado);
    if (escala === 1 && archivo.size < 1_500_000) return archivo;
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(bitmap.width * escala);
    lienzo.height = Math.round(bitmap.height * escala);
    lienzo.getContext("2d")?.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", 0.85));
    if (!blob) return archivo;
    const nombre = archivo.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], nombre, { type: "image/jpeg" });
  } catch {
    // HEIC en un navegador que no lo abre: va tal cual y Agents lo convierte
    return archivo;
  }
}

function cuando(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const hoy = new Date();
  const hora = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === hoy.toDateString()
    ? hora
    : `${d.toLocaleDateString("es-AR", { day: "numeric", month: "short" })} ${hora}`;
}

/* ── Piezas ─────────────────────────────────────────────────────────────── */

function Girando({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className + " animate-spin"} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Tilde({ error = false }: { error?: boolean }) {
  return error ? (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-deuda" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-pago" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Pasos({ pasos, vivo }: { pasos: Paso[]; vivo: boolean }) {
  const [abierto, setAbierto] = useState(false);
  if (!pasos.length) return null;
  const corriendo = [...pasos].reverse().find((p) => p.estado === "corriendo");
  const errores = pasos.filter((p) => p.estado === "error").length;
  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        className="flex items-center gap-2 rounded-full bg-papel-hondo px-3 py-1 text-xs text-tinta-suave transition-colors hover:text-tinta"
      >
        {vivo && corriendo ? <Girando /> : <Tilde error={errores > 0} />}
        <span>
          {vivo && corriendo
            ? `${corriendo.etiqueta}…`
            : `${pasos.length} ${pasos.length === 1 ? "paso" : "pasos"}${errores ? ` · ${errores} con error` : ""}`}
        </span>
        <svg
          viewBox="0 0 24 24"
          className={"h-3 w-3 transition-transform " + (abierto ? "rotate-180" : "")}
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </button>
      {abierto && (
        <ol className="mt-2 space-y-1.5 border-l-2 border-linea pl-3">
          {pasos.map((p) => (
            <li key={p.id} className="flex items-start gap-2 text-xs">
              <span className="mt-0.5">
                {p.estado === "corriendo" ? <Girando /> : <Tilde error={p.estado === "error"} />}
              </span>
              <span className="min-w-0">
                <span className="text-tinta">{p.etiqueta}</span>
                {p.detalle && (
                  <span className="block truncate font-mono text-[0.7rem] text-tinta-suave">{p.detalle}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Tarjeta({ bloque }: { bloque: Extract<Bloque, { tipo: "tarjeta" }> }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-linea bg-tarjeta shadow-sm">
      <div className="flex items-center gap-2 border-b border-linea bg-acento-tenue/60 px-4 py-2.5">
        <span className="h-2 w-2 rounded-full bg-acento" aria-hidden="true" />
        <p className="text-sm font-semibold text-tinta">{bloque.titulo}</p>
      </div>
      {bloque.filas.length > 0 && (
        <dl className="divide-y divide-linea/70 px-4">
          {bloque.filas.map((f, i) => (
            <div key={i} className="flex items-baseline justify-between gap-4 py-2 text-sm">
              <dt className="text-tinta-suave">{f.etiqueta || " "}</dt>
              <dd className={"text-right font-medium text-tinta " + (/^[\s$\d.,%−-]+$/.test(f.valor) ? "cifra" : "")}>
                {f.valor || "—"}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {bloque.link && (
        <a
          href={bloque.link}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-center justify-between border-t border-linea px-4 py-2.5 text-sm font-medium text-acento hover:bg-papel"
        >
          Abrir
          <span aria-hidden="true">→</span>
        </a>
      )}
    </div>
  );
}

function Respuesta({ m, vivo }: { m: Extract<Mensaje, { rol: "asistente" }>; vivo: boolean }) {
  const contenido = m.bloques.filter((b) => b.tipo !== "botones");
  return (
    // Sin el oso al lado (D, 06/12): en el celu le comía el ancho al texto.
    <div className="flex items-start">
      <div className="min-w-0 max-w-[min(42rem,100%)] flex-1 pt-0.5">
        <Pasos pasos={m.pasos} vivo={vivo && !m.terminado} />
        {contenido.length > 0 ? (
          <div className="space-y-3 break-words text-[0.95rem] text-tinta">
            {contenido.map((b, i) =>
              b.tipo === "texto" ? <Markdown key={i} md={b.md} /> : b.tipo === "tarjeta" ? <Tarjeta key={i} bloque={b} /> : null,
            )}
          </div>
        ) : (
          !m.terminado &&
          vivo &&
          !m.pasos.length && <p className="text-sm text-tinta-suave">Pensando…</p>
        )}
        {m.frenado && <p className="mt-1 text-xs text-tinta-suave">Lo frenaste acá.</p>}
        {m.ts > 0 && m.terminado && <p className="mt-1 text-[0.7rem] text-tinta-suave/80">{cuando(m.ts)}</p>}
      </div>
    </div>
  );
}

function DeAgus({ texto, fotos, ts, enviando }: { texto: string; fotos: string[]; ts: number; enviando?: boolean }) {
  return (
    <div className="flex flex-col items-end gap-1.5">
      {fotos.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
          {fotos.map((src) => (
            <a key={src} href={src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl ring-1 ring-linea">
              {/* eslint-disable-next-line @next/next/no-img-element -- fotos del proxy y vistas locales (blob:) */}
              <img src={src} alt="Foto enviada" className="h-28 w-28 object-cover sm:h-36 sm:w-36" />
            </a>
          ))}
        </div>
      )}
      {texto && (
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[1.35rem] rounded-br-md bg-linear-to-b from-[#c62626] to-[#a81818] px-4 py-2.5 text-[0.95rem] text-white shadow-[inset_0_1px_0_rgb(255_255_255/.35),0_4px_14px_rgb(120_10_10/.25)]">
          {texto}
        </div>
      )}
      <p className="text-[0.7rem] text-tinta-suave/80">{enviando ? "Enviando…" : cuando(ts)}</p>
    </div>
  );
}

function BotonMas({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      aria-label="Agregar fotos o archivos"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-papel-hondo text-tinta transition-colors hover:bg-linea"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );
}

function Icono({ cual }: { cual: string }) {
  const comun = { className: "h-6 w-6 shrink-0 text-tinta", fill: "none", stroke: "currentColor", strokeWidth: 1.7, "aria-hidden": true } as const;
  if (cual === "camara")
    return (
      <svg viewBox="0 0 24 24" {...comun}>
        <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" strokeLinejoin="round" />
        <circle cx="12" cy="12.5" r="3.4" />
      </svg>
    );
  if (cual === "fotos")
    return (
      <svg viewBox="0 0 24 24" {...comun}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
        <circle cx="9" cy="10" r="1.6" />
        <path d="M20.5 15.5l-5-5-9 9" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" {...comun}>
      <path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z" strokeLinejoin="round" />
      <path d="M14 3.5V8h4.5M12 17v-5M9.5 14.5L12 12l2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ── El chat ────────────────────────────────────────────────────────────── */

export default function Chat({
  quien = "p",
  configurado,
  onCerrar,
  grande,
  onGrande,
  abierto = true,
  pestanas,
  onEstado,
}: {
  /** De qué socio es este chat: cada uno habla con su propio asistente. */
  quien?: Quien;
  configurado: boolean;
  onCerrar?: () => void;
  /** en la compu: el panel ocupa todo el alto y hasta 960 px de ancho */
  grande?: boolean;
  onGrande?: () => void;
  /** si la ventana está a la vista: la burbuja deja la charla montada aunque esté cerrada */
  abierto?: boolean;
  /** las pestañas de arriba: de quién es cada charla y cómo está */
  pestanas: { quienes: Quien[]; estados: Partial<Record<Quien, EstadoChat>>; elegir: (q: Quien) => void };
  /** avisa cómo está éste, para que lo diga su pestaña aunque estés en la otra */
  onEstado: (q: Quien, e: EstadoChat) => void;
}) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [conexion, setConexion] = useState<Conexion>("conectando");
  const [trabajandoRemoto, setTrabajandoRemoto] = useState(false);
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frenando, setFrenando] = useState(false);
  const [masAbierto, setMasAbierto] = useState(false);
  const [modeloAbierto, setModeloAbierto] = useState(false);
  const [enfocado, setEnfocado] = useState(false);
  const [ajustes, setAjustes] = useState<{ modelo: string; esfuerzo: string }>({
    modelo: "claude-opus-5-5",
    esfuerzo: "",
  });
  const archivosRef = useRef<HTMLInputElement>(null);

  const siguiente = useRef(-1);
  const epoca = useRef("");
  const corte = useRef<AbortController | null>(null);
  const vuelta = useRef(0);
  const finRef = useRef<HTMLDivElement>(null);
  const cajaRef = useRef<HTMLTextAreaElement>(null);
  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);
  const pegado = useRef(true);

  const dictado = useDictado(
    useCallback((t: string) => setTexto((previo) => (previo.trim() ? `${previo.trimEnd()} ${t}` : t)), []),
    useCallback((e: string) => setError(e), []),
  );

  const charla = useMemo(() => armarCharla(eventos), [eventos]);
  const ultimo = charla[charla.length - 1];
  const esperandoRespuesta =
    Boolean(pendiente) || ultimo?.rol === "agus" || (ultimo?.rol === "asistente" && !ultimo.terminado);
  const trabajando = esperandoRespuesta && (trabajandoRemoto || conexion === "en-vivo" || Boolean(pendiente));
  const botones: Boton[] = trabajando ? [] : botonesFinales(charla);
  // La pregunta con botones (AskUserQuestion) se contesta aunque el turno siga abierto: es lo que lo destraba.
  const pregunta = preguntaPendiente(charla);

  /** Engancha el stream de la charla y lo sigue hasta que se corta (o el asistente se duerme). */
  const seguir = useCallback(async () => {
    corte.current?.abort();
    const ctrl = new AbortController();
    corte.current = ctrl;
    const mia = ++vuelta.current;
    let espera = 1500;
    while (!ctrl.signal.aborted && mia === vuelta.current) {
      let durmio = false;
      try {
        const q = new URLSearchParams({ q: quien, desde: String(siguiente.current), epoca: epoca.current });
        const r = await fetch(`/api/asistente/stream?${q}`, { signal: ctrl.signal, cache: "no-store" });
        if (!r.ok || !r.body) {
          const d = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(d.error || `HTTP ${r.status}`);
        }
        const lector = r.body.getReader();
        const decodificador = new TextDecoder();
        let resto = "";
        espera = 1500;
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          resto += decodificador.decode(value, { stream: true });
          const lineas = resto.split("\n");
          resto = lineas.pop() ?? "";
          const nuevos: Evento[] = [];
          for (const l of lineas) {
            if (!l.trim()) continue;
            let e: Evento & Record<string, unknown>;
            try {
              e = JSON.parse(l);
            } catch {
              continue;
            }
            if (e.t === "inicio") {
              epoca.current = String(e.epoca ?? "");
              if (e.reinicio) {
                nuevos.length = 0;
                setEventos([]);
              }
            } else if (e.t === "al_dia") {
              setTrabajandoRemoto(Boolean(e.trabajando));
              setConexion(e.terminada ? "dormido" : "en-vivo");
              if (e.terminada) durmio = true;
            } else if (e.t === "terminada") {
              setConexion("dormido");
              setTrabajandoRemoto(false);
              durmio = true;
            } else if (e.t === "estado" || e.t === "latido") {
              // nada que dibujar: el stream sigue vivo
            } else if (typeof e.n === "number") {
              siguiente.current = e.n + 1;
              nuevos.push(e);
              if (e.t === "usuario") setPendiente(null);
              if (e.t === "fin") setTrabajandoRemoto(false);
            }
          }
          if (nuevos.length) setEventos((prev) => [...prev, ...nuevos]);
        }
        setError(null);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setConexion("sin-conexion");
        // Un corte de red (o la app reiniciándose) se reconecta solo y ya lo dice la
        // pestaña: el «Load failed» del navegador no le sirve a nadie (Agus, 01/01).
        if (!(e instanceof TypeError)) setError(e instanceof Error ? e.message : "Se cortó la conexión con el asistente");
      }
      if (ctrl.signal.aborted || mia !== vuelta.current) return;
      // Dormido: no hace falta insistir; se reengancha al escribirle o en un rato.
      await new Promise((ok) => setTimeout(ok, durmio ? 20_000 : espera));
      espera = Math.min(espera * 2, 15_000);
    }
  }, [quien]);

  useEffect(() => {
    if (!configurado) return;
    // Se engancha apenas se monta (en un callback: el stream es un sistema externo que va avisando)
    const arranque = setTimeout(() => {
      void seguir();
      void seguro(() => comoEstaElAsistente(quien)).then((r) => {
        if (r.ok) setAjustes({ modelo: r.datos.modelo, esfuerzo: r.datos.esfuerzo });
      });
    }, 0);
    return () => {
      clearTimeout(arranque);
      corte.current?.abort();
    };
  }, [configurado, seguir, quien]);

  // Lo que estaba escrito antes de «Recargar» (APP_ACTUALIZADA) vuelve a la caja.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const b = sessionStorage.getItem(borradorDe(quien));
        if (b) setTexto(b);
        sessionStorage.removeItem(borradorDe(quien));
      } catch {
        // sin sessionStorage: nada que recuperar
      }
    }, 0);
    return () => clearTimeout(t);
  }, [quien]);

  // Un solo scroll, el de la charla (Agus, 01/12: «hay como un doble scroll»). Si estás abajo
  // de todo, la charla te sigue; si subiste a leer, no te mueve.
  const listaRef = useRef<HTMLDivElement>(null);
  function alScrollear() {
    const l = listaRef.current;
    if (l) pegado.current = l.scrollHeight - l.scrollTop - l.clientHeight < 120;
  }
  useEffect(() => {
    const l = listaRef.current;
    if (l && pegado.current) l.scrollTop = l.scrollHeight;
  }, [charla, pendiente, botones.length]);
  // Al entrar, la charla se abre en lo último que se habló (Agustín D, 04/12). El historial
  // llega de a tandas y las fotos y tarjetas cambian de alto DESPUÉS de dibujarse: si no se
  // vuelve a bajar cuando crece el contenido, queda a mitad de camino o arriba de todo.
  const contenidoRef = useRef<HTMLDivElement>(null);
  // La burbuja no desmonta la charla al cerrarla: la esconde. Sin esto, al volver a
  // entrar aparecía donde había quedado (arriba, si habías subido a leer), no en lo
  // último que se habló (Agustín D, 05/12).
  useEffect(() => {
    if (!abierto) return;
    pegado.current = true;
    const l = listaRef.current;
    if (l) l.scrollTop = l.scrollHeight;
    const cuadro = requestAnimationFrame(() => {
      if (listaRef.current) listaRef.current.scrollTop = listaRef.current.scrollHeight;
    });
    return () => cancelAnimationFrame(cuadro);
  }, [abierto]);
  useEffect(() => {
    const l = listaRef.current;
    const c = contenidoRef.current;
    if (!l || !c || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(() => {
      if (pegado.current) l.scrollTop = l.scrollHeight;
    });
    obs.observe(c);
    return () => obs.disconnect();
  }, []);

  const abierta = enfocado || Boolean(texto) || fotos.length > 0 || dictado.estado !== "quieto";
  // La caja de texto crece con lo que escribís (hasta un tope). Se mide de nuevo al
  // abrirse y al cerrarse —cambian el ancho y el relleno— y sólo scrollea pasado el
  // tope: con la altura vieja aparecía una barrita con el texto entrando (Agus, 26/12).
  useEffect(() => {
    const c = cajaRef.current;
    if (!c) return;
    const tope = 176;
    c.style.height = "auto";
    c.style.overflowY = c.scrollHeight > tope ? "auto" : "hidden";
    c.style.height = Math.min(c.scrollHeight, tope) + "px";
  }, [texto, abierta, grande, abierto]);

  useEffect(() => () => fotos.forEach((f) => URL.revokeObjectURL(f.vista)), [fotos]);

  async function sumarFotos(lista: FileList | File[] | null) {
    if (!lista?.length) return;
    const nuevas = await Promise.all(
      Array.from(lista)
        .filter((f) => f.type.startsWith("image/") || f.type === "application/pdf")
        .slice(0, 8 - fotos.length)
        .map(async (f) => {
          const a = await achicar(f);
          return { id: Math.random().toString(36).slice(2), archivo: a, vista: URL.createObjectURL(a) };
        }),
    );
    setFotos((prev) => [...prev, ...nuevas].slice(0, 8));
  }

  /**
   * Las imágenes del portapapeles (una captura, una foto copiada de WhatsApp).
   * Vienen todas como «image.png»: se les pone un nombre propio para que no
   * se pisen. Si lo pegado es texto, se deja pegar normal.
   */
  function archivosDe(datos: DataTransfer | null): File[] {
    if (!datos) return [];
    const desdeItems = Array.from(datos.items ?? [])
      .filter((i) => i.kind === "file")
      .map((i) => i.getAsFile())
      .filter((f): f is File => f != null);
    const lista = desdeItems.length ? desdeItems : Array.from(datos.files ?? []);
    return lista
      .filter((f) => f.type.startsWith("image/") || f.type === "application/pdf")
      .map((f, i) =>
        !f.name || /^image\.\w+$/.test(f.name)
          ? new File([f], `pegada-${Date.now()}-${i}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type })
          : f,
      );
  }

  function alPegar(e: React.ClipboardEvent) {
    const archivos = archivosDe(e.clipboardData);
    if (!archivos.length) return;
    e.preventDefault();
    void sumarFotos(archivos);
  }

  const [arrastrando, setArrastrando] = useState(false);
  const llevaArchivos = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

  async function enviar(contenido?: string) {
    const mensaje = (contenido ?? texto).trim();
    if ((!mensaje && !fotos.length) || pendiente) return;
    const form = new FormData();
    form.set("quien", quien);
    form.set("texto", mensaje);
    for (const f of fotos) form.append("fotos", f.archivo, f.archivo.name);
    setPendiente({ texto: mensaje, vistas: fotos.map((f) => f.vista) });
    setError(null);
    pegado.current = true;
    if (contenido === undefined) setTexto("");
    const enviadas = fotos;
    setFotos([]);
    const r = await seguro(() => escribirAlAsistente(form));
    if (!r.ok) {
      setPendiente(null);
      setError(r.error);
      if (contenido === undefined) setTexto(mensaje);
      setFotos(enviadas);
      return;
    }
    setConexion("en-vivo");
    void seguir();
  }

  async function frenar() {
    setFrenando(true);
    const r = await seguro(() => frenarElAsistente(quien));
    setFrenando(false);
    if (!r.ok) setError(r.error);
  }

  function alTeclear(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // En la compu, Enter manda y Shift+Enter baja de línea. En el celular, Enter baja: se manda con el botón.
    const tactil = window.matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !tactil && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar();
      return;
    }
    // Flechas: suben y bajan la charla mientras escribís (Agustín D, 04/12), para leer lo de
    // arriba sin soltar la caja. Solo cuando la flecha no tiene adónde ir dentro del texto:
    // en la primera línea ↑, en la última ↓. Si no, mueve el cursor como siempre.
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const c = e.currentTarget;
      const arriba = e.key === "ArrowUp";
      const enBorde = arriba
        ? !c.value.slice(0, c.selectionStart).includes("\n")
        : !c.value.slice(c.selectionEnd).includes("\n");
      const l = listaRef.current;
      if (enBorde && l) {
        e.preventDefault();
        l.scrollBy({ top: arriba ? -120 : 120 });
      }
    }
  }

  async function elegir(modelo?: string, esfuerzo?: string) {
    setAjustes((a) => ({ modelo: modelo ?? a.modelo, esfuerzo: esfuerzo ?? a.esfuerzo }));
    const r = await seguro(() => ajustarElAsistente(modelo, esfuerzo, quien));
    if (r.ok) setAjustes({ modelo: r.datos.modelo, esfuerzo: r.datos.esfuerzo });
    else setError(r.error);
  }

  const nombreModelo = MODELOS.find((m) => m.id === ajustes.modelo)?.nombre ?? "Opus 5.5";
  const nombreEsfuerzo = ESFUERZOS.find((e) => e.id === ajustes.esfuerzo)?.nombre ?? "Medio";

  const estadoTexto = !configurado
    ? "Sin conectar"
    : trabajando
      ? "Trabajando"
      : conexion === "sin-conexion"
        ? "Sin conexión"
        : conexion === "conectando"
          ? "Conectando…"
          : conexion === "dormido"
            ? "Disponible"
            : "En línea";

  const tono: EstadoChat["tono"] = trabajando ? "trabajando" : conexion === "sin-conexion" || !configurado ? "apagado" : "bien";
  useEffect(() => onEstado(quien, { texto: estadoTexto, tono }), [onEstado, quien, estadoTexto, tono]);

  const vacio = configurado && conexion !== "conectando" && !charla.length && !pendiente;

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onPaste={configurado ? alPegar : undefined}
      onDragOver={(e) => {
        if (!configurado || !llevaArchivos(e)) return;
        e.preventDefault();
        if (!arrastrando) setArrastrando(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setArrastrando(false);
      }}
      onDrop={(e) => {
        if (!configurado || !llevaArchivos(e)) return;
        e.preventDefault();
        setArrastrando(false);
        void sumarFotos(archivosDe(e.dataTransfer));
        cajaRef.current?.focus();
      }}
    >
      {arrastrando && (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-[1.75rem] border-2 border-dashed border-acento bg-acento-tenue/80 text-sm font-medium text-acento">
          Soltá las fotos acá
        </div>
      )}
      {/* Cabecera: las dos charlas en pestañas, agrandar y cerrar */}
      <div className="flex shrink-0 items-center gap-2 px-3 pb-1 pt-2.5">
        <h1 className="sr-only">Asistente de {NOMBRE_DE[quien]}</h1>
        <div role="tablist" aria-label="De quién es el asistente" className="flex min-w-0 flex-1 gap-0.5 rounded-full bg-tinta/10 p-1 shadow-[inset_0_1px_3px_rgb(40_8_20/.14),0_1px_0_rgb(255_255_255/.7)]">
          {pestanas.quienes.map((q) => {
            const esta = q === quien;
            const e = pestanas.estados[q];
            return (
              <button
                key={q}
                type="button"
                role="tab"
                aria-selected={esta}
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => !esta && pestanas.elegir(q)}
                className={
                  "min-w-0 flex-1 rounded-full px-3 py-1 text-center transition-colors " +
                  (esta ? "bg-white text-tinta shadow-sm" : "text-tinta/80 hover:bg-white/40")
                }
              >
                <span className={"block truncate text-sm leading-tight " + (esta ? "font-semibold" : "")}>{NOMBRE_DE[q]}</span>
                <span className="flex items-center justify-center gap-1 text-[0.68rem] leading-tight text-tinta-suave">
                  <span
                    aria-hidden
                    className={
                      "h-1.5 w-1.5 rounded-full " +
                      (e?.tono === "trabajando" ? "grabando bg-acento" : e?.tono === "bien" ? "bg-pago" : "bg-tinta-suave/50")
                    }
                  />
                  {e?.texto ?? "Conectando…"}
                </span>
              </button>
            );
          })}
        </div>
        {onGrande && (
          <button
            type="button"
            onClick={onGrande}
            aria-label={grande ? "Achicar" : "Agrandar"}
            className="vidrio hidden h-11 w-11 shrink-0 items-center justify-center rounded-full! text-tinta transition-transform active:scale-90 escritorio:flex"
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {grande ? <path d="M14 10l6-6M20 10h-6V4M10 14l-6 6M4 14h6v6" /> : <path d="M20 4l-6 6M14 4h6v6M4 20l6-6M10 20H4v-6" />}
            </svg>
          </button>
        )}
        {onCerrar && (
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar el asistente"
            className="vidrio flex h-11 w-11 shrink-0 items-center justify-center rounded-full! text-tinta transition-transform active:scale-90"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>

      <div ref={listaRef} onScroll={alScrollear} className="se-desvanece min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
      <div ref={contenidoRef} className="mx-auto w-full max-w-3xl px-4 pt-4">
      {!configurado && (
        <div className="rounded-2xl border border-linea bg-tarjeta p-6 text-sm text-tinta-suave">
          <p className="font-medium text-tinta">El asistente todavía no está conectado.</p>
          <p className="mt-1">
            Falta cargar <code className="font-mono">KIOSCO_AGENTS_SECRETO</code> en las variables de la app (EasyPanel),
            el mismo valor que en el VPS de Agents.
          </p>
        </div>
      )}

      {/* La charla */}
      <div className="flex-1 space-y-5 pb-4" aria-live="polite">
        {conexion === "conectando" && !charla.length && (
          <div className="flex items-center gap-2 py-10 text-sm text-tinta-suave">
            <Girando /> Abriendo la charla…
          </div>
        )}

        {vacio && (
          <div className="flex flex-col items-center px-2 py-10 text-center">
            <p className="text-lg font-semibold text-tinta">¿En qué te doy una mano?</p>
            <p className="mt-1 max-w-sm text-sm text-tinta-suave">
              Cargo compras desde la foto de la factura, pongo precios, armo productos y, si hace falta, cambio la app.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGERENCIAS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void enviar(s)}
                  className="rounded-full border border-linea bg-tarjeta px-3.5 py-2 text-sm text-tinta shadow-sm transition-colors hover:border-acento hover:text-acento"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {charla.map((m, i) =>
          m.rol === "agus" ? (
            <DeAgus
              key={m.clave}
              texto={m.texto}
              ts={m.ts}
              fotos={m.adjuntos.map((a) => `/api/asistente/adjunto?a=${encodeURIComponent(a)}`)}
            />
          ) : m.rol === "asistente" ? (
            <Respuesta key={m.clave} m={m} vivo={i === charla.length - 1 && conexion === "en-vivo"} />
          ) : (
            <p key={m.clave} className="py-1 text-center text-xs text-tinta-suave">
              {m.texto}
            </p>
          ),
        )}

        {pendiente && <DeAgus texto={pendiente.texto} fotos={pendiente.vistas} ts={0} enviando />}
        {trabajando && ultimo?.rol !== "asistente" && (
          <div className="flex items-center gap-2.5">
            <span className="flex gap-1 rounded-2xl bg-tarjeta px-3.5 py-3 shadow-sm" aria-label="El asistente está escribiendo">
              {[0, 1, 2].map((k) => (
                <span
                  key={k}
                  className="grabando h-1.5 w-1.5 rounded-full bg-tinta-suave"
                  style={{ animationDelay: `${k * 0.18}s` }}
                />
              ))}
            </span>
          </div>
        )}
        <div ref={finRef} />
      </div>
      </div>
      </div>

      {/* Abajo: los botones del siguiente paso y la caja para escribir */}
      {configurado && (
        <div className="caja-chat mx-auto w-full max-w-3xl shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          {pregunta && (
            <PanelPregunta
              key={pregunta.id}
              pregunta={pregunta}
              onContestar={async (elegidas, textos) => {
                setError(null);
                const r = await seguro(() => contestarAlAsistente(quien, pregunta.id, elegidas, textos));
                if (!r.ok) setError(r.error);
                return r.ok;
              }}
            />
          )}

          {!pregunta && botones.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {botones.map((b) => (
                <button
                  key={b.texto}
                  type="button"
                  onClick={() => void enviar(b.texto)}
                  className={
                    "rounded-full px-3.5 py-2 text-sm shadow-sm transition-all active:scale-[0.97] " +
                    (b.principal
                      ? "bg-acento font-medium text-white hover:bg-marca"
                      : "border border-linea-fuerte bg-tarjeta text-tinta hover:border-acento hover:text-acento")
                  }
                >
                  {b.texto}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="mb-2 rounded-xl bg-deuda-tenue px-3 py-2 text-sm text-deuda" onClick={() => setError(null)}>
              {error}
              {error === APP_ACTUALIZADA && (
                <button
                  type="button"
                  className="ml-2 font-semibold underline"
                  onClick={(e) => {
                    e.stopPropagation();
                    recargarSinPerder(texto, quien);
                  }}
                >
                  Recargar
                </button>
              )}
            </p>
          )}

          <div
            className={
              "border border-white/80 bg-tarjeta shadow-[inset_0_1px_0_#fff,0_8px_26px_rgb(40_8_20/.18)] transition-[border-radius] focus-within:border-acento/60 " +
              (abierta ? "rounded-[1.75rem]" : "rounded-full")
            }
          >
            {fotos.length > 0 && (
              <div className="flex flex-wrap gap-2 px-3 pt-3">
                {fotos.map((f) => (
                  <div key={f.id} className="relative shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
                    <img src={f.vista} alt="" className="h-16 w-16 rounded-xl object-cover ring-1 ring-linea" />
                    <button
                      type="button"
                      aria-label="Sacar esta foto"
                      onClick={() => setFotos((p) => p.filter((x) => x.id !== f.id))}
                      className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-tinta text-xs text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className={abierta ? "flex flex-col gap-1 p-2" : "flex items-center gap-1.5 p-1.5"}>
              {!abierta && <BotonMas onClick={() => setMasAbierto(true)} />}
              <textarea
                ref={cajaRef}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={alTeclear}
                onFocus={() => setEnfocado(true)}
                onBlur={() => setEnfocado(false)}
                rows={1}
                placeholder={
                  dictado.estado === "grabando"
                    ? "Te escucho…"
                    : trabajando
                      ? "Encolá un mensaje"
                      : fotos.length
                        ? "Contale qué es (opcional)"
                        : "Escribile al asistente"
                }
                aria-label="Mensaje para el asistente"
                className={
                  "max-h-44 min-h-10 flex-1 resize-none bg-transparent text-[0.95rem] text-tinta outline-none placeholder:text-tinta-suave/70 " +
                  (abierta ? "px-2.5 pt-1.5" : "px-1 py-2.5")
                }
              />
              <div className="flex items-center gap-1.5">
                {abierta && (
                  <>
                    <BotonMas onClick={() => setMasAbierto(true)} />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setModeloAbierto(true)}
                      className="flex h-10 items-center gap-1.5 rounded-full bg-papel-hondo px-3.5 text-sm text-tinta transition-colors hover:bg-linea"
                    >
                      {nombreModelo}
                      <span className="text-tinta-suave">{nombreEsfuerzo}</span>
                    </button>
                    <span className="flex-1" />
                  </>
                )}
                {dictado.estado === "grabando" ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={dictado.parar}
                    aria-label="Terminar de dictar"
                    className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-deuda px-3.5 text-sm text-white"
                  >
                    <span className="grabando block h-2.5 w-2.5 rounded-full bg-white" aria-hidden="true" />
                    <span className="cifra">
                      {Math.floor(dictado.segundos / 60)}:{String(dictado.segundos % 60).padStart(2, "0")}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void dictado.arrancar()}
                    disabled={dictado.estado === "escribiendo"}
                    aria-label="Dictar"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-papel-hondo text-tinta transition-colors hover:bg-linea disabled:opacity-70"
                  >
                    {dictado.estado === "escribiendo" ? (
                      <Girando className="h-4 w-4" />
                    ) : (
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
                      </svg>
                    )}
                  </button>
                )}
                {trabajando && !texto.trim() && !fotos.length ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={frenar}
                    disabled={frenando || conexion !== "en-vivo"}
                    aria-label="Frenar"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tinta text-white transition-colors hover:bg-deuda disabled:opacity-60"
                  >
                    <span className="block h-3.5 w-3.5 rounded-[3px] bg-white" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void enviar()}
                    disabled={(!texto.trim() && !fotos.length) || Boolean(pendiente)}
                    aria-label="Mandar"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-acento text-white transition-all hover:bg-marca active:scale-95 disabled:bg-linea-fuerte"
                  >
                    {pendiente ? (
                      <Girando className="h-4 w-4" />
                    ) : (
                      <svg viewBox="0 0 24 24" className="h-[1.1rem] w-[1.1rem]" fill="none" stroke="currentColor" strokeWidth="2.3" aria-hidden="true">
                        <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          <input ref={camaraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void sumarFotos(e.target.files); e.target.value = ""; }} />
          <input ref={galeriaRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void sumarFotos(e.target.files); e.target.value = ""; }} />
          <input ref={archivosRef} type="file" accept="application/pdf,image/*" multiple hidden onChange={(e) => { void sumarFotos(e.target.files); e.target.value = ""; }} />

          <Hoja abierta={masAbierto} titulo="Agregar" onCerrar={() => setMasAbierto(false)}>
            <div className="divide-y divide-linea overflow-hidden rounded-2xl border border-linea bg-tarjeta">
              {[
                { etiqueta: "Cámara", detalle: "Sacale una foto a la factura o al ticket", ref: camaraRef, icono: "camara" },
                { etiqueta: "Fotos", detalle: "Elegí de la galería (hasta 8)", ref: galeriaRef, icono: "fotos" },
                { etiqueta: "Archivos", detalle: "Un PDF de la factura o una lista", ref: archivosRef, icono: "archivo" },
              ].map((o) => (
                <button
                  key={o.etiqueta}
                  type="button"
                  onClick={() => {
                    setMasAbierto(false);
                    o.ref.current?.click();
                  }}
                  className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors hover:bg-papel"
                >
                  <Icono cual={o.icono} />
                  <span>
                    <span className="block text-[0.95rem] text-tinta">{o.etiqueta}</span>
                    <span className="block text-xs text-tinta-suave">{o.detalle}</span>
                  </span>
                </button>
              ))}
            </div>
          </Hoja>

          <Hoja abierta={modeloAbierto} titulo="Modelo y esfuerzo" onCerrar={() => setModeloAbierto(false)}>
            <div className="space-y-4">
              <div className="divide-y divide-linea overflow-hidden rounded-2xl border border-linea bg-tarjeta">
                {MODELOS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void elegir(m.id, undefined)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-papel"
                  >
                    <span>
                      <span className="block text-[0.95rem] text-tinta">{m.nombre}</span>
                      <span className="block text-xs text-tinta-suave">{m.detalle}</span>
                    </span>
                    {ajustes.modelo === m.id && <Tilde />}
                  </button>
                ))}
              </div>
              <div>
                <p className="mb-2 px-1 text-xs uppercase tracking-wide text-tinta-suave">Esfuerzo</p>
                <div className="grid grid-cols-3 gap-1 rounded-full bg-papel-hondo p-1">
                  {ESFUERZOS.map((e) => {
                    const activo = (ajustes.esfuerzo || "medium") === e.id;
                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => void elegir(undefined, e.id)}
                        className={
                          "rounded-full py-2 text-sm transition-colors " +
                          (activo ? "bg-tarjeta font-medium text-tinta shadow-sm" : "text-tinta-suave hover:text-tinta")
                        }
                      >
                        {e.nombre}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 px-1 text-xs text-tinta-suave">
                  Si está trabajando, el cambio se aplica cuando termine lo que está haciendo.
                </p>
              </div>
            </div>
          </Hoja>
        </div>
      )}
    </div>
  );
}

/**
 * La pregunta con botones del asistente (AskUserQuestion). Una sola pregunta de
 * una opción se contesta con un toque; con varias preguntas o «marcá las que
 * quieras» se eligen y se manda. Escribir en la caja también contesta: va como
 * respuesta libre.
 */
function PanelPregunta({
  pregunta,
  onContestar,
}: {
  pregunta: PreguntaPendiente;
  onContestar: (elegidas: number[][], textos: (string | null)[]) => Promise<boolean>;
}) {
  const [elegidas, setElegidas] = useState<number[][]>(() => pregunta.preguntas.map(() => []));
  const [mandando, setMandando] = useState(false);
  const directa = pregunta.preguntas.length === 1 && !pregunta.preguntas[0].varias;

  async function mandar(lista: number[][]) {
    setMandando(true);
    const ok = await onContestar(lista, lista.map(() => null));
    if (!ok) setMandando(false);
  }

  function tocar(q: number, i: number) {
    if (mandando) return;
    if (directa) return void mandar([[i]]);
    setElegidas((prev) =>
      prev.map((l, n) => {
        if (n !== q) return l;
        if (!pregunta.preguntas[q].varias) return [i];
        return l.includes(i) ? l.filter((x) => x !== i) : [...l, i];
      }),
    );
  }

  const completa = elegidas.every((l) => l.length > 0);

  return (
    <div className="mb-2.5 space-y-2.5">
      {pregunta.preguntas.map((q, n) => (
        <div key={n}>
          {pregunta.preguntas.length > 1 && (
            <p className="mb-1 text-xs font-medium text-tinta-suave">{q.encabezado || q.pregunta}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {q.opciones.map((o, i) => {
              const marcada = elegidas[n]?.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  disabled={mandando}
                  title={o.detalle || undefined}
                  onClick={() => tocar(n, i)}
                  className={
                    "rounded-full px-3.5 py-2 text-sm shadow-sm transition-all active:scale-[0.97] disabled:opacity-50 " +
                    ((directa && i === 0) || marcada
                      ? "bg-acento font-medium text-white hover:bg-marca"
                      : "border border-linea-fuerte bg-tarjeta text-tinta hover:border-acento hover:text-acento")
                  }
                >
                  {o.texto}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!directa && (
        <button
          type="button"
          disabled={!completa || mandando}
          onClick={() => void mandar(elegidas)}
          className="rounded-full bg-tinta px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {mandando ? "Mandando…" : "Mandar"}
        </button>
      )}
    </div>
  );
}
