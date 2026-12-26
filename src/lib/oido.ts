import { despuesDelLlamado, quedoColgado } from "./claudio";

/**
 * El oído y la boca de Claudio: escucha hasta que lo nombran, hace «pim»,
 * espera a que la persona TERMINE de hablar y contesta en voz alta.
 *
 * Con Chrome/Edge usa el reconocimiento del navegador, que escucha de corrido
 * (el audio lo procesa Google/Microsoft: por eso arranca apagado y se prende a
 * mano). Donde no existe —la app instalada en el iPhone— no puede quedarse
 * escuchando: se toca el botón, graba hasta que hay silencio y lo pasa a texto
 * el transcriptor nuestro.
 *
 * Es una clase y no un hook porque su vida no es la de un render: el micrófono
 * se reinicia solo cada tanto y los tiempos son de la charla, no de React.
 */

export type EstadoOido = "apagado" | "esperando" | "oyendo" | "pensando" | "hablando";

type Resultado = { isFinal: boolean; 0: { transcript: string } };
type EventoVoz = { resultIndex: number; results: { length: number; [i: number]: Resultado } };
type Reconocedor = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: ((e: EventoVoz) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

/** Silencio que cuenta como «terminó de hablar». */
const SILENCIO = 1600;
/** Si quedó en el aire («un speed y…») se le da más tiempo. */
const SILENCIO_COLGADO = 3200;
/** Cuánto se espera a que arranque a hablar. */
const SIN_ARRANCAR = 8000;
/** Tope de un turno: con ruido de fondo el silencio puede no llegar nunca. */
const TOPE_TURNO = 25_000;

function claseReconocedor(): (new () => Reconocedor) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  // La app instalada en el iPhone expone la clase pero no anda.
  const instalada = (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (instalada) return null;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => Reconocedor) | null;
}

