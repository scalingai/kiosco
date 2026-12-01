"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { contarStock } from "@/app/acciones";
import { formatearExistencia } from "@/lib/existencias";

/**
 * Cuánto hay, escrito en la misma planilla: es como se hace el recuento de la
 * góndola. Se escribe lo que se contó, Enter guarda y baja al de abajo, igual
 * que el precio.
 *
 * Escribir acá es CONTAR: el número pisa la cuenta de la app desde ese
 * momento. Si coincide con lo que la app ya calculaba, no se anota nada (no
 * hace falta llenar la historia de conteos que no cambian nada).
 *
 * Un fraccionado no se cuenta: se arma de otro producto, y lo que se muestra
 * es cuántos se pueden armar con lo que queda del origen.
 */
export default function CeldaConteo({
  id,
  nombre,
  hay,
  deOrigen,
  origen,
  bajoMinimo,
  stockMinimo,
}: {
  id: string;
  nombre: string;
  hay: number | null;
  deOrigen: boolean;
  origen: string | null;
  bajoMinimo: boolean;
  stockMinimo: number | null;
}) {
  const router = useRouter();
  const inicial = hay != null ? formatearExistencia(hay) : "";
  const [texto, setTexto] = useState(inicial);
  const [estado, setEstado] = useState<"quieto" | "guardando" | "listo" | "error">("quieto");
  const [error, setError] = useState<string | null>(null);
  const guardado = useRef(inicial);

  const tono = bajoMinimo
    ? "text-deuda"
    : hay != null && hay < 0
      ? "text-deuda"
      : "";

  if (deOrigen) {
    return (
      <span
        className={"cifra block text-right text-[0.78rem] text-tinta-suave " + tono}
        title={`Se arma de «${origen ?? "otro producto"}»: es cuántos salen con lo que queda. Para corregirlo, contá «${origen ?? "el origen"}».`}
      >
        {hay != null ? `≈${formatearExistencia(hay)}` : "—"}
      </span>
    );
  }

  async function guardar() {
    const limpio = texto.trim();
    if (limpio === guardado.current) return;
    if (!limpio) {
      setTexto(guardado.current);
      setEstado("quieto");
      return;
    }
    const n = Number(limpio.replace(",", "."));
    if (!Number.isInteger(n) || n < 0) {
      setEstado("error");
      setError("Lo contado es un número entero, 0 o más.");
      return;
    }
    setEstado("guardando");
    setError(null);
    const resultado = await contarStock([{ productoId: id, cantidad: n }]);
    if (!resultado.ok) {
      setEstado("error");
      setError(resultado.error);
      return;
    }
    guardado.current = limpio;
    setEstado("listo");
    router.refresh();
  }

  function alTeclear(evento: React.KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "Escape") {
      setTexto(guardado.current);
      setEstado("quieto");
      evento.currentTarget.blur();
      return;
    }
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    void guardar();
    const todos = [...document.querySelectorAll<HTMLInputElement>("input[data-conteo]")];
    const siguiente = todos[todos.indexOf(evento.currentTarget) + 1];
    if (siguiente) {
      siguiente.focus();
      siguiente.select();
    } else {
      evento.currentTarget.blur();
    }
  }

  return (
    <span className="block" onClick={(e) => e.stopPropagation()}>
      <input
        value={texto}
        data-conteo
        inputMode="numeric"
        enterKeyHint="next"
        autoComplete="off"
        aria-label={`Cuántos hay de ${nombre}`}
        aria-invalid={estado === "error"}
        title={
          error ??
          (bajoMinimo && stockMinimo != null
            ? `Por debajo del mínimo (${stockMinimo})`
            : "Escribí lo que contaste y Enter")
        }
        placeholder="—"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTexto(e.target.value);
          if (estado !== "quieto") setEstado("quieto");
        }}
        onBlur={() => void guardar()}
        onKeyDown={alTeclear}
        className={
          "cifra w-full rounded-md border bg-transparent px-1.5 py-0.5 text-right text-[0.78rem] font-medium transition-colors " +
          "placeholder:font-normal placeholder:text-tinta-suave/60 " +
          "hover:border-linea focus:border-acento focus:bg-white focus:outline-none " +
          (estado === "error"
            ? "border-deuda bg-deuda-tenue"
            : estado === "listo"
              ? "border-transparent text-pago"
              : "border-transparent " + tono)
        }
      />
      {estado === "error" && error && (
        <span className="mt-0.5 block whitespace-normal text-right text-[0.65rem] text-deuda">
          {error}
        </span>
      )}
    </span>
  );
}
