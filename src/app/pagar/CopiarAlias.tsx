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

  return (
    <div className="mt-8 flex w-full max-w-sm flex-col items-center gap-4">
      <div className="w-full rounded-superficie bg-white px-5 py-5 text-center text-tinta">
        <span className="block text-xs font-semibold uppercase tracking-wider text-tinta-suave">
          Alias
        </span>
        <span id="alias" className="mt-1 block select-all break-all text-3xl font-bold tracking-tight">
          {alias}
        </span>
      </div>
      <button
        type="button"
        onClick={soloCopiar}
        className="h-14 w-full rounded-full bg-amber-300 text-lg font-bold text-[#5a0b0b] active:scale-[0.98]"
      >
        Copiar alias
      </button>
      {aviso && (
        <p role="status" className="text-center text-base font-semibold text-amber-200">
          {aviso}
        </p>
      )}
      <p className="mt-2 text-sm font-semibold uppercase tracking-wider text-white/70">
        O abrí tu app (copia el alias sola)
      </p>
      <div className="grid w-full grid-cols-2 gap-3">
        {APPS.map((app) => (
          <button
            key={app.paquete}
            type="button"
            onClick={() => abrir(app)}
            className="flex h-14 items-center justify-center rounded-full border-2 border-white px-3 text-base font-semibold active:scale-[0.98]"
          >
            {app.nombre}
          </button>
        ))}
      </div>
    </div>
  );
}
