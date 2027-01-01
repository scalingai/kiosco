import Link from "next/link";
import type { ReactNode } from "react";
import Aparece from "@/components/Aparece";

/*
 * Los cuadrados de vidrio del Inicio: una cifra cada uno y un dibujo que la
 * explica, como los widgets del teléfono. Lo demás está más abajo.
 */

export function Widget({
  etiqueta,
  valor,
  pie,
  dibujo,
  href,
  demora,
  tono = "text-tinta",
}: {
  etiqueta: string;
  valor: ReactNode;
  pie?: ReactNode;
  dibujo?: ReactNode;
  href?: string;
  demora?: number;
  tono?: string;
}) {
  const cuerpo = (
    <>
      <div className="flex min-h-12 items-start justify-between gap-2">
        <p className="text-[0.8125rem] font-medium leading-tight text-tinta/75">{etiqueta}</p>
        {dibujo}
      </div>
      <div>
        <p className={"cifra text-xl font-semibold leading-none min-[400px]:text-2xl " + tono}>{valor}</p>
        {pie && <div className="mt-1.5 text-xs leading-tight text-tinta/75">{pie}</div>}
      </div>
    </>
  );
  const clases = "flex h-full min-h-36 flex-col justify-between gap-3 p-4";
  return (
    <Aparece demora={demora} className="vidrio">
      {href ? (
        <Link href={href} className={clases + " rounded-[inherit] transition-transform active:scale-[.97]"}>
          {cuerpo}
        </Link>
      ) : (
        <div className={clases}>{cuerpo}</div>
      )}
    </Aparece>
  );
}

/** Un anillo que se llena hasta `parte` (0 a 1), con el porcentaje en el medio. */
export function Anillo({ parte, color = "var(--color-tinta)" }: { parte: number; color?: string }) {
  const lleno = Math.max(0, Math.min(1, parte));
  return (
    <svg viewBox="0 0 48 48" className="h-12 w-12 shrink-0" aria-hidden>
      <circle cx="24" cy="24" r="20" fill="none" stroke="rgb(31 31 31 / .13)" strokeWidth="5" />
      {lleno > 0 && (
        <circle
          cx="24"
          cy="24"
          r="20"
          pathLength={1}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          transform="rotate(-90 24 24)"
          className="dibuja"
          strokeDasharray={`${lleno} 2`}
          style={{ "--largo": lleno } as React.CSSProperties}
        />
      )}
      <text x="24" y="28.5" textAnchor="middle" className="cifra text-[12px] font-semibold" fill="var(--color-tinta)">
        {Math.round(parte * 100)}%
      </text>
    </svg>
  );
}

/** Barritas de la plata de cada hora; la última es la hora en curso. */
export function Barritas({ valores }: { valores: number[] }) {
  const maximo = Math.max(1, ...valores);
  return (
    <span aria-hidden className="flex h-12 w-20 shrink-0 items-end justify-end gap-[2px]">
      {valores.map((v, i) => (
        <span
          key={i}
          className={"crece-y w-full max-w-2 rounded-t-[2px] " + (i === valores.length - 1 ? "bg-acento" : "bg-tinta/55")}
          style={{ height: `${Math.max(4, (v / maximo) * 100)}%`, transitionDelay: `${300 + i * 35}ms` }}
        />
      ))}
    </span>
  );
}
