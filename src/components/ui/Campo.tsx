import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import type { TamanoControl } from "@/components/ui/Boton";

const ALTO: Record<TamanoControl, string> = {
  chico: "min-h-control-c text-sm",
  medio: "min-h-control-m text-sm",
  grande: "min-h-control-g text-base",
};

/**
 * Un campo con su rótulo, su ayuda y su error, siempre en el mismo lugar.
 *
 * El error reemplaza a la ayuda (no se suma abajo): así el formulario no
 * salta de alto cuando aparece, y el mensaje queda pegado al campo que lo
 * causó, no en un cartel al final.
 *
 * `prefijo` es para el "$" de la plata: dentro del borde, gris, y el número
 * a la derecha alineado como en una planilla (`numerico`).
 */
export default function Campo({
  rotulo,
  ayuda,
  error,
  prefijo,
  sufijo,
  tamano = "medio",
  numerico,
  className,
  id,
  ...resto
}: InputHTMLAttributes<HTMLInputElement> & {
  rotulo?: ReactNode;
  ayuda?: ReactNode;
  error?: string | null;
  prefijo?: ReactNode;
  sufijo?: ReactNode;
  tamano?: TamanoControl;
  /** cifras: tipografía tabular, a la derecha y teclado numérico */
  numerico?: boolean;
  /** React 19: el ref llega como prop y va derecho al input */
  ref?: Ref<HTMLInputElement>;
}) {
  const propio = useId();
  const campoId = id ?? propio;
  // Un error vacío (" ") marca el campo en rojo sin texto: para cuando el
  // porqué ya se explica en un aviso al lado y repetirlo sería ruido.
  const nota = error?.trim() || ayuda;
  return (
    <div className={className}>
      {rotulo && (
        <label htmlFor={campoId} className="mb-1.5 block text-sm font-medium text-tinta">
          {rotulo}
        </label>
      )}
      <div
        className={
          "flex items-center rounded-control border bg-white px-3 transition-colors focus-within:border-acento focus-within:ring-1 focus-within:ring-acento " +
          (error != null ? "border-deuda" : "border-linea") +
          " " +
          ALTO[tamano]
        }
      >
        {prefijo && <span className="cifra mr-1.5 text-tinta-suave">{prefijo}</span>}
        <input
          id={campoId}
          inputMode={numerico ? "decimal" : undefined}
          autoComplete="off"
          aria-invalid={error != null ? true : undefined}
          aria-describedby={nota ? campoId + "-nota" : undefined}
          className={
            "min-w-0 flex-1 bg-transparent py-2 outline-none placeholder:text-tinta-suave/60 " +
            (numerico ? "cifra text-right" : "")
          }
          {...resto}
        />
        {sufijo && <span className="ml-1.5 text-sm text-tinta-suave">{sufijo}</span>}
      </div>
      {nota && (
        <p
          id={campoId + "-nota"}
          className={"mt-1.5 text-xs " + (error?.trim() ? "text-deuda" : "text-tinta-suave")}
        >
          {nota}
        </p>
      )}
    </div>
  );
}
