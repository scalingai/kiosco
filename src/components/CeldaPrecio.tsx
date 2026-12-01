"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { editarProducto } from "@/app/acciones";
import { centavosAPesos, formatearCentavos, parsearMonto } from "@/lib/plata";

/**
 * El precio de venta, escrito en la misma planilla.
 *
 * Para ponerle precio a cuarenta productos seguidos —lo que pasa cada vez que
 * entra mercadería nueva— abrir la ficha de cada uno eran tres toques y un
 * scroll por producto. Acá se escribe, Enter guarda y baja al de abajo, como
 * en una planilla de cálculo. La ficha sigue estando para todo lo demás.
 *
 * Vacío NO borra el precio: deja el que estaba. Borrar un precio es una
 * decisión rara y se toma desde la ficha, no por apretar Enter de más en una
 * fila que no se quería tocar.
 *
 * El placeholder es el sugerido, y se escribe gris: lo que se ve en el campo
 * vacío no está cargado, y en esta columna esa diferencia es la que importa.
 */
export default function CeldaPrecio({
  id,
  nombre,
  precioCentavos,
  sugeridoCentavos,
  campo = "precio",
}: {
  id: string;
  nombre: string;
  precioCentavos: number | null;
  sugeridoCentavos: number | null;
  /**
   * «costo»: la misma celda para el costo a mano (`costoManualCentavos`), en
   * los productos que no tienen una compra cargada. Enter recorre los costos
   * entre sí y los precios entre sí: son dos pasadas distintas por la planilla.
   */
  campo?: "precio" | "costo";
}) {
  const esCosto = campo === "costo";
  const router = useRouter();
  const [texto, setTexto] = useState(
    precioCentavos != null ? String(centavosAPesos(precioCentavos)) : "",
  );
  const [estado, setEstado] = useState<
    "quieto" | "guardando" | "listo" | "error"
  >("quieto");
  const [error, setError] = useState<string | null>(null);
  // Enter guarda y mueve el foco, y el blur que sigue volvería a guardar lo
  // mismo antes de que llegue el refresco del servidor.
  const guardado = useRef<number | null>(precioCentavos);

  async function guardar() {
    const limpio = texto.trim();
    if (!limpio) {
      setTexto(
        guardado.current != null
          ? String(centavosAPesos(guardado.current))
          : "",
      );
      setEstado("quieto");
      return;
    }
    const centavos = parsearMonto(limpio);
    if (centavos == null || centavos <= 0) {
      setEstado("error");
      setError(esCosto ? "Ese costo no se entiende." : "Ese precio no se entiende.");
      return;
    }
    if (centavos === guardado.current) return;

    setEstado("guardando");
    setError(null);
    const resultado = await editarProducto(
      id,
      esCosto ? { costoManualCentavos: centavos } : { precioVentaCentavos: centavos },
    );
    if (!resultado.ok) {
      setEstado("error");
      setError(resultado.error);
      return;
    }
    guardado.current = centavos;
    setEstado("listo");
    router.refresh();
  }

  function alTeclear(evento: React.KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "Escape") {
      setTexto(
        guardado.current != null
          ? String(centavosAPesos(guardado.current))
          : "",
      );
      setEstado("quieto");
      evento.currentTarget.blur();
      return;
    }
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    void guardar();
    // Al de abajo, aunque esté en el rubro siguiente: la planilla se recorre
    // de corrido, las tablas por rubro son sólo cómo se dibuja.
    const todos = [
      ...document.querySelectorAll<HTMLInputElement>(
        esCosto ? "input[data-costo]" : "input[data-precio]",
      ),
    ];
    const siguiente = todos[todos.indexOf(evento.currentTarget) + 1];
    if (siguiente) {
      siguiente.focus();
      siguiente.select();
    } else {
      evento.currentTarget.blur();
    }
  }

  return (
    <span
      className="block"
      // La fila abre la ficha al tocarla; escribir el precio no.
      onClick={(e) => e.stopPropagation()}
    >
      <span className="flex items-center gap-0.5">
        <span
          aria-hidden
          className={
            "cifra text-[0.78rem] " +
            (texto.trim() ? "text-tinta" : "text-tinta-suave/50")
          }
        >
          $
        </span>
        <input
          value={texto}
          data-precio={esCosto ? undefined : ""}
          data-costo={esCosto ? "" : undefined}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          aria-label={esCosto ? `Costo de ${nombre}` : `Precio de venta de ${nombre}`}
          aria-invalid={estado === "error"}
          title={error ?? undefined}
          placeholder={
            esCosto
              ? "sin costo"
              : sugeridoCentavos != null
                ? `${centavosAPesos(sugeridoCentavos)} sug.`
                : "sin precio"
          }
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
                : "border-transparent")
          }
        />
      </span>
      {estado === "error" && error && (
        <span className="mt-0.5 block whitespace-normal text-right text-[0.65rem] text-deuda">
          {error}
        </span>
      )}
      {estado === "guardando" && (
        <span className="sr-only" role="status">
          Guardando {formatearCentavos(parsearMonto(texto) ?? 0)}
        </span>
      )}
    </span>
  );
}
