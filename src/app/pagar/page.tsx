import type { Metadata, Viewport } from "next";
import Image from "next/image";
import CopiarAlias from "./CopiarAlias";

export const metadata: Metadata = {
  title: "Pagale a El Osito",
  description: "Copiá el alias y transferí desde tu app.",
};

export const viewport: Viewport = { themeColor: "#2a0606" };

/**
 * La página del QR del mostrador (2026-12-20, pedido de Agus): el cliente la
 * abre escaneando el cartel, copia el alias con un toque y salta a su app.
 * Es PÚBLICA a propósito (está fuera del portón en `middleware.ts`) y por eso
 * no lee la base ni nada del panel: el alias es lo único que muestra, y el
 * alias ya está impreso en el cartel. No le agregues montos, ventas ni datos
 * del negocio.
 *
 * Estética: minimal «vidrio» (Agus pidió premium tipo iOS 26): fondo oscuro
 * con dos manchas de luz del rojo de la marca, y tarjetas translúcidas con
 * desenfoque. El color fuerte queda para una sola cosa: el botón de copiar.
 */
const ALIAS_COBRO = "elosito.kiosco";
/** A nombre de quién está la cuenta: lo que el cliente ve al confirmar la transferencia (pedido de Agus, 20/12). */
const TITULAR = "Agustín Ignacio Pugliese";

export default function Pagar() {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#160303] text-white">
      {/* Luz de fondo: dos manchas desenfocadas, quietas (sin animación). */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[#c81e1e] opacity-50 blur-[110px]" />
        <div className="absolute -bottom-32 -right-20 h-[26rem] w-[26rem] rounded-full bg-[#f59e0b] opacity-25 blur-[120px]" />
      </div>

      <div className="relative mx-auto flex min-h-dvh max-w-sm flex-col px-6 pb-8 pt-10">
        <header className="flex justify-center">
          <Image src="/logo.png" alt="El Osito Maxikiosco" width={160} height={160} priority className="h-28 w-28 object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.45)]" />
        </header>

        <CopiarAlias alias={ALIAS_COBRO} titular={TITULAR} />

        <p className="mt-6 text-center text-[13px] leading-relaxed text-white/45">
          ¿Tu banco no está? Abrí su app, elegí «Transferir» y pegá el alias.
        </p>

        <footer className="mt-auto pt-12 text-center">
          <div className="mx-auto mb-5 h-px w-16 bg-white/15" />
          <p className="flex items-center justify-center gap-2 text-[13px] font-medium text-white/70">
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            Transferencia directa a El Osito
          </p>
          <p className="mx-auto mt-2 max-w-[18rem] text-[12px] leading-relaxed text-white/40">
            Esta página no te pide datos ni claves. Antes de confirmar, chequeá que el alias sea{" "}
            <span className="font-semibold text-white/60">{ALIAS_COBRO}</span> y la cuenta, de{" "}
            <span className="font-semibold text-white/60">{TITULAR}</span>.
          </p>
          <p className="mt-5 text-[11px] uppercase tracking-[0.2em] text-white/25">
            El Osito Maxikiosco · Villa Ballester
          </p>
        </footer>
      </div>
    </main>
  );
}
