"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { escribirAlAsistente, frenarElAsistente } from "@/app/acciones";
import Markdown from "@/components/asistente/Markdown";
import { useDictado } from "@/components/asistente/useDictado";
import {
  armarCharla,
  botonesFinales,
  type Bloque,
  type Boton,
  type Evento,
  type Mensaje,
  type Paso,
} from "@/lib/charla";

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

function Avatar({ chico = false }: { chico?: boolean }) {
  const lado = chico ? 28 : 40;
  return (
    <span
      className={
        "flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-marca ring-2 ring-tarjeta " +
        (chico ? "h-7 w-7" : "h-10 w-10")
      }
    >
      <Image src="/oso.png" alt="" width={lado} height={lado} className="h-[78%] w-[78%] object-contain" />
    </span>
  );
}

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
    <div className="flex items-start gap-2.5">
      <Avatar chico />
      <div className="min-w-0 max-w-[min(42rem,100%)] flex-1 pt-0.5">
        <Pasos pasos={m.pasos} vivo={vivo && !m.terminado} />
        {contenido.length > 0 ? (
          <div className="space-y-3 text-[0.95rem] text-tinta">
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
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-acento px-4 py-2.5 text-[0.95rem] text-white shadow-sm">
          {texto}
        </div>
      )}
      <p className="text-[0.7rem] text-tinta-suave/80">{enviando ? "Enviando…" : cuando(ts)}</p>
    </div>
  );
}

/* ── El chat ────────────────────────────────────────────────────────────── */

