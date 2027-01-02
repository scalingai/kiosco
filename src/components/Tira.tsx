import Link from "next/link";
import type { ReactNode } from "react";
import Aparece from "@/components/Aparece";
import CifraOculta from "@/components/CifraOculta";
import CifraViva from "@/components/CifraViva";

/**
 * Las cifras que van arriba de cada planilla: la respuesta corta a «cómo
 * venimos», sin leer la tabla.
 *
 * Desde el 01/01/2027 (Agus: «el mismo diseño para todas las páginas») son los
 * widgets de vidrio del Inicio, con UNA cifra grande al centro, suelta sobre el
 * paisaje: si todas gritan, ninguna se escucha. En la compu va todo en un solo
 * renglón, con la grande en el medio, porque el alto es de la tabla; en el
 * celular la grande va primera y las demás de a dos abajo.
 */

export type Dato = {
  etiqueta: string;
  valor: ReactNode;
  /** aclaración chica abajo */
  pie?: ReactNode;
  /** el color del número, cuando significa algo */
  tono?: "normal" | "pago" | "deuda" | "suave";
  /** si se puede hacer click, a dónde va */
  href?: string;
  /** algo que no es una cifra (un gráfico chico): va tal cual, en una celda más ancha */
  contenido?: ReactNode;
  /** en el celular no entra: sólo en pantalla ancha */
  soloCompu?: boolean;
  /** la que manda entre las tarjetas: el número bien grande */
  grande?: boolean;
  /** es plata: un número largo que en el celular tiene que entrar en media pantalla */
  larga?: boolean;
  /** lleva su propio ojito, el mismo de la cifra grande (se tapan juntas) */
  ojito?: boolean;
};

const TONO = {
  normal: "text-tinta",
  pago: "text-pago",
  deuda: "text-deuda-honda",
  suave: "text-tinta-suave",
} as const;

const viva = (v: ReactNode) => (typeof v === "string" || typeof v === "number" ? <CifraViva texto={String(v)} /> : v);

function Celda({ dato: d, n }: { dato: Dato; n: number }) {
  const cuerpo = (
    <>
      <p className="text-xs font-medium leading-tight text-tinta/75">{d.etiqueta}</p>
      {d.contenido ? (
        <div>{d.contenido}</div>
      ) : (
        <div>
          <p className={"cifra whitespace-nowrap leading-none " + (d.grande ? (d.larga ? "py-1 text-[1.6rem] font-bold tracking-tighter sm:py-0 sm:text-3xl 2xl:text-4xl " : "text-4xl font-bold tracking-tighter xl:text-5xl ") : "text-xl font-semibold 2xl:text-2xl ") + TONO[d.tono ?? "normal"]}>{d.ojito ? <CifraOculta>{viva(d.valor)}</CifraOculta> : viva(d.valor)}</p>
          {d.pie && <div className={"leading-tight text-tinta/75 " + (d.grande ? "mt-2 text-xs" : "mt-1 text-[0.7rem]")}>{d.pie}</div>}
        </div>
      )}
    </>
  );
  const clases = "flex h-full flex-col justify-between gap-2 rounded-[inherit] px-4 py-3";
  return (
    <Aparece
      demora={80 + n * 70}
      className={
        "vidrio " + (d.contenido ? "min-w-0 max-sm:order-1 " : "min-w-min ") +
        (d.soloCompu ? "max-sm:hidden " : "") +
        // En el celular van de a dos, y la que queda suelta ocupa el renglón entero.
        (d.contenido ? "flex-[1_1_100%] sm:flex-[2_1_11rem]" : "flex-[1_1_calc(50%-0.4rem)] sm:flex-[1_1_7.5rem]")
      }
    >
      {d.href ? (
        <Link href={d.href} className={clases + " transition-transform active:scale-[.97]"}>
          {cuerpo}
        </Link>
      ) : (
        <div className={clases}>{cuerpo}</div>
      )}
    </Aparece>
  );
}

export default function Tira({
  datos,
  destacado,
}: {
  datos: Dato[];
  /** la cifra grande del centro: la que de verdad importa del período */
  destacado?: { etiqueta: string; valor: ReactNode; pie?: ReactNode; tono?: Dato["tono"] };
}) {
  const mitad = destacado ? Math.ceil(datos.length / 2) : datos.length;
  const lado = "contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-wrap sm:gap-2.5";
  return (
    <div className="flex flex-wrap items-stretch gap-2.5 in-[.al-borde]:px-4 in-[.al-borde]:pb-3 sm:in-[.al-borde]:px-0">
      {destacado && (
        <Aparece className="flex basis-full flex-col items-center justify-center px-3 py-3 text-center sm:order-2 sm:min-w-64 lg:basis-auto max-lg:sm:order-first max-lg:sm:basis-full [text-shadow:0_1px_14px_rgb(40_8_20/.5)]">
          <p className="text-sm font-medium text-white/90">{destacado.etiqueta}</p>
          <p className="cifra mt-1 text-[2.6rem] font-semibold leading-none text-white lg:text-4xl xl:text-5xl [&_button]:text-white/85 [&_button]:hover:bg-white/15">
            {/* la plata del período: se puede tapar (ver `CifraOculta`) */}
            <CifraOculta>{viva(destacado.valor)}</CifraOculta>
          </p>
          {destacado.pie && <p className="mt-2 text-xs text-white/90">{destacado.pie}</p>}
        </Aparece>
      )}
      <div className={lado + " sm:order-1"}>
        {datos.slice(0, mitad).map((d, n) => (
          <Celda key={d.etiqueta} dato={d} n={n} />
        ))}
      </div>
      {mitad < datos.length && (
        <div className={lado + " sm:order-3"}>
          {datos.slice(mitad).map((d, n) => (
            <Celda key={d.etiqueta} dato={d} n={n + mitad} />
          ))}
        </div>
      )}
    </div>
  );
}
