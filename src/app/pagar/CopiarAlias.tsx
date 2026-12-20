"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * Las apps con las que se suele transferir. `paquete` es el id de Google Play:
 * en Android se abre la app por ese id (y si no la tiene, Chrome lo manda a
 * Play Store). En iPhone no hay forma pública de abrir la app de un banco
 * desde una página: el botón copia el alias y le dice que abra su app. Sólo
 * Mercado Pago publica un esquema (`mercadopago://`) que anda en los dos.
 * Los ids se confirmaron en Google Play Argentina el 20/12/2026.
 */
const APPS = [
  { nombre: "Mercado Pago", icono: "mercadopago", paquete: "com.mercadopago.wallet", esquema: "mercadopago://" },
  { nombre: "Naranja X", icono: "naranjax", paquete: "com.tarjetanaranja.ncuenta" },
  { nombre: "Ualá", icono: "uala", paquete: "ar.com.bancar.uala" },
  { nombre: "Lemon", icono: "lemon", paquete: "com.applemoncash" },
  { nombre: "Brubank", icono: "brubank", paquete: "com.brubank" },
  { nombre: "Personal Pay", icono: "personalpay", paquete: "ar.com.personalpay" },
  { nombre: "Prex", icono: "prex", paquete: "air.PrexArgentina" },
  { nombre: "MODO", icono: "modo", paquete: "com.playdigital.modo" },
  { nombre: "Cuenta DNI", icono: "cuentadni", paquete: "ar.com.bancoprovincia.CuentaDNI" },
  { nombre: "BNA+", icono: "bna", paquete: "ar.com.bna.digital" },
  { nombre: "Santander", icono: "santander", paquete: "ar.com.santander.rio.mbanking" },
  { nombre: "Galicia", icono: "galicia", paquete: "com.mosync.app_Banco_Galicia" },
  { nombre: "BBVA", icono: "bbva", paquete: "com.bbva.nxt_argentina" },
  { nombre: "Macro", icono: "macro", paquete: "com.macro.banco.ar" },
] as const;

type App = (typeof APPS)[number];

function urlParaAbrir(app: App): string | null {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) {
    const tienda = encodeURIComponent(`https://play.google.com/store/apps/details?id=${app.paquete}`);
    return `intent://#Intent;package=${app.paquete};S.browser_fallback_url=${tienda};end`;
  }
  return "esquema" in app ? app.esquema : null;
}

/** El alias en grande, el botón de copiar y el salto a la app con la que paga. */
export default function CopiarAlias({ alias, titular }: { alias: string; titular: string }) {
  const [aviso, setAviso] = useState<string | null>(null);

  async function copiar(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(alias);
      return true;
    } catch {
      // Sin permiso de portapapeles (algunos navegadores dentro de apps): se
      // selecciona el texto para que lo copien a mano.
      const nodo = document.getElementById("alias");
      if (nodo) window.getSelection()?.selectAllChildren(nodo);
      return false;
    }
  }

  async function soloCopiar() {
    setAviso((await copiar()) ? "¡Copiado! Ahora pegalo en tu app" : "Mantené apretado el alias para copiarlo");
  }

  async function abrir(app: App) {
    const copiado = await copiar();
    const url = urlParaAbrir(app);
    setAviso(
      url
        ? `${copiado ? "Alias copiado. " : ""}Abriendo ${app.nombre}…`
        : `${copiado ? "Alias copiado. " : ""}Abrí ${app.nombre}, tocá «Transferir» y pegalo.`,
    );
    if (url) window.location.assign(url);
  }

  // «Liquid glass»: vidrio translúcido con desenfoque fuerte, borde de luz
  // arriba y un brillo en diagonal. Todo CSS, sin imágenes.
  const vidrio =
    "relative overflow-hidden border border-white/20 bg-white/[0.08] backdrop-blur-2xl backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_-1px_0_rgba(255,255,255,0.06),0_10px_40px_rgba(0,0,0,0.4)] before:pointer-events-none before:absolute before:inset-0 before:bg-[linear-gradient(135deg,rgba(255,255,255,0.18)_0%,rgba(255,255,255,0.03)_40%,transparent_60%)]";

  return (
    <div className="mt-10 flex w-full flex-col gap-4">
      <button
        type="button"
        onClick={soloCopiar}
        className={`w-full rounded-[32px] px-6 py-7 text-center transition active:scale-[0.98] ${vidrio}`}
      >
        <span className="relative block text-[12px] font-medium uppercase tracking-[0.18em] text-white/50">Alias</span>
        <span id="alias" className="relative mt-1 block select-all break-all text-[32px] font-semibold tracking-[-0.02em]">
          {alias}
        </span>
        <span className="relative mt-2 block text-[13px] text-white/55">
          A nombre de <span className="font-semibold text-white/85">{titular}</span>
        </span>
        <span className="relative mt-5 flex min-h-12 w-full items-center justify-center rounded-full bg-white px-4 py-3 text-center text-[16px] font-semibold leading-snug text-[#160303]">
          {aviso ?? "Copiar alias"}
        </span>
      </button>

      <p className="mt-6 text-center text-[12px] font-medium uppercase tracking-[0.18em] text-white/40">
        O abrí tu app · copia el alias sola
      </p>
      <div className="grid grid-cols-2 gap-3">
        {APPS.map((app) => (
          <button
            key={app.paquete}
            type="button"
            onClick={() => abrir(app)}
            className={`flex aspect-square flex-col items-center justify-center gap-3 rounded-[28px] p-3 transition active:scale-95 ${vidrio}`}
          >
            <Image
              src={`/pagar/apps/${app.icono}.webp`}
              alt=""
              width={64}
              height={64}
              className="relative h-16 w-16 rounded-[18px] shadow-[0_6px_18px_rgba(0,0,0,0.4)]"
            />
            <span className="relative text-center text-[15px] font-medium leading-tight">{app.nombre}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