export default function Chat({ configurado }: { configurado: boolean }) {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [conexion, setConexion] = useState<Conexion>("conectando");
  const [trabajandoRemoto, setTrabajandoRemoto] = useState(false);
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frenando, setFrenando] = useState(false);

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
        const q = new URLSearchParams({ desde: String(siguiente.current), epoca: epoca.current });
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
        setError(e instanceof Error ? e.message : "Se cortó la conexión con el asistente");
      }
      if (ctrl.signal.aborted || mia !== vuelta.current) return;
      // Dormido: no hace falta insistir; se reengancha al escribirle o en un rato.
      await new Promise((ok) => setTimeout(ok, durmio ? 20_000 : espera));
      espera = Math.min(espera * 2, 15_000);
    }
  }, []);

  useEffect(() => {
    if (!configurado) return;
    // Se engancha apenas se monta (en un callback: el stream es un sistema externo que va avisando)
    const arranque = setTimeout(() => void seguir(), 0);
    return () => {
      clearTimeout(arranque);
      corte.current?.abort();
    };
  }, [configurado, seguir]);

  // Si estás abajo de todo, la charla te sigue; si subiste a leer, no te mueve.
  useEffect(() => {
    const alScrollear = () => {
      pegado.current = window.innerHeight + window.scrollY >= document.body.scrollHeight - 160;
    };
    window.addEventListener("scroll", alScrollear, { passive: true });
    return () => window.removeEventListener("scroll", alScrollear);
  }, []);
  useEffect(() => {
    // Al fondo de la PÁGINA, no del último mensaje: la caja de escribir es sticky y taparía el final.
    if (pegado.current) window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [charla, pendiente, botones.length]);

  // La caja de texto crece con lo que escribís (hasta un tope).
  useEffect(() => {
    const c = cajaRef.current;
    if (!c) return;
    c.style.height = "auto";
    c.style.height = Math.min(c.scrollHeight, 180) + "px";
  }, [texto]);

  useEffect(() => () => fotos.forEach((f) => URL.revokeObjectURL(f.vista)), [fotos]);

  async function sumarFotos(lista: FileList | null) {
    if (!lista?.length) return;
    const nuevas = await Promise.all(
      Array.from(lista)
        .slice(0, 8 - fotos.length)
        .map(async (f) => {
          const a = await achicar(f);
          return { id: Math.random().toString(36).slice(2), archivo: a, vista: URL.createObjectURL(a) };
        }),
    );
    setFotos((prev) => [...prev, ...nuevas].slice(0, 8));
  }

  async function enviar(contenido?: string) {
    const mensaje = (contenido ?? texto).trim();
    if ((!mensaje && !fotos.length) || pendiente) return;
    const form = new FormData();
    form.set("texto", mensaje);
    for (const f of fotos) form.append("fotos", f.archivo, f.archivo.name);
    setPendiente({ texto: mensaje, vistas: fotos.map((f) => f.vista) });
    setError(null);
    pegado.current = true;
    if (contenido === undefined) setTexto("");
    const enviadas = fotos;
    setFotos([]);
    const r = await escribirAlAsistente(form);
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
    const r = await frenarElAsistente();
    setFrenando(false);
    if (!r.ok) setError(r.error);
  }

  function alTeclear(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // En la compu, Enter manda y Shift+Enter baja de línea. En el celular, Enter baja: se manda con el botón.
    const tactil = window.matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !tactil && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar();
    }
  }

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

  const vacio = configurado && conexion !== "conectando" && !charla.length && !pendiente;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col">
      {/* Cabecera: quién es y cómo está */}
      <div className="sticky top-14 z-20 -mx-4 mb-4 flex items-center gap-3 border-b border-linea bg-papel/95 px-4 py-3 backdrop-blur escritorio:top-0 sm:-mx-6 sm:px-6">
        <Avatar />
        <div className="min-w-0 flex-1">
          <h1 className="text-base leading-tight text-tinta">Asistente</h1>
          <p className="flex items-center gap-1.5 text-xs text-tinta-suave">
            <span
              className={
                "inline-block h-2 w-2 rounded-full " +
                (trabajando
                  ? "grabando bg-acento"
                  : conexion === "sin-conexion" || !configurado
                    ? "bg-tinta-suave/50"
                    : "bg-pago")
              }
              aria-hidden="true"
            />
            {estadoTexto}
          </p>
        </div>
        {trabajando && conexion === "en-vivo" && (
          <button
            type="button"
            onClick={frenar}
            disabled={frenando}
            className="flex items-center gap-1.5 rounded-full border border-linea-fuerte bg-tarjeta px-3 py-1.5 text-sm text-tinta transition-colors hover:border-deuda hover:text-deuda disabled:opacity-60"
          >
            <span className="block h-2.5 w-2.5 rounded-sm bg-current" aria-hidden="true" />
            {frenando ? "Frenando…" : "Frenar"}
          </button>
        )}
      </div>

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
            <Avatar />
            <p className="mt-3 text-lg font-semibold text-tinta">¿En qué te doy una mano?</p>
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
            <Avatar chico />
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

      {/* Abajo: los botones del siguiente paso y la caja para escribir */}
      {configurado && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-linea/70 bg-papel/95 px-4 pb-3 pt-3 backdrop-blur sm:-mx-6 sm:px-6">
          {botones.length > 0 && (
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
            </p>
          )}

          <div className="rounded-3xl border border-linea-fuerte bg-tarjeta shadow-lg focus-within:border-acento">
            {fotos.length > 0 && (
              <div className="flex gap-2 overflow-x-auto px-3 pt-3">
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
            <div className="flex items-end gap-1 p-1.5">
              <button
                type="button"
                aria-label="Sacar una foto"
                onClick={() => camaraRef.current?.click()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-tinta-suave transition-colors hover:bg-papel-hondo hover:text-tinta"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" strokeLinejoin="round" />
                  <circle cx="12" cy="12.5" r="3.4" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Elegir fotos"
                onClick={() => galeriaRef.current?.click()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-tinta-suave transition-colors hover:bg-papel-hondo hover:text-tinta"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
                  <circle cx="9" cy="10" r="1.6" />
                  <path d="M20.5 15.5l-5-5-9 9" strokeLinejoin="round" />
                </svg>
              </button>
              <input ref={camaraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void sumarFotos(e.target.files); e.target.value = ""; }} />
              <input ref={galeriaRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { void sumarFotos(e.target.files); e.target.value = ""; }} />
              <textarea
                ref={cajaRef}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={alTeclear}
                rows={1}
                placeholder={dictado.estado === "grabando" ? "Te escucho…" : fotos.length ? "Contale qué es (opcional)" : "Escribile o dictale…"}
                aria-label="Mensaje para el asistente"
                className="max-h-44 min-h-10 flex-1 resize-none bg-transparent px-2 py-2.5 text-[0.95rem] text-tinta outline-none placeholder:text-tinta-suave/70"
              />
              {dictado.estado === "grabando" ? (
                <button
                  type="button"
                  onClick={dictado.parar}
                  aria-label="Terminar de dictar"
                  className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-deuda px-3.5 text-sm text-white shadow-sm"
                >
                  <span className="grabando block h-2.5 w-2.5 rounded-sm bg-white" aria-hidden="true" />
                  <span className="cifra">{Math.floor(dictado.segundos / 60)}:{String(dictado.segundos % 60).padStart(2, "0")}</span>
                </button>
              ) : dictado.estado === "escribiendo" ? (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-papel-hondo text-tinta-suave" aria-label="Pasando a texto">
                  <Girando className="h-4 w-4" />
                </span>
              ) : !texto.trim() && !fotos.length && !pendiente ? (
                <button
                  type="button"
                  onClick={() => void dictado.arrancar()}
                  aria-label="Dictar"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-acento text-white shadow-sm transition-all hover:bg-marca active:scale-95"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                    <rect x="9" y="2.5" width="6" height="11" rx="3" />
                    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void enviar()}
                  disabled={(!texto.trim() && !fotos.length) || Boolean(pendiente)}
                  aria-label="Mandar"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-acento text-white shadow-sm transition-all hover:bg-marca active:scale-95 disabled:bg-linea-fuerte disabled:shadow-none"
                >
                  {pendiente ? (
                    <Girando className="h-4 w-4" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
