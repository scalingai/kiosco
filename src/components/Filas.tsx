import type { ReactNode } from "react";

/**
 * Una lista corta con barrita: el nombre, una cifra y qué parte es del mayor.
 * Para los bloques del Inicio, donde una tabla con encabezados ocupa el doble.
 */
export type FilaCorta = {
  clave: string;
  nombre: ReactNode;
  /** debajo del nombre, en chico */
  pie?: ReactNode;
  valor: ReactNode;
  /** al lado del valor, en chico */
  extra?: ReactNode;
  /** 0 a 1: el largo de la barra; sin esto no hay barra */
  parte?: number;
  tono?: "normal" | "pago" | "deuda";
};

const TONO = { normal: "text-tinta", pago: "text-pago", deuda: "text-deuda" } as const;

export default function Filas({ filas, vacio }: { filas: FilaCorta[]; vacio: string }) {
  if (!filas.length) return <p className="py-3 text-sm text-tinta-suave">{vacio}</p>;
  return (
    <ul className="divide-y divide-linea">
      {filas.map((f) => (
        <li key={f.clave} className="py-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
            <span className="line-clamp-2 min-w-0 leading-snug">{f.nombre}</span>
            <span className="shrink-0 text-right">
              <span className={"cifra font-medium " + TONO[f.tono ?? "normal"]}>{f.valor}</span>
              {f.extra && <span className="ml-1.5 text-[0.7rem] tabular-nums text-tinta-suave">{f.extra}</span>}
            </span>
          </div>
          {f.pie && <p className="truncate text-[0.7rem] text-tinta-suave">{f.pie}</p>}
          {f.parte != null && (
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-papel-hondo">
              <span className={"crece-x block h-full rounded-full " + (f.tono === "pago" ? "bg-pago" : "bg-tinta/60")} style={{ width: `${Math.max(1, Math.min(100, f.parte * 100))}%` }} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
