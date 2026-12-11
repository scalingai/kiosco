"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VivoSuave from "@/components/VivoSuave";
import Aviso from "@/components/ui/Aviso";

type Tramo = { archivo: string; hora: string; bytes: number };
type Destacado = { archivo: string; hora: string; titulo: string; motivo: string; tipo: string; segundo?: number };
type Analisis = { resumen: string | null; destacados: Destacado[] };

const ROTULO_TIPO: Record<string, string> = {
  venta_sin_cargar: "Venta sin cargar",
  faltante: "Faltante",
  proveedor: "Proveedor",
  precio: "Precio",
  problema: "Problema",
  otro: "Otro",
};

const hhmm = (ms: number) =>
  new Date(ms).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

const hoyAR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

/**
 * El visor de la cámara: arriba el en vivo (el stream MJPEG con colchón, VivoSuave),
 * abajo las grabaciones del día con una tira por hora.
 */
export default function VisorCamara() {
  /* ───── en vivo ───── */
  const [conexion, setConexion] = useState(0);
  // El stream se abre recién con la página ya armada: un <img> multipart nunca
  // termina de «cargar» y no tiene que retrasar nada del resto.
  const [abrirVivo, setAbrirVivo] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se abre después de hidratar
    setAbrirVivo(true);
  }, []);
  const [ultimoEn, setUltimoEn] = useState<number | null | undefined>(undefined);
  const [ahora, setAhora] = useState(() => Date.now());
  const sinSenalAntes = useRef(false);

  useEffect(() => {
    let vivo = true;
    const mirar = async () => {
      try {
        const r = await fetch("/api/camara/estado", { cache: "no-store" });
        if (!r.ok || !vivo) return;
        const d = (await r.json()) as { ultimoCuadroEn: number | null; ahora: number };
        setUltimoEn(d.ultimoCuadroEn);
        setAhora(d.ahora);
        const sin = d.ultimoCuadroEn === null || d.ahora - d.ultimoCuadroEn > 10_000;
        // Cuando vuelve la señal, el stream viejo quedó colgado: se abre uno nuevo.
        if (sinSenalAntes.current && !sin) setConexion((n) => n + 1);
        sinSenalAntes.current = sin;
      } catch {}
    };
    void mirar();
    const t = setInterval(mirar, 5000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);

  const sinSenal = ultimoEn !== undefined && (ultimoEn === null || ahora - ultimoEn > 10_000);

  /* ───── grabaciones ───── */
  const [dias, setDias] = useState<string[]>([]);
  const [dia, setDia] = useState(hoyAR);
  const [tramos, setTramos] = useState<Tramo[] | null>(null);
  const [actual, setActual] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // El análisis del día (lo escribe el asistente) y el segundo al que saltar al abrir un destacado.
  const [analisis, setAnalisis] = useState<Analisis | null>(null);
  const saltoA = useRef<number | null>(null);

  useEffect(() => {
    let vigente = true;
    fetch(`/api/camara/tramo?dia=${dia}&analisis=1`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Analisis) => vigente && setAnalisis(d))
      .catch(() => vigente && setAnalisis(null));
    return () => {
      vigente = false;
    };
  }, [dia]);

  const destacadosPorArchivo = useMemo(() => {
    const m = new Map<string, Destacado[]>();
    for (const d of analisis?.destacados ?? []) m.set(d.archivo, [...(m.get(d.archivo) ?? []), d]);
    return m;
  }, [analisis]);

  const abrirDestacado = (d: Destacado) => {
    saltoA.current = d.segundo ?? null;
    if (d.archivo === actual && videoRef.current && d.segundo != null) videoRef.current.currentTime = d.segundo;
    setActual(d.archivo);
    videoRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  // Lo que se dijo en el tramo que se mira: undefined = pidiéndolo, null = sin transcribir.
  const [dicho, setDicho] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!actual) return;
    let vigente = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se vuelve a pedir al cambiar de tramo
    setDicho(undefined);
    fetch(`/api/camara/tramo?dia=${dia}&archivo=${actual}&transcripcion=1`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { texto: string | null }) => vigente && setDicho(d.texto))
      .catch(() => vigente && setDicho(null));
    return () => {
      vigente = false;
    };
  }, [dia, actual]);

  useEffect(() => {
    fetch("/api/camara/tramo", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { dias: string[] }) => setDias(d.dias))
      .catch(() => {});
  }, []);

  const cargarDia = useCallback(async (d: string) => {
    setTramos(null);
    setActual(null);
    try {
      const r = await fetch(`/api/camara/tramo?dia=${d}`, { cache: "no-store" });
      const j = (await r.json()) as { tramos?: Tramo[] };
      setTramos(j.tramos ?? []);
    } catch {
      setTramos([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga de datos al cambiar el día
    void cargarDia(dia);
  }, [dia, cargarDia]);

  const porHora = useMemo(() => {
    const m = new Map<string, Tramo[]>();
    for (const t of tramos ?? []) {
      const h = t.archivo.slice(0, 2);
      m.set(h, [...(m.get(h) ?? []), t]);
    }
    return [...m.entries()];
  }, [tramos]);

  const siguiente = () => {
    const lista = tramos ?? [];
    const i = lista.findIndex((t) => t.archivo === actual);
    if (i >= 0 && i < lista.length - 1) setActual(lista[i + 1].archivo);
  };

  const opcionesDia = useMemo(() => [...new Set([hoyAR(), ...dias])].sort().reverse(), [dias]);

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="relative max-w-2xl overflow-hidden rounded-superficie border border-linea bg-black">
          {/* Con 2 s de colchón, para que no se vea a los saltos (VivoSuave). */}
          <VivoSuave
            key={conexion}
            abierto={abrirVivo}
            onCorte={() => setTimeout(() => setConexion((n) => n + 1), 2000)}
          />
          {!sinSenal && ultimoEn && (
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
              <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-deuda" />
              En vivo
            </span>
          )}
        </div>
        {sinSenal && (
          <Aviso tono="atencion">
            {ultimoEn ? `Sin señal desde ${hhmm(ultimoEn)}.` : "Sin señal: el transmisor todavía no mandó nada."} Fijate
            que la compu del mostrador tenga abierto el transmisor.
          </Aviso>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg leading-none">Grabaciones</h2>
          <select
            value={dia}
            onChange={(e) => setDia(e.target.value)}
            aria-label="Día"
            className="min-h-control-m rounded-control border border-linea bg-tarjeta px-3 text-sm"
          >
            {opcionesDia.map((d) => (
              <option key={d} value={d}>
                {d === hoyAR() ? `Hoy · ${d}` : d}
              </option>
            ))}
          </select>
        </div>

        {analisis && (analisis.resumen || analisis.destacados.length > 0) && (
          <div className="space-y-2 rounded-superficie border border-linea bg-tarjeta p-3">
            {analisis.resumen && <p className="text-sm">{analisis.resumen}</p>}
            {analisis.destacados.length > 0 && (
              <ul className="space-y-1.5">
                {analisis.destacados.map((d) => (
                  <li key={`${d.archivo}/${d.titulo}`}>
                    <button
                      type="button"
                      onClick={() => abrirDestacado(d)}
                      className="min-h-control-m w-full rounded-control bg-papel-hondo px-3 py-1.5 text-left text-sm transition-colors hover:bg-acento-tenue"
                    >
                      <span className="cifra mr-2 text-xs text-acento">
                        {d.hora.slice(0, 5)}
                        {d.segundo != null ? ` +${d.segundo}s` : ""}
                      </span>
                      <span className="mr-2 rounded-full bg-acento-tenue px-2 py-0.5 text-xs text-acento">
                        {ROTULO_TIPO[d.tipo] ?? d.tipo}
                      </span>
                      <span className="font-medium">{d.titulo}</span>
                      {d.motivo && <span className="mt-0.5 block text-xs text-tinta-suave">{d.motivo}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {actual && (
          <video
            ref={videoRef}
            key={`${dia}/${actual}`}
            src={`/api/camara/tramo?dia=${dia}&archivo=${actual}`}
            controls
            autoPlay
            playsInline
            onEnded={siguiente}
            onLoadedMetadata={(e) => {
              if (saltoA.current != null) e.currentTarget.currentTime = saltoA.current;
              saltoA.current = null;
            }}
            className="aspect-video w-full max-w-2xl rounded-superficie border border-linea bg-black"
          />
        )}
        {actual && dicho !== undefined && (
          <p className="max-w-2xl text-sm text-tinta-suave">
            {dicho === null ? "Sin transcribir todavía." : dicho === "" ? "No se escucha nada en este tramo." : dicho}
          </p>
        )}

        {tramos === null ? (
          <p className="text-sm text-tinta-suave">Cargando…</p>
        ) : porHora.length === 0 ? (
          <Aviso>No hay grabaciones de este día.</Aviso>
        ) : (
          <ul className="space-y-2">
            {porHora.map(([hora, lista]) => (
              <li key={hora} className="rounded-superficie border border-linea bg-tarjeta p-2.5">
                <p className="cifra mb-1.5 text-xs text-tinta-suave">{hora}:00</p>
                <div className="flex flex-wrap gap-1">
                  {lista.map((t) => (
                    <button
                      key={t.archivo}
                      type="button"
                      onClick={() => setActual(t.archivo)}
                      aria-label={`Reproducir ${t.hora}`}
                      aria-pressed={t.archivo === actual}
                      className={
                        "cifra min-h-control-c rounded-control px-2 text-xs transition-colors " +
                        (t.archivo === actual
                          ? "bg-acento text-white"
                          : "bg-papel-hondo text-tinta hover:bg-acento-tenue hover:text-acento")
                      }
                    >
                      {t.hora.slice(0, 5)}
                      {destacadosPorArchivo.has(t.archivo) && (
                        <span aria-label="Destacado" className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-deuda align-middle" />
                      )}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={() => void cargarDia(dia)} className="text-sm text-acento hover:underline">
          Actualizar grabaciones
        </button>
      </section>
    </div>
  );
}
