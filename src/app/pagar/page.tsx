import type { Metadata } from "next";
import Image from "next/image";
import { COLOR_MARCA } from "@/components/Lava";
import CopiarAlias from "./CopiarAlias";

export const metadata: Metadata = {
  title: "Pagale a El Osito",
  description: "Copiá el alias y transferí desde tu app.",
};

/**
 * La página del QR del mostrador (2026-12-20, pedido de Agus): el cliente la
 * abre escaneando el cartel, copia el alias con un toque y salta a Mercado
 * Pago. Es PÚBLICA a propósito (está fuera del portón en `middleware.ts`) y
 * por eso no lee la base ni nada del panel: el alias es lo único que muestra,
 * y el alias ya está impreso en el cartel. No le agregues montos, ventas ni
 * datos del negocio.
 */
const ALIAS_COBRO = "elosito.kiosco";

export default function Pagar() {
  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center px-6 py-10 text-white"
      style={{ backgroundColor: COLOR_MARCA }}
    >
      <Image
        src="/logo.png"
        alt="El Osito Maxikiosco"
        width={220}
        height={220}
        priority
        className="h-44 w-44 object-contain"
      />
      <h1 className="mt-6 text-center font-display text-3xl font-semibold tracking-tight">
        Transferile a El Osito
      </h1>
      <p className="mt-2 text-center text-base text-white/80">
        Copiá el alias, pegalo en tu app y listo.
      </p>
      <CopiarAlias alias={ALIAS_COBRO} />
      <p className="mt-8 max-w-xs text-center text-sm text-white/70">
        Si pagás desde un banco, abrí su app, elegí «Transferir» y pegá el alias.
        Mostrá el comprobante en el mostrador.
      </p>
    </main>
  );
}
