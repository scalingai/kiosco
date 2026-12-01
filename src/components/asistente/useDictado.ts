"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Grabar y pasar a texto con Whisper (/api/asistente/dictado). El texto vuelve
 * por `alTexto` para que la persona lo vea antes de mandarlo.
 *
 * Los formatos y los mensajes de error son los que ya se aprendieron con el
 * micrófono del fiado: Safari no graba webm, y sin HTTPS el navegador ni
 * expone el micrófono.
 */

const FORMATOS = [
  { mime: "audio/webm;codecs=opus", extension: "webm" },
  { mime: "audio/webm", extension: "webm" },
  { mime: "audio/mp4", extension: "m4a" },
  { mime: "audio/ogg;codecs=opus", extension: "ogg" },
];

export type EstadoDictado = "quieto" | "grabando" | "escribiendo";

export function useDictado(alTexto: (texto: string) => void, alError: (e: string) => void) {
  const [estado, setEstado] = useState<EstadoDictado>("quieto");
  const [segundos, setSegundos] = useState(0);
  const grabador = useRef<MediaRecorder | null>(null);
  const trozos = useRef<Blob[]>([]);

  useEffect(() => {
    if (estado !== "grabando") return;
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [estado]);

  // Si se va de la pantalla grabando, se suelta el micrófono.
  useEffect(() => () => grabador.current?.stream.getTracks().forEach((t) => t.stop()), []);

  const arrancar = useCallback(async () => {
    if (typeof MediaRecorder === "undefined") {
      alError("Este navegador no puede grabar audio.");
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      alError("El micrófono sólo funciona con HTTPS.");
      return;
    }
    const formato = FORMATOS.find((f) => MediaRecorder.isTypeSupported(f.mime)) ?? { mime: "", extension: "webm" };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const g = new MediaRecorder(stream, formato.mime ? { mimeType: formato.mime } : undefined);
      trozos.current = [];
      g.ondataavailable = (e) => {
        if (e.data.size > 0) trozos.current.push(e.data);
      };
      g.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(trozos.current, { type: formato.mime || "audio/webm" });
        if (blob.size < 1200) {
          setEstado("quieto");
          alError("El audio salió muy corto. Tocá el micrófono, hablá, y tocalo de nuevo.");
          return;
        }
        setEstado("escribiendo");
        try {
          const cuerpo = new FormData();
          cuerpo.append("audio", new File([blob], `dictado.${formato.extension}`, { type: blob.type }));
          const r = await fetch("/api/asistente/dictado", { method: "POST", body: cuerpo });
          const d = (await r.json()) as { texto?: string; error?: string };
          if (!r.ok) alError(d.error ?? "No pude pasar el audio a texto.");
          else if (d.texto) alTexto(d.texto);
          else alError("No se escuchó nada.");
        } catch {
          alError("No pude mandar el audio. Fijate la conexión.");
        }
        setEstado("quieto");
      };
      grabador.current = g;
      g.start();
      setSegundos(0);
      setEstado("grabando");
    } catch (problema) {
      const nombre = problema instanceof Error ? problema.name : "";
      alError(
        nombre === "NotFoundError"
          ? "No encontré ningún micrófono."
          : nombre === "NotReadableError"
            ? "Otra app está usando el micrófono."
            : "El navegador bloqueó el micrófono. Dale permiso en el candado de la barra de direcciones.",
      );
    }
  }, [alTexto, alError]);

  const parar = useCallback(() => {
    grabador.current?.stop();
    grabador.current = null;
  }, []);

  return { estado, segundos, arrancar, parar };
}
