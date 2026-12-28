"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarCobroNoVenta } from "@/app/acciones";

/**
 * Marca un cobro de Mercado Pago como «no es venta» (una suscripción de
 * AppGenda, plata de un socio, un reintegro): deja de preguntarse y no se
 * factura. Pide un segundo toque.
 */
export default function BotonNoVenta({ mpId, motivo, etiqueta = "No es venta" }: { mpId: string; motivo: string; etiqueta?: string }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cargando, empezar] = useTransition();

  if (error) return <span className="text-xs text-deuda">{error}</span>;
  if (!confirmando) {
    return (
      <button type="button" onClick={() => setConfirmando(true)} className="whitespace-nowrap text-xs text-tinta-suave underline underline-offset-4">
        {etiqueta}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2 whitespace-nowrap text-xs">
      <button
        type="button"
        disabled={cargando}
        onClick={() =>
          empezar(async () => {
            const r = await marcarCobroNoVenta(mpId, motivo);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
        className="font-medium text-pago underline underline-offset-4"
      >
        {cargando ? "Marcando…" : "Sí, marcar"}
      </button>
      <button type="button" onClick={() => setConfirmando(false)} className="text-tinta-suave">
        No
      </button>
    </span>
  );
}
