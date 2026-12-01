import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * El botón de la app. Uno solo, para que todos midan y se lean igual.
 *
 * - `principal`: LA acción de la pantalla. Una sola por pantalla: dos botones
 *   llenos compiten y ninguno es el principal.
 * - `secundario`: otra forma de hacer lo mismo (QR, transferencia).
 * - `texto`: lo que se usa poco o vuelve atrás (cancelar, más opciones).
 * - `peligro`: lo que borra o anula. Siempre después de una confirmación.
 * - `exito`: cerrar algo que salió bien (el "Listo" de un cobro).
 *
 * El tamaño sale de las alturas de `globals.css`: `grande` (48px) para el
 * mostrador y el celular, `medio` (40px) para formularios, `chico` (32px)
 * para acciones dentro de una fila.
 */
export type VarianteBoton = "principal" | "secundario" | "texto" | "peligro" | "exito";
export type TamanoControl = "chico" | "medio" | "grande";

const VARIANTE: Record<VarianteBoton, string> = {
  principal: "bg-acento text-white shadow-sm hover:bg-acento/90",
  secundario:
    "border border-linea bg-tarjeta text-tinta hover:border-acento hover:text-acento",
  texto: "text-acento hover:bg-acento-tenue",
  peligro: "bg-deuda text-white hover:bg-deuda/90",
  exito: "bg-pago text-white hover:bg-pago/90",
};

const TAMANO: Record<TamanoControl, string> = {
  chico: "min-h-control-c px-3 text-xs gap-1.5",
  medio: "min-h-control-m px-4 text-sm gap-2",
  grande: "min-h-control-g px-5 text-base gap-2",
};

export function clasesDeBoton({
  variante = "principal",
  tamano = "medio",
  ancho = false,
}: {
  variante?: VarianteBoton;
  tamano?: TamanoControl;
  ancho?: boolean;
} = {}): string {
  return (
    "inline-flex select-none items-center justify-center rounded-full font-medium transition-colors " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento " +
    "disabled:pointer-events-none disabled:opacity-45 " +
    VARIANTE[variante] +
    " " +
    TAMANO[tamano] +
    (ancho ? " w-full" : "")
  );
}

export default function Boton({
  variante,
  tamano,
  ancho,
  icono,
  cargando,
  children,
  className,
  type = "button",
  disabled,
  ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: VarianteBoton;
  tamano?: TamanoControl;
  /** ocupa todo el ancho: la acción principal en el celular */
  ancho?: boolean;
  icono?: ReactNode;
  /** muestra que está trabajando y no deja tocar dos veces */
  cargando?: boolean;
}) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={clasesDeBoton({ variante, tamano, ancho }) + (className ? " " + className : "")}
      {...resto}
    >
      {cargando ? (
        <span
          aria-hidden
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      ) : (
        icono
      )}
      {children}
    </button>
  );
}
