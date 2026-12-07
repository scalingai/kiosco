import { and, eq, isNull } from "drizzle-orm";
import webpush from "web-push";
import { getDb } from "@/db/client";
import { avisosLlaves, avisosSuscripciones } from "@/db/schema";
import { quienValido, type Quien } from "@/lib/asistente";

/**
 * Avisos al celular (Web Push) — Agus, 07/12.
 *
 * Las llaves VAPID son del SERVIDOR: con la privada se firma cada aviso y con
 * la pública el celular sabe que viene de nosotros. Las genera la app sola la
 * primera vez y las guarda en `avisos_llaves` (nadie las copia a mano). Si en
 * el entorno están `VAPID_PUBLICA` y `VAPID_PRIVADA`, mandan ésas. La privada
 * nunca sale del servidor.
 *
 * En iPhone sólo funciona con la app instalada en la pantalla de inicio
 * (iOS 16.4+). Desde Safari suelto el navegador ni ofrece el permiso.
 */

type Llaves = { publica: string; privada: string };
let llavesEnMemoria: Promise<Llaves> | null = null;

async function cargarLlaves(): Promise<Llaves> {
  const publica = process.env.VAPID_PUBLICA?.trim();
  const privada = process.env.VAPID_PRIVADA?.trim();
  if (publica && privada) return { publica, privada };

  const db = await getDb();
  const [hay] = await db.select().from(avisosLlaves).where(eq(avisosLlaves.id, 1));
  if (hay) return { publica: hay.publica, privada: hay.privada };

  const nuevas = webpush.generateVAPIDKeys();
  // Si dos procesos llegan a la vez, gana el primero y el otro lee ésa.
  await db
    .insert(avisosLlaves)
    .values({ id: 1, publica: nuevas.publicKey, privada: nuevas.privateKey })
    .onConflictDoNothing();
  const [guardadas] = await db.select().from(avisosLlaves).where(eq(avisosLlaves.id, 1));
  return { publica: guardadas.publica, privada: guardadas.privada };
}

async function llaves(): Promise<Llaves> {
  llavesEnMemoria ??= cargarLlaves().catch((e) => {
    llavesEnMemoria = null;
    throw e;
  });
  const l = await llavesEnMemoria;
  const contacto = process.env.VAPID_CONTACTO?.trim() || "mailto:avisos@elosito.com.ar";
  webpush.setVapidDetails(contacto, l.publica, l.privada);
  return l;
}

/** La llave pública, para que el navegador se suscriba. */
export async function llavePublica(): Promise<string> {
  return (await llaves()).publica;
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
  await llaves();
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
