"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Aviso from "@/components/ui/Aviso";
import Boton from "@/components/ui/Boton";

const TRAMO_MS = 60_000;
const CUADRO_CADA_MS = 125; // 8 cuadros por segundo, sacados a ritmo fijo
const SUBIDAS_EN_VUELO = 3; // si la red no da, se saltean cuadros en vez de hacer cola
const MAX_PENDIENTES = 20; // ~20 minutos en memoria si no hay red

type Pendiente = { inicio: number; blob: Blob };

function formatoSoportado(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const f of ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]) {
    if (MediaRecorder.isTypeSupported(f)) return f;
  }
  return "";
}

/**
 * El transmisor de la cámara: corre en la compu del mostrador. Sube cuadros
 * seguidos (el «en vivo») y graba tramos de un minuto, cada uno un archivo
 * completo y reproducible por sí solo (un recorder nuevo por minuto, sin
 * `timeslice`). Si una subida falla, el tramo espera en memoria al próximo intento.
 */
export default function Transmisor() {
  const [activo, setActivo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subidos, setSubidos] = useState(0);
  const [enCola, setEnCola] = useState(0);
  const [ultimoErrorSubida, setUltimoErrorSubida] = useState<string | null>(null);
  const [resolucion, setResolucion] = useState<string | null>(null);
  // null = todavía no se sabe; false = sin micrófono (graba sólo imagen).
  const [microfono, setMicrofono] = useState<string | false | null>(null);
  const [nivel, setNivel] = useState(0);
  const audioRef = useRef<AudioContext | null>(null);
  const [pantallaFija, setPantallaFija] = useState<boolean | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activoRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const colaRef = useRef<Pendiente[]>([]);
  const subiendoRef = useRef(false);
  const timersRef = useRef<{ tramo?: ReturnType<typeof setTimeout> }>({});
  const siguienteTramoRef = useRef<() => void>(() => {});
  const wakeRef = useRef<WakeLockSentinel | null>(null);

  const subirCola = useCallback(async () => {
    if (subiendoRef.current) return;
    subiendoRef.current = true;
    try {
      while (colaRef.current.length > 0) {
        const t = colaRef.current[0];
        let ok = false;
        for (let intento = 0; intento < 3 && !ok; intento++) {
          try {
            const r = await fetch(`/api/camara/tramo?inicio=${t.inicio}`, {
              method: "POST",
              headers: { "content-type": t.blob.type || "video/webm" },
              body: t.blob,
            });
            if (r.ok) ok = true;
            else if (r.status === 401) throw new Error("Se cerró la sesión: entrá de nuevo con el PIN.");
            else if (r.status === 413 || r.status === 400) {
              // Este tramo no lo va a aceptar nunca: se descarta, no se reintenta.
              ok = true;
              setUltimoErrorSubida(`El servidor rechazó un tramo (${r.status}).`);
              break;
            } else throw new Error(`El servidor contestó ${r.status}.`);
          } catch (e) {
            setUltimoErrorSubida(e instanceof Error ? e.message : "No se pudo subir.");
            await new Promise((res) => setTimeout(res, 1500 * (intento + 1)));
          }
        }
        if (!ok) break; // queda en memoria para el próximo intento
        colaRef.current.shift();
        setSubidos((n) => n + 1);
        setUltimoErrorSubida(null);
        setEnCola(colaRef.current.length);
      }
    } finally {
      subiendoRef.current = false;
      setEnCola(colaRef.current.length);
    }
  }, []);

  const empezarTramo = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || !activoRef.current) return;
    const formato = formatoSoportado();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, formato ? { mimeType: formato, videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 64_000 } : undefined);
    } catch {
      setError("Este navegador no sabe grabar video.");
      return;
    }
    const partes: Blob[] = [];
    const inicio = Date.now();
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) partes.push(e.data);
    };
    rec.onstop = () => {
      // Menos de 3 s no vale la pena (típico de un «parar» recién arrancado).
      if (partes.length > 0 && Date.now() - inicio > 3000) {
        colaRef.current.push({ inicio, blob: new Blob(partes, { type: rec.mimeType || formato || "video/webm" }) });
        if (colaRef.current.length > MAX_PENDIENTES) colaRef.current.shift();
        setEnCola(colaRef.current.length);
        void subirCola();
      }
      if (activoRef.current) siguienteTramoRef.current();
    };
    rec.start();
    recorderRef.current = rec;
    timersRef.current.tramo = setTimeout(() => {
      if (rec.state !== "inactive") rec.stop();
    }, TRAMO_MS);
  }, [subirCola]);

  useEffect(() => {
    siguienteTramoRef.current = empezarTramo;
  }, [empezarTramo]);

  /**
   * Los cuadros se sacan a ritmo fijo y se suben en paralelo (hasta 3 a la vez),
   * cada uno con la hora en que se sacó: el visor los reproduce con esa hora y
   * así salen parejos aunque la subida tarde distinto cada vez.
   */
  const enVueloRef = useRef(0);
  const mandarCuadro = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || enVueloRef.current >= SUBIDAS_EN_VUELO) return;
    const capturado = Date.now();
    const ancho = Math.min(640, video.videoWidth);
    const alto = Math.round((video.videoHeight * ancho) / video.videoWidth);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    lienzo.getContext("2d")?.drawImage(video, 0, 0, ancho, alto);
    enVueloRef.current++;
    try {
      const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", 0.5));
      if (!blob) return;
      await fetch("/api/camara/cuadro", {
        method: "POST",
        headers: { "content-type": "image/jpeg", "x-capturado": String(capturado) },
        body: blob,
      }).catch(() => {});
    } finally {
      enVueloRef.current--;
    }
  }, []);

  const bucleDeCuadros = useCallback(async () => {
    while (activoRef.current) {
      void mandarCuadro();
      await new Promise((res) => setTimeout(res, CUADRO_CADA_MS));
    }
  }, [mandarCuadro]);

  const pedirPantalla = useCallback(async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeRef.current = await navigator.wakeLock.request("screen");
        setPantallaFija(true);
      } else setPantallaFija(false);
    } catch {
      setPantallaFija(false);
    }
  }, []);

  const parar = useCallback(() => {
    activoRef.current = false;
    clearTimeout(timersRef.current.tramo);
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop(); // su onstop encola lo que alcanzó a grabar
    streamRef.current?.getTracks().forEach((t) => t.stop());
    void audioRef.current?.close().catch(() => {});
    audioRef.current = null;
    setNivel(0);
    streamRef.current = null;
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
    setActivo(false);
  }, []);

  const arrancar = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Este navegador no deja usar la cámara. Hace falta abrir la app con https.");
      return;
    }
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15, max: 15 } };
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch (e) {
        // Sin micrófono (o sin permiso) igual se transmite la imagen.
        if (e instanceof DOMException && (e.name === "NotFoundError" || e.name === "NotAllowedError")) {
          stream = await navigator.mediaDevices.getUserMedia({ video });
        } else throw e;
      }
      streamRef.current = stream;
      activoRef.current = true;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      // El micrófono se muestra con su nombre y un medidor: sin eso no hay
      // forma de saber, mirando la pantalla, si el audio se está grabando.
      const pista = stream.getAudioTracks()[0];
      setMicrofono(pista ? pista.label || "micrófono" : false);
      if (pista) {
        try {
          const ctx = new AudioContext();
          const analizador = ctx.createAnalyser();
          analizador.fftSize = 512;
          ctx.createMediaStreamSource(new MediaStream([pista])).connect(analizador);
          audioRef.current = ctx;
          const muestras = new Uint8Array(analizador.fftSize);
          const medir = () => {
            if (audioRef.current !== ctx) return;
            analizador.getByteTimeDomainData(muestras);
            let pico = 0;
            for (const m of muestras) pico = Math.max(pico, Math.abs(m - 128));
            setNivel(Math.min(100, Math.round((pico / 128) * 200)));
            setTimeout(medir, 120);
          };
          medir();
        } catch {
          // Sin medidor igual se graba: el medidor es sólo para ver.
        }
      }
      const ajustes = stream.getVideoTracks()[0]?.getSettings();
      if (ajustes?.width && ajustes?.height) {
        setResolucion(`${ajustes.width}×${ajustes.height}${ajustes.frameRate ? ` a ${Math.round(ajustes.frameRate)} fps` : ""}`);
      }
      setActivo(true);
      void pedirPantalla();
      void bucleDeCuadros();
      empezarTramo();
      void subirCola();
    } catch (e) {
      const nombre = e instanceof DOMException ? e.name : "";
      setError(
        nombre === "NotAllowedError"
          ? "El navegador no tiene permiso para usar la cámara. Tocá el candado de la barra de direcciones y permitila."
          : nombre === "NotFoundError"
            ? "No se encontró ninguna cámara conectada a esta compu."
            : nombre === "NotReadableError"
              ? "La cámara está siendo usada por otro programa."
              : "No se pudo abrir la cámara.",
      );
    }
  }, [empezarTramo, bucleDeCuadros, pedirPantalla, subirCola]);

  useEffect(() => {
    // Al volver a la pestaña el sistema suelta el wake lock: se pide de nuevo.
    const alVolver = () => {
      if (document.visibilityState === "visible" && activoRef.current) void pedirPantalla();
    };
    document.addEventListener("visibilitychange", alVolver);
    // Reintento periódico de lo que quedó sin subir.
    const reintento = setInterval(() => void subirCola(), 30_000);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      clearInterval(reintento);
      parar();
    };
  }, [parar, pedirPantalla, subirCola]);

  return (
    <div className="space-y-3">
      <div className="max-w-2xl overflow-hidden rounded-superficie border border-linea bg-black">
        <video ref={videoRef} muted playsInline className="aspect-video w-full bg-black object-contain" />
      </div>

      {activo && microfono === false && (
        <Aviso tono="error">
          Sin micrófono: está grabando sólo la imagen. Fijate que la compu tenga micrófono y que el navegador tenga permiso (el candadito al lado de la dirección).
        </Aviso>
      )}
      {activo && microfono && (
        <div className="flex max-w-2xl items-center gap-3 text-sm">
          <span className="shrink-0">🎙️ {microfono}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-linea" aria-label="Nivel del micrófono">
            <div className="h-full rounded-full bg-acento transition-[width] duration-100" style={{ width: `${nivel}%` }} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {activo ? (
          <Boton variante="peligro" tamano="grande" onClick={parar}>
            Parar transmisión
          </Boton>
        ) : (
          <Boton variante="principal" tamano="grande" onClick={() => void arrancar()}>
            Transmitir
          </Boton>
        )}
        <p className="flex items-center gap-2 text-sm">
          <span
            aria-hidden
            className={"h-2.5 w-2.5 rounded-full " + (activo ? "animate-pulse bg-deuda" : "bg-linea-fuerte")}
          />
          {activo ? "Transmitiendo" : "Detenida"}
          {activo && resolucion && <span className="text-tinta-suave">· cámara a {resolucion}</span>}
        </p>
      </div>

      {error && <Aviso tono="error">{error}</Aviso>}
      {activo && pantallaFija === false && (
        <Aviso tono="atencion">
          Este navegador no puede mantener la pantalla prendida: desactivá el apagado de pantalla de la compu.
        </Aviso>
      )}
      {ultimoErrorSubida && <Aviso tono="atencion">No se pudo subir: {ultimoErrorSubida} Se va a reintentar.</Aviso>}

      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-superficie border border-linea bg-tarjeta p-3">
          <dt className="text-xs text-tinta-suave">Tramos subidos</dt>
          <dd className="cifra text-lg">{subidos}</dd>
        </div>
        <div className="rounded-superficie border border-linea bg-tarjeta p-3">
          <dt className="text-xs text-tinta-suave">Esperando subir</dt>
          <dd className="cifra text-lg">{enCola}</dd>
        </div>
      </dl>
      <p className="text-xs text-tinta-suave">
        Graba un archivo por minuto y manda 8 cuadros por segundo para el en vivo (sin sonido; el audio queda en las grabaciones). Si se recarga la página, hay
        que tocar «Transmitir» de nuevo (el navegador no deja arrancar la cámara solo).
      </p>
    </div>
  );
}
