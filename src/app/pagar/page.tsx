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

export default function Pagar() {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#160303] text-white">
      {/* Luz de fondo: dos manchas desenfocadas, quietas (sin animación). */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[#c81e1e] opacity-50 blur-[110px]" />
        <div className="absolute -bottom-32 -right-20 h-[26rem] w-[26rem] rounded-full bg-[#f59e0b] opacity-25 blur-[120px]" />
      </div>

      <div className="relative mx-auto flex min-h-dvh max-w-sm flex-col px-6 pb-10 pt-14">
        <div className="flex items-center gap-3">
          <Image src="/logo.png" alt="" width={56} height={56} priority className="h-12 w-12 object-contain" />
          <span className="text-[15px] font-medium tracking-tight text-white/70">El Osito · Maxikiosco</span>
        </div>

        <h1 className="mt-12 text-[40px] font-semibold leading-[1.05] tracking-[-0.03em]">
          Transferí
          <br />
          <span className="text-white/45">en dos toques.</span>
        </h1>

        <CopiarAlias alias={ALIAS_COBRO} />

        <p className="mt-auto pt-10 text-center text-[13px] leading-relaxed text-white/40">
          ¿Tu banco no está? Abrí su app, elegí «Transferir» y pegá el alias.
          <br />
          Mostrá el comprobante en el mostrador.
        </p>
      </div>
    </main>
  );
}
