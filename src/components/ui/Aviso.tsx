import type { ReactNode } from "react";

export type TonoAviso = "exito" | "atencion" | "error" | "info";

const TONO: Record<TonoAviso, { clases: string; icono: string; nombre: string }> = {
  exito: { clases: "bg-pago-tenue text-pago", icono: "✓", nombre: "Listo" },
  atencion: { clases: "bg-amber-100 text-amber-800", icono: "!", nombre: "Atención" },
  error: { clases: "bg-deuda-tenue text-deuda", icono: "×", nombre: "Error" },
  info: { clases: "bg-papel-hondo text-tinta-suave", icono: "i", nombre: "Dato" },
};

/**
 * Un mensaje que acompaña a la pantalla: algo salió bien, ojo con esto, no
 * se pudo. Lleva ícono además del color —el estado nunca se dice sólo con
 * color— y el mismo padding y radio en toda la app.
 */
export default function Aviso({
  tono = "info",
  children,
  className,
}: {
  tono?: TonoAviso;
  children: ReactNode;
  className?: string;
}) {
  const t = TONO[tono];
  return (
    <div
      role={tono === "error" ? "alert" : "status"}
      className={
        "flex items-start gap-2.5 rounded-control px-3.5 py-2.5 text-sm " +
        t.clases +
        (className ? " " + className : "")
      }
    >
      <span
        aria-label={t.nombre}
        className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-current/15 text-xs font-bold"
      >
        {t.icono}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
