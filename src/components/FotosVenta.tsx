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

/** Hasta tres miniaturas encimadas y, si hay más, un «+N». */
export default function FotosVenta({ items }: { items: ItemVenta[] }) {
  if (items.length === 0) {
    // Venta por total suelto: no dice qué se llevó.
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-papel-hondo text-xs text-tinta-suave">
        $
      </span>
    );
  }
  const visibles = items.slice(0, 3);
  const resto = items.length - visibles.length;
  return (
    <span className="flex shrink-0 -space-x-2">
      {visibles.map((item, i) => (
        <Miniatura key={i} item={item} />
      ))}
      {resto > 0 && (
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-control bg-papel-hondo text-[0.65rem] font-medium text-tinta-suave ring-2 ring-tarjeta">
          +{resto}
        </span>
      )}
    </span>
  );
}
