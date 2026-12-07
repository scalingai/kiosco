"use client";

import { useEffect, useState } from "react";
import { activarAvisos, desactivarAvisos } from "@/app/acciones";
import Boton from "@/components/ui/Boton";
import Aviso from "@/components/ui/Aviso";

/** La llave pública VAPID viene en base64url; el navegador la quiere en bytes. */
function aBytes(base64: string): Uint8Array<ArrayBuffer> {
  const relleno = "=".repeat((4 - (base64.length % 4)) % 4);
  const crudo = atob((base64 + relleno).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(crudo.length));
  for (let i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i);
  return bytes;
}

function nombreDelAparato(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Otro";
}

type Estado =
  | { tipo: "cargando" }
  | { tipo: "sin-soporte"; ios: boolean }
  | { tipo: "bloqueado" }
  | { tipo: "apagado" }
  | { tipo: "activo"; quien: "p" | "d" | null; endpoint: string };

const CLAVE_QUIEN = "osito_avisos_quien";

/**
 * Activar los avisos en ESTE aparato, a nombre de P o de D. Como los dos
 * comparten el PIN, la app no sabe quién tiene el celular en la mano: lo dice
 * el que toca el botón. Lo que se recuerda en el aparato es sólo eso («p» o
 * «d»), para mostrarlo; la suscripción vive en el servidor.
 */
export default function ActivarAvisos({
  llave,
  aparatos,
}: {
  llave: string | null;
  aparatos: { p: number; d: number };
}) {
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setEstado({ tipo: "sin-soporte", ios });
        return;
      }
      if (Notification.permission === "denied") {
        setEstado({ tipo: "bloqueado" });
        return;
      }
      const registro = await navigator.serviceWorker.getRegistration();
      const sub = await registro?.pushManager.getSubscription();
      if (sub) {
        const q = localStorage.getItem(CLAVE_QUIEN);
        setEstado({ tipo: "activo", quien: q === "p" || q === "d" ? q : null, endpoint: sub.endpoint });
      } else setEstado({ tipo: "apagado" });
    })().catch(() => setEstado({ tipo: "apagado" }));
  }, []);

  async function activar(quien: "p" | "d") {
    if (!llave) return;
    setOcupado(true);
    setError(null);
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") {
        setEstado({ tipo: permiso === "denied" ? "bloqueado" : "apagado" });
        return;
      }
      const registro =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub =
        (await registro.pushManager.getSubscription()) ??
        (await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: aBytes(llave),
        }));
      const r = await activarAvisos(quien, JSON.parse(JSON.stringify(sub)), nombreDelAparato());
      if (!r.ok) throw new Error(r.error);
      localStorage.setItem(CLAVE_QUIEN, quien);
      setEstado({ tipo: "activo", quien, endpoint: sub.endpoint });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo activar");
    } finally {
      setOcupado(false);
    }
  }

  async function desactivar() {
    if (estado.tipo !== "activo") return;
    setOcupado(true);
    try {
      const registro = await navigator.serviceWorker.getRegistration();
      const sub = await registro?.pushManager.getSubscription();
      await sub?.unsubscribe();
      await desactivarAvisos(estado.endpoint);
      localStorage.removeItem(CLAVE_QUIEN);
      setEstado({ tipo: "apagado" });
    } finally {
      setOcupado(false);
    }
  }

  const resumen = `Con avisos: P en ${aparatos.p} ${aparatos.p === 1 ? "aparato" : "aparatos"}, D en ${aparatos.d}.`;

  return (
    <section className="space-y-2 rounded-xl border border-linea bg-tarjeta p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-medium">Avisos en este celular</h2>
          <p className="text-xs text-tinta-suave">{resumen}</p>
        </div>
        {!llave ? null : estado.tipo === "apagado" ? (
          <div className="flex gap-2">
            <Boton tamano="medio" cargando={ocupado} onClick={() => activar("p")}>
              Soy P
            </Boton>
            <Boton tamano="medio" variante="secundario" cargando={ocupado} onClick={() => activar("d")}>
              Soy D
            </Boton>
          </div>
        ) : estado.tipo === "activo" ? (
          <div className="flex items-center gap-2">
            <span className="text-sm">
              ✓ Activados{estado.quien ? ` para ${estado.quien.toUpperCase()}` : ""}
            </span>
            <Boton tamano="chico" variante="texto" cargando={ocupado} onClick={desactivar}>
              Apagar
            </Boton>
          </div>
        ) : null}
      </div>
      {!llave && (
        <Aviso tono="atencion">
          Los avisos todavía no están prendidos en el servidor: faltan las llaves (VAPID).
        </Aviso>
      )}
      {llave && estado.tipo === "sin-soporte" && (
        <Aviso tono="info">
          {estado.ios
            ? "En iPhone, los avisos andan sólo con la app instalada: Compartir → «Agregar a inicio», y abrila desde ese ícono."
            : "Este navegador no maneja avisos."}
        </Aviso>
      )}
      {estado.tipo === "bloqueado" && (
        <Aviso tono="atencion">
          Los avisos están bloqueados para esta app. Habilitalos en los ajustes del navegador o del teléfono.
        </Aviso>
      )}
      {estado.tipo === "activo" && !estado.quien && (
        <p className="text-xs text-tinta-suave">
          ¿Te llegan los de otro? Tocá Apagar y volvé a activarlos con tu letra.
        </p>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
    </section>
  );
}
