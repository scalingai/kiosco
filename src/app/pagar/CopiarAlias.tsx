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
export default function CopiarAlias({ alias }: { alias: string }) {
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

  const vidrio =
    "border border-white/15 bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-2xl";

  return (
    <div className="mt-10 flex w-full flex-col gap-4">
      <button
        type="button"
        onClick={soloCopiar}
        className={`group w-full rounded-[28px] px-6 py-6 text-left transition active:scale-[0.98] ${vidrio}`}
      >
        <span className="block text-[12px] font-medium uppercase tracking-[0.18em] text-white/45">Alias</span>
        <span id="alias" className="mt-1 block select-all break-all text-[30px] font-semibold tracking-[-0.02em]">
          {alias}
        </span>
        <span className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-white px-4 py-3 text-center leading-snug text-[16px] font-semibold text-[#160303]">
          {aviso ?? "Copiar alias"}
        </span>
      </button>

      <p className="mt-6 px-1 text-[12px] font-medium uppercase tracking-[0.18em] text-white/40">
        O abrí tu app · copia el alias sola
      </p>
      <div className={`grid grid-cols-4 gap-x-2 gap-y-5 rounded-[28px] px-3 py-5 ${vidrio}`}>
        {APPS.map((app) => (
          <button
            key={app.paquete}
            type="button"
            onClick={() => abrir(app)}
            className="flex flex-col items-center gap-1.5 transition active:scale-95"
          >
            <Image
              src={`/pagar/apps/${app.icono}.webp`}
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 rounded-[16px] shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
            />
            <span className="w-full text-center text-[11px] font-medium leading-tight text-white/80">{app.nombre}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
