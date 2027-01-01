"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { salir } from "@/app/(panel)/entrar/acciones";

export default function BotonSalir({ className }: { className?: string }) {
  const router = useRouter();
  const ruta = usePathname();
  const [pendiente, empezar] = useTransition();

  // En el propio portón no tiene sentido ofrecer salir.
  if (ruta === "/entrar") return null;

  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={() =>
        empezar(async () => {
          await salir();
          router.replace("/entrar");
          router.refresh();
        })
      }
      className={className ?? "text-xs text-white/75 underline underline-offset-4 disabled:opacity-45"}
    >
      Salir
    </button>
  );
}
