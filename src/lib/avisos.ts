import { and, eq, isNull } from "drizzle-orm";
import webpush from "web-push";
import { getDb } from "@/db/client";
import { avisosSuscripciones } from "@/db/schema";
import { quienValido, type Quien } from "@/lib/asistente";

/**
 * Avisos al celular (Web Push) — Agus, 07/12.
 *
 * Las llaves VAPID son del SERVIDOR y viven en variables de entorno:
 * `VAPID_PUBLICA`, `VAPID_PRIVADA` y `VAPID_CONTACTO` (un mailto: o https:).
 * La pública viaja al navegador (es pública de verdad: con ella el celular
 * sabe que el aviso viene de nosotros); la privada nunca sale de acá.
 * Sin las tres, los avisos están apagados y la app lo dice: no falla.
 *
 * En iPhone sólo funciona con la app instalada en la pantalla de inicio
 * (iOS 16.4+). Desde Safari suelto el navegador ni ofrece el permiso.
 */

export function llavePublica(): string | null {
  return process.env.VAPID_PUBLICA?.trim() || null;
}

let configurado: boolean | null = null;

function configurar(): boolean {
  if (configurado !== null) return configurado;
  const publica = llavePublica();
  const privada = process.env.VAPID_PRIVADA?.trim();
  const contacto = process.env.VAPID_CONTACTO?.trim() || "mailto:avisos@elosito.invalid";
  if (!publica || !privada) return (configurado = false);
  webpush.setVapidDetails(contacto, publica, privada);
  return (configurado = true);
}

export function avisosConfigurados(): boolean {
  return configurar();
}

export type SuscripcionDelNavegador = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

function suscripcionValida(s: unknown): SuscripcionDelNavegador {
  const x = s as SuscripcionDelNavegador | null;
  if (
    !x ||
    typeof x.endpoint !== "string" ||
    !/^https:\/\//.test(x.endpoint) ||
    typeof x.keys?.p256dh !== "string" ||
    typeof x.keys?.auth !== "string"
  ) {
    throw new Error("La suscripción del navegador vino incompleta");
  }
  return x;
}

/**
 * Anota este aparato a nombre de P o de D. Si el mismo navegador ya estaba
 * (mismo endpoint), se reasigna y se reactiva: pasa cuando alguien se equivocó
 * de botón y vuelve a tocar el bueno.
 */
export async function suscribir(quien: Quien, sub: unknown, aparato?: string | null) {
  const q = quienValido(quien);
  const s = suscripcionValida(sub);
  const db = await getDb();
  await db
    .insert(avisosSuscripciones)
    .values({
      quien: q,
      endpoint: s.endpoint,
      p256dh: s.keys.p256dh,
      auth: s.keys.auth,
      aparato: aparato?.trim().slice(0, 60) || null,
    })
    .onConflictDoUpdate({
      target: avisosSuscripciones.endpoint,
      set: {
        quien: q,
        p256dh: s.keys.p256dh,
        auth: s.keys.auth,
        aparato: aparato?.trim().slice(0, 60) || null,
        bajaEn: null,
      },
    });
}

export async function darDeBaja(endpoint: string) {
  const db = await getDb();
  await db
    .update(avisosSuscripciones)
    .set({ bajaEn: new Date() })
    .where(and(eq(avisosSuscripciones.endpoint, endpoint), isNull(avisosSuscripciones.bajaEn)));
}

/** Los aparatos activos, sin las llaves: para mostrar quién tiene avisos. */
export async function listarAparatos() {
  const db = await getDb();
  return db
    .select({
      quien: avisosSuscripciones.quien,
      aparato: avisosSuscripciones.aparato,
      creadoEn: avisosSuscripciones.creadoEn,
    })
    .from(avisosSuscripciones)
    .where(isNull(avisosSuscripciones.bajaEn));
}

export type AvisoAMandar = {
  titulo: string;
  texto: string;
  /** a dónde lleva tocar el aviso (ruta de la app) */
  url?: string;
  /** avisos con la misma etiqueta se reemplazan en vez de apilarse */
  etiqueta?: string;
};

/**
 * Manda un aviso a todos los aparatos de un socio. Devuelve a cuántos llegó
 * (aceptado por el servicio de push; que el teléfono lo muestre ya no depende
 * de nosotros). Un aparato que el navegador da por muerto queda dado de baja.
 */
export async function avisarA(quien: Quien, aviso: AvisoAMandar): Promise<number> {
  if (!configurar()) throw new Error("Los avisos están apagados: faltan las llaves VAPID en el servidor");
  const q = quienValido(quien);
  const db = await getDb();
  const subs = await db
    .select()
    .from(avisosSuscripciones)
    .where(and(eq(avisosSuscripciones.quien, q), isNull(avisosSuscripciones.bajaEn)));

  const cuerpo = JSON.stringify({
    titulo: aviso.titulo.slice(0, 80),
    texto: aviso.texto.slice(0, 240),
    url: aviso.url && aviso.url.startsWith("/") ? aviso.url : "/",
    etiqueta: aviso.etiqueta,
  });

  let llegaron = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        cuerpo,
        { TTL: 60 * 60 * 12, urgency: "high" },
      );
      llegaron++;
    } catch (error) {
      const codigo = (error as { statusCode?: number }).statusCode;
      if (codigo === 404 || codigo === 410) await darDeBaja(s.endpoint);
      else console.error("[avisos] no salió el aviso:", codigo ?? error);
    }
  }
  return llegaron;
}
