"use client";

import Foto from "@/components/Foto";
import type { ItemVenta } from "@/lib/ventas";

/**
 * Una miniatura por producto. Sin foto se dibuja la inicial del nombre: un
 * cuadro vacío se confunde con una imagen que no cargó.
 */
export function Miniatura({
  item,
  tamano = "h-8 w-8",
}: {
  item: Pick<ItemVenta, "descripcion" | "imagen" | "imagenRubro">;
  tamano?: string;
}) {
  const inicial = item.descripcion.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      className={
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-control bg-papel-hondo ring-2 ring-tarjeta " +
        tamano
      }
      title={item.descripcion}
    >
      <Foto
        fuentes={[item.imagen, item.imagenRubro]}
        className="h-full w-full object-contain p-0.5"
        claseFinal="h-full w-full object-cover opacity-80"
      >
        <span className="text-xs font-medium text-tinta-suave">{inicial}</span>
      </Foto>
    </span>
  );
}

/** Venta por total suelto: no dice qué se llevó. */
export function SinDetalle() {
  return (
    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-papel-hondo text-xs text-tinta-suave">
      $
    </span>
  );
}
