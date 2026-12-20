"use client";

import { useState } from "react";

/** El alias en grande, el botón de copiar y el salto a la app de Mercado Pago. */
export default function CopiarAlias({ alias }: { alias: string }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(alias);
    } catch {
      // Sin permiso de portapapeles (algunos navegadores dentro de apps): se
      // selecciona el texto para que lo copien a mano.
      const nodo = document.getElementById("alias");
      if (nodo) window.getSelection()?.selectAllChildren(nodo);
      return;
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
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
        onClick={copiar}
        className="h-14 w-full rounded-full bg-amber-300 text-lg font-bold text-[#5a0b0b] active:scale-[0.98]"
      >
        {copiado ? "¡Copiado! Ahora pegalo en tu app" : "Copiar alias"}
      </button>
      <a
        href="mercadopago://"
        onClick={() => void navigator.clipboard?.writeText(alias).catch(() => {})}
        className="flex h-14 w-full items-center justify-center rounded-full border-2 border-white text-lg font-semibold"
      >
        Abrir Mercado Pago
      </a>
    </div>
  );
}
