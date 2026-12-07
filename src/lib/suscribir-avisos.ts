"use client";

import { activarAvisos } from "@/app/acciones";

/**
 * Lo que hace falta en el navegador para anotar ESTE aparato a nombre de un
 * socio. Lo usan la ventanita que aparece sola (`PedirAvisos`) y el recuadro
 * de la solapa Tareas (`ActivarAvisos`).
 */

export const CLAVE_QUIEN = "osito_avisos_quien";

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

export function avisosSoportados(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function suscripcionActual(): Promise<PushSubscription | null> {
  const registro = await navigator.serviceWorker.getRegistration();
  return (await registro?.pushManager.getSubscription()) ?? null;
}

/**
 * Pide el permiso y anota el aparato. Tiene que llamarse desde un toque: en
 * iPhone el permiso sólo se puede pedir así. Devuelve el endpoint, o tira con
 * un mensaje para mostrar.
 */
export async function suscribir(llave: string, quien: "p" | "d"): Promise<string> {
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") {
    throw new Error(
      permiso === "denied"
        ? "Los avisos quedaron bloqueados. Se habilitan en los ajustes del teléfono."
        : "No se dio el permiso.",
    );
  }
  const registro =
    (await navigator.serviceWorker.getRegistration()) ??
    (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  let sub = await registro.pushManager.getSubscription();
  // Una suscripción hecha con otra llave no sirve: se rehace.
  if (sub) {
    const actual = sub.options.applicationServerKey;
    const nueva = aBytes(llave);
    const igual =
      actual &&
      actual.byteLength === nueva.byteLength &&
      new Uint8Array(actual).every((b, i) => b === nueva[i]);
    if (!igual) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await registro.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: aBytes(llave),
  });
  const r = await activarAvisos(quien, JSON.parse(JSON.stringify(sub)), nombreDelAparato());
  if (!r.ok) throw new Error(r.error);
  localStorage.setItem(CLAVE_QUIEN, quien);
  return sub.endpoint;
}
