"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  anularCompraDelDia,
  anularGastoDelDia,
  anularVentaDelDia,
} from "@/app/acciones";

type Que = "venta" | "gasto" | "compra";

const ANULAR = {
  venta: anularVentaDelDia,
  gasto: anularGastoDelDia,
  compra: anularCompraDelDia,
} as const;

/**
 * Igual que en el fiado: anular no borra la fila, le pone fecha de baja y deja
 * de sumar. Pide confirmación porque cambia el número del día.
 */
export default function BotonAnularFila({
  que,
  id,
  grande = false,
  onListo,
}: {
  que: Que;
  id: string;
  /** botón con borde rojo, para adentro de una hoja (el detalle de la venta) */
  grande?: boolean;
  /** después de anular: cerrar la hoja, por ejemplo */
  onListo?: () => void;
}) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className={
          grande
            ? "min-h-control-m rounded-full border border-deuda/40 px-4 text-sm font-medium text-deuda transition-colors hover:bg-deuda/10"
            : "text-xs text-tinta-suave underline underline-offset-4"
        }
      >
        {grande ? `Anular ${que}` : "Anular"}
      </button>
    );
  }

  return (
    <span className={"flex items-center gap-2 " + (grande ? "text-sm" : "text-xs")}>
      {error ? <span className="text-deuda">{error}</span> : <span>¿Seguro?</span>}
      <button
        type="button"
        disabled={pendiente}
        onClick={() =>
          empezar(async () => {
            const resultado = await ANULAR[que](id);
            if (!resultado.ok) {
              setError(resultado.error);
              return;
            }
            setConfirmando(false);
            router.refresh();
            onListo?.();
          })
        }
        className="rounded-full bg-deuda px-2.5 py-1 font-medium text-white disabled:opacity-45"
      >
        Sí
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirmando(false);
          setError(null);
        }}
        className="rounded-full border border-linea px-2.5 py-1"
      >
        No
      </button>
    </span>
  );
}