/** ¿puede quedarse escuchando hasta que lo nombren? (la compu; en el celu, no) */
export function puedeEsperarLlamado(): boolean {
  // Por el sistema y no por el puntero: una compu con pantalla táctil también sirve.
  return !!claseReconocedor() && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
}
export function hayMicrofono(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export type Oyente = {
  alEstado(e: EstadoOido): void;
  /** lo que va entendiendo, para mostrarlo mientras se habla */
  alParcial(texto: string): void;
  /** el turno terminó; `null` = no dijo nada */
  alTurno(texto: string | null): void;
  alError(mensaje: string): void;
};

export class Oido {
  private rec: Reconocedor | null = null;
  private encendido = false;
  private modo: "llamado" | "turno" | "mudo" = "mudo";
  private porLlamado = false;
  /** lo oído en este turno antes de que el navegador reiniciara la sesión */
  private previo = "";
  private desde = 0;
  private texto = "";
  private silencio: ReturnType<typeof setTimeout> | undefined;
  private tope: ReturnType<typeof setTimeout> | undefined;
  private rearme: ReturnType<typeof setTimeout> | undefined;
  private fallas = 0;
  private audio: AudioContext | null = null;
  private soltarLlave: (() => void) | null = null;
  private cortarGrabacion: (() => void) | null = null;
  private vuelta = 0;
  private hablando = false;

  constructor(private o: Oyente) {}

  /* ── prender y apagar ── */

  /** Queda escuchando hasta que lo nombren. Una sola pestaña a la vez. */
  async encender(): Promise<boolean> {
    if (this.encendido) return true;
    if (!(await this.tomarLlave())) {
      this.o.alError("Claudio ya está escuchando en otra pestaña.");
      return false;
    }
    this.encendido = true;
    this.fallas = 0;
    this.esperarLlamado();
    return true;
  }

  apagar() {
    this.encendido = false;
    this.vuelta++;
    this.modo = "mudo";
    this.limpiarRelojes();
    clearTimeout(this.rearme);
    this.cortar();
    this.cortarGrabacion?.();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    this.soltarLlave?.();
    this.soltarLlave = null;
    this.o.alEstado("apagado");
  }

  /** Dos pestañas abiertas anotarían la venta dos veces: el navegador da una sola llave. */
  private async tomarLlave(): Promise<boolean> {
    if (!navigator.locks) return true;
    return new Promise((ok) => {
      void navigator.locks.request("claudio-voz", { ifAvailable: true }, (llave) => {
        if (!llave) return void ok(false);
        ok(true);
        return new Promise<void>((soltar) => (this.soltarLlave = soltar));
      });
    });
  }

  /** Los navegadores no dejan sonar nada hasta que alguien toca algo: llamar desde un toque. */
  despertarAudio() {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === "suspended") void this.audio.resume();
    } catch {
      // Sin sonido igual se ve en pantalla que está escuchando.
    }
  }

  /* ── turnos ── */

  /** Vuelve a esperar que lo nombren, o se queda quieto si no está prendido. */
  esperarLlamado() {
    this.limpiarRelojes();
    if (!this.encendido) {
      this.modo = "mudo";
      this.cortar();
      this.o.alEstado("apagado");
      return;
    }
    this.modo = "llamado";
    this.previo = this.texto = "";
    this.o.alEstado("esperando");
    this.reiniciar(80);
  }

  /** Le toca a la persona: «pim» y escucha hasta que termine. */
  escucharTurno() {
    this.limpiarRelojes();
    this.pim();
    this.previo = this.texto = "";
    this.porLlamado = false;
    this.o.alParcial("");
    if (!claseReconocedor()) return void this.grabarTurno();
    this.modo = "turno";
    this.o.alEstado("oyendo");
    // Un respiro para que el «pim» no entre por el micrófono.
    this.reiniciar(140);
    this.armarSilencio(SIN_ARRANCAR);
    this.tope = setTimeout(() => this.cerrarTurno(), TOPE_TURNO);
  }

  /** ¿está escuchando hasta que lo nombren? */
  get prendido(): boolean {
    return this.encendido;
  }

  /** ¿está en medio de un turno o hablando? */
  get ocupado(): boolean {
    return this.modo === "turno" || this.hablando || this.cortarGrabacion !== null;
  }

  /** Corta lo que esté haciendo (contestaron con un botón). */
  callar() {
    this.vuelta++;
    this.modo = "mudo";
    this.limpiarRelojes();
    clearTimeout(this.rearme);
    this.cortar();
    this.cortarGrabacion?.();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }

  /** Tocaron «listo»: no espera el silencio. */
  terminarTurno() {
    if (this.cortarGrabacion) this.cortarGrabacion();
    else if (this.modo === "turno") this.cerrarTurno();
  }

  private cerrarTurno() {
    if (this.modo !== "turno") return;
    this.modo = "mudo";
    this.limpiarRelojes();
    this.cortar();
    this.o.alEstado("pensando");
    this.o.alTurno(this.texto.trim() || null);
  }

  private limpiarRelojes() {
    clearTimeout(this.silencio);
    clearTimeout(this.tope);
  }
  private armarSilencio(ms: number) {
    clearTimeout(this.silencio);
    this.silencio = setTimeout(() => this.cerrarTurno(), ms);
  }

  /* ── reconocimiento del navegador ── */

  private cortar() {
    const r = this.rec;
    this.rec = null;
    if (!r) return;
    r.onresult = r.onerror = r.onend = null;
    try {
      r.abort();
    } catch {}
  }

  private reiniciar(ms: number) {
    clearTimeout(this.rearme);
    this.cortar();
    this.rearme = setTimeout(() => this.arrancar(), ms);
  }

  private arrancar() {
    const Clase = claseReconocedor();
    if (!Clase || this.modo === "mudo") return;
    const r = new Clase();
    r.lang = "es-AR";
    r.continuous = true;
    r.interimResults = true;
    this.desde = 0;
    r.onresult = (e) => {
      if (this.rec !== r) return;
      this.fallas = 0;
      this.alOir(e);
    };
    r.onerror = (e) => {
      if (this.rec !== r) return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") {
        this.o.alError(
          e.error === "audio-capture"
            ? "No encontré ningún micrófono."
            : "El navegador bloqueó el micrófono. Dale permiso en el candado de la barra de direcciones.",
        );
        this.apagar();
      } else if (e.error !== "no-speech" && e.error !== "aborted") {
        this.fallas++;
        if (this.fallas === 4) this.o.alError("No estoy pudiendo escuchar. Fijate la conexión a internet.");
      }
    };
    // Chrome corta solo cada tanto (silencio largo, un minuto): se vuelve a abrir.
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      if (this.modo === "mudo") return;
      if (this.modo === "turno") this.previo = this.texto;
      this.rearme = setTimeout(() => this.arrancar(), Math.min(10_000, 200 * 2 ** this.fallas));
    };
    this.rec = r;
    try {
      r.start();
    } catch {
      this.fallas++;
      this.rec = null;
      this.rearme = setTimeout(() => this.arrancar(), 600);
    }
  }

  private alOir(e: EventoVoz) {
    const unir = (i: number) => {
      let t = "";
      for (; i < e.results.length; i++) t += " " + e.results[i][0].transcript;
      return t.trim();
    };
    if (this.modo === "llamado") {
      // Sólo lo último: lo que se habló antes de nombrarlo no es para él.
      const inicio = Math.max(0, e.results.length - 2);
      const resto = despuesDelLlamado(unir(inicio));
      if (resto === null) return;
      this.modo = "turno";
      this.porLlamado = true;
      this.desde = inicio;
      this.previo = "";
      this.texto = "";
      this.pim();
      this.o.alEstado("oyendo");
      this.tope = setTimeout(() => this.cerrarTurno(), TOPE_TURNO);
    }
    if (this.modo !== "turno") return;
    const crudo = unir(this.desde);
    const nuevo = this.porLlamado && !this.previo ? (despuesDelLlamado(crudo) ?? crudo) : crudo;
    const texto = [this.previo, nuevo].filter(Boolean).join(" ").trim();
    if (texto === this.texto && this.silencio) {
      // Mismo texto: sigue corriendo el reloj del silencio.
      if (texto) return;
    }
    this.texto = texto;
    this.o.alParcial(texto);
    this.armarSilencio(!texto ? SIN_ARRANCAR / 2 : quedoColgado(texto) ? SILENCIO_COLGADO : SILENCIO);
  }

  /* ── grabar un turno donde no hay reconocimiento (iPhone) ── */

  private async grabarTurno() {
    const mia = ++this.vuelta;
    this.modo = "mudo";
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      this.o.alError("No pude abrir el micrófono. Dale permiso en los ajustes del navegador.");
      return this.esperarLlamado();
    }
    const soltar = () => stream.getTracks().forEach((t) => t.stop());
    if (mia !== this.vuelta) return soltar();
    this.o.alEstado("oyendo");
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const g = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const trozos: Blob[] = [];
    g.ondataavailable = (e) => void (e.data.size && trozos.push(e.data));

    // El volumen dice cuándo terminó: se mide contra el ruido de fondo del local.
    this.despertarAudio();
    const analizador = this.audio?.createAnalyser();
    const fuente = analizador && this.audio ? this.audio.createMediaStreamSource(stream) : null;
    if (analizador) fuente?.connect(analizador);
    const datos = new Uint8Array(analizador?.fftSize ?? 0);
    const inicio = Date.now();
    let piso = 0.02;
    let hablo = 0;
    let ultimaVoz = 0;
    const reloj = setInterval(() => {
      const ahora = Date.now();
      if (analizador) {
        analizador.getByteTimeDomainData(datos);
        let suma = 0;
        for (const d of datos) suma += ((d - 128) / 128) ** 2;
        const nivel = Math.sqrt(suma / datos.length);
        if (nivel > Math.max(0.025, piso * 2.2)) {
          hablo++;
          ultimaVoz = ahora;
        } else piso = piso * 0.95 + nivel * 0.05;
      }
      const listo = hablo >= 3 && ahora - ultimaVoz > SILENCIO;
      if (listo || ahora - inicio > TOPE_TURNO || (hablo < 3 && ahora - inicio > SIN_ARRANCAR)) this.cortarGrabacion?.();
    }, 60);
    this.cortarGrabacion = () => {
      this.cortarGrabacion = null;
      clearInterval(reloj);
      if (g.state !== "inactive") g.stop();
    };
    g.onstop = async () => {
      clearInterval(reloj);
      fuente?.disconnect();
      soltar();
      if (mia !== this.vuelta) return;
      this.o.alEstado("pensando");
      const blob = new Blob(trozos, { type: mime || "audio/webm" });
      if ((analizador && hablo < 3) || blob.size < 1200) return this.o.alTurno(null);
      try {
        const cuerpo = new FormData();
        cuerpo.append("audio", new File([blob], `claudio.${mime.includes("mp4") ? "m4a" : "webm"}`, { type: blob.type }));
        const r = await fetch("/api/asistente/dictado", { method: "POST", body: cuerpo });
        const d = (await r.json()) as { texto?: string; error?: string };
        if (mia !== this.vuelta) return;
        if (!r.ok) this.o.alError(d.error ?? "No pude pasar el audio a texto.");
        const texto = (d.texto ?? "").trim();
        this.o.alParcial(texto);
        // En el celu se toca el botón, pero igual lo pueden nombrar.
        this.o.alTurno((despuesDelLlamado(texto) ?? texto) || null);
      } catch {
        if (mia !== this.vuelta) return;
        this.o.alError("No pude mandar el audio. Fijate la conexión.");
        this.o.alTurno(null);
      }
    };
    g.start();
  }

  /* ── hablar ── */

  /** Lo dice en voz alta y avisa cuando termina. Mientras habla no escucha: se oiría a sí mismo. */
  decir(texto: string): Promise<void> {
    this.modo = "mudo";
    this.limpiarRelojes();
    clearTimeout(this.rearme);
    this.cortar();
    this.o.alEstado("hablando");
    if (typeof speechSynthesis === "undefined") return Promise.resolve();
    this.hablando = true;
    return new Promise((listo) => {
      const frase = new SpeechSynthesisUtterance(texto);
      const voz = mejorVoz();
      if (voz) frase.voice = voz;
      frase.lang = voz?.lang ?? "es-AR";
      frase.rate = 1.08;
      let hecho = false;
      const fin = () => {
        if (hecho) return;
        hecho = true;
        clearTimeout(red);
        this.hablando = false;
        listo();
      };
      frase.onend = fin;
      frase.onerror = fin;
      // Chrome a veces no avisa que terminó: ninguna frase tarda más que esto.
      const red = setTimeout(fin, 2500 + texto.length * 95);
      speechSynthesis.cancel();
      speechSynthesis.speak(frase);
    });
  }

  /** «Pim»: dos notas cortas que suben. */
  pim() {
    this.tocar([[880, 0], [1320, 0.09]]);
  }
  /** «Plim»: quedó anotado. */
  plim() {
    this.tocar([[784, 0], [1047, 0.08], [1568, 0.16]]);
  }
  private tocar(notas: [number, number][]) {
    this.despertarAudio();
    const a = this.audio;
    if (!a || a.state !== "running") return;
    for (const [hz, en] of notas) {
      const o = a.createOscillator();
      const v = a.createGain();
      const t = a.currentTime + en;
      o.type = "sine";
      o.frequency.value = hz;
      v.gain.setValueAtTime(0, t);
      v.gain.linearRampToValueAtTime(0.28, t + 0.008);
      v.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(v).connect(a.destination);
      o.start(t);
      o.stop(t + 0.24);
    }
  }
}

/** La voz más nuestra que tenga el aparato: argentina, después latina, después la que haya. */
function mejorVoz(): SpeechSynthesisVoice | null {
  const voces = speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang));
  const puntos = (v: SpeechSynthesisVoice) => {
    const l = v.lang.replace("_", "-").toLowerCase();
    return (
      (l === "es-ar" ? 60 : l === "es-uy" ? 50 : l === "es-419" || l === "es-us" || l === "es-mx" ? 30 : 0) +
      (/natural|online|premium|enhanced|mejorada/i.test(v.name) ? 15 : 0) +
      (/tomas|diego|jorge|carlos|juan|pablo|raul/i.test(v.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ? 8 : 0) +
      (/google/i.test(v.name) ? 5 : 0)
    );
  };
  return voces.sort((a, b) => puntos(b) - puntos(a))[0] ?? null;
}
