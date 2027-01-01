import Link from "next/link";
import type { ReactNode } from "react";
import Aparece from "@/components/Aparece";

/*
 * Los cuadrados de vidrio del Inicio. El número manda (Agus, 01/01: «más grande lo
 * importante, predominante»): se lee de lejos, y abajo va un dibujo a todo el ancho
 * que lo explica. Las `grande` son las dos cosas que se miran todo el tiempo.
 */

export function Widget({
  etiqueta,
  valor,
  pie,
  dibujo,
  href,
  demora,
  grande = false,
  tono = "text-tinta",
}: {
  etiqueta: ReactNode;
  valor: ReactNode;
  pie?: ReactNode;
  /** a todo el ancho, abajo */
  dibujo?: ReactNode;
  href?: string;
  demora?: number;
  grande?: boolean;
  tono?: string;
}) {
  const cuerpo = (
    <>
      <p className={"font-medium leading-tight text-tinta/80 " + (grande ? "text-base" : "text-sm")}>{etiqueta}</p>
      <div>
        <p
          className={
            "cifra whitespace-nowrap font-bold leading-none tracking-tighter " +
            (grande ? "text-[2.9rem] min-[400px]:text-5xl xl:text-6xl " : "text-[1.55rem] min-[400px]:text-[1.7rem] sm:text-4xl xl:text-5xl ") +
            tono
          }
        >
          {valor}
        </p>
        {pie && <div className={"mt-2 leading-snug text-tinta/80 " + (grande ? "text-sm" : "text-xs sm:text-sm")}>{pie}</div>}
      </div>
      {dibujo}
    </>
  );
  const clases = "flex h-full flex-col justify-between gap-4 " + (grande ? "min-h-52 p-5" : "min-h-40 p-4 sm:p-5");
  return (
    <Aparece demora={demora} className={"vidrio " + (grande ? "col-span-2" : "col-span-1 lg:col-span-2")}>
      {href ? (
        <Link href={href} className={clases + " rounded-[inherit] transition-transform active:scale-[.98]"}>
          {cuerpo}
        </Link>
      ) : (
        <div className={clases}>{cuerpo}</div>
      )}
    </Aparece>
  );
}

/** Una barra a todo el ancho que se llena hasta `parte` (0 a 1). */
export function Avance({ parte }: { parte: number }) {
  return (
    <span aria-hidden className="block h-2.5 overflow-hidden rounded-full bg-tinta/10">
      <span className="crece-x block h-full rounded-full bg-tinta/75" style={{ width: `${Math.max(0, Math.min(1, parte)) * 100}%` }} />
    </span>
  );
}

/** Una barra partida: en qué se va cada parte de la plata, con su nombre abajo. */
export function Partes({ partes }: { partes: { nombre: string; centavos: number; color: string }[] }) {
  const xs = partes.filter((p) => p.centavos > 0);
  const total = Math.max(1, xs.reduce((t, p) => t + p.centavos, 0));
  return (
    <div>
      <span aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {xs.map((p) => (
          <span key={p.nombre} className={"crece-x h-full " + p.color} style={{ width: `${(p.centavos / total) * 100}%` }} />
        ))}
      </span>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tinta/80">
        {xs.map((p) => (
          <span key={p.nombre} className="flex items-center gap-1.5">
            <span aria-hidden className={"h-2 w-2 rounded-full " + p.color} />
            {p.nombre} {Math.round((p.centavos / total) * 100)}%
          </span>
        ))}
      </p>
    </div>
  );
}

/** Una columnita por lote del día; la de ahora, en rojo. */
export function Columnas({ columnas }: { columnas: { nombre: string; valor: number; ahora: boolean }[] }) {
  const tope = Math.max(1, ...columnas.map((c) => c.valor));
  return (
    <div className="flex gap-2">
      {columnas.map((c, i) => (
        <span key={c.nombre} className="min-w-0 flex-1">
          <span aria-hidden className="flex h-10 items-end overflow-hidden rounded-md bg-tinta/5">
            <span
              className={"crece-y w-full rounded-md " + (c.ahora ? "bg-acento" : "bg-tinta/55")}
              style={{ height: `${c.valor ? Math.max(6, (c.valor / tope) * 100) : 0}%`, transitionDelay: `${300 + i * 60}ms` }}
            />
          </span>
          <span className={"mt-1 block text-center text-[0.7rem] leading-tight " + (c.ahora ? "font-semibold text-tinta" : "text-tinta/75")}>{c.nombre}</span>
        </span>
      ))}
    </div>
  );
}
