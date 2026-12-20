"use client";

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
  { nombre: "Mercado Pago", paquete: "com.mercadopago.wallet", esquema: "mercadopago://" },
  { nombre: "Naranja X", paquete: "com.tarjetanaranja.ncuenta" },
  { nombre: "Santander", paquete: "ar.com.santander.rio.mbanking" },
  { nombre: "Cuenta DNI", paquete: "ar.com.bancoprovincia.CuentaDNI" },
  { nombre: "BNA+ (Nación)", paquete: "ar.com.bna.digital" },
  { nombre: "MODO", paquete: "com.playdigital.modo" },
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
      <div className={`overflow-hidden rounded-[28px] ${vidrio}`}>
        {APPS.map((app, i) => (
          <button
            key={app.paquete}
            type="button"
            onClick={() => abrir(app)}
            className={`flex h-14 w-full items-center justify-between px-5 text-[16px] font-medium transition active:bg-white/10 ${
              i > 0 ? "border-t border-white/10" : ""
            }`}
          >
            {app.nombre}
            <span aria-hidden className="text-[20px] text-white/35">›</span>
          </button>
        ))}
      </div>
    </div>
  );
}
