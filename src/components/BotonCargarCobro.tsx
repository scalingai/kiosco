"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cargarVentaDesdeCobro } from "@/app/acciones";

/**
 * Pasa un cobro de Mercado Pago sin venta a una venta suelta. Pide un segundo
 * toque: cambia el número del día.
 */
export default function BotonCargarCobro({ mpId }: { mpId: string }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cargando, empezar] = useTransition();

  if (error) return <span className="text-xs text-deuda">{error}</span>;

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="whitespace-nowrap text-xs text-tinta underline underline-offset-4"
      >
        Cargar como venta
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
            const r = await cargarVentaDesdeCobro(mpId);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
        className="font-medium text-pago underline underline-offset-4"
      >
        {cargando ? "Cargando…" : "Sí, cargar"}
      </button>
      <button type="button" onClick={() => setConfirmando(false)} className="text-tinta-suave">
        No
      </button>
    </span>
  );
}
