"use client";

import { useState, useTransition } from "react";
import { entrarComoEmpleado } from "@/app/(panel)/entrar/acciones";
import Boton from "@/components/ui/Boton";

/** En el portón, para los aparatos donde ya se puso el PIN alguna vez. */
export default function EntrarComoEmpleado({ texto }: { texto: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  return (
    <div className="mt-6 w-full max-w-[15rem] border-t border-linea pt-6 text-center">
      <Boton
        variante="secundario"
        disabled={pendiente}
        onClick={() =>
          empezar(async () => {
            const r = await entrarComoEmpleado();
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- carga entera a propósito
            if (r.ok) window.location.assign("/ventas");
            else setError(r.error);
          })
        }
      >
        {texto}
      </Boton>
      {error && (
        <p role="alert" className="mt-3 text-sm text-deuda">
          {error}
        </p>
      )}
    </div>
  );
}
