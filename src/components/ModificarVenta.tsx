"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { modificarVenta } from "@/app/acciones";
import { Miniatura } from "@/components/FotosVenta";
import Aviso from "@/components/ui/Aviso";
import Boton from "@/components/ui/Boton";
import { conRecargo } from "@/lib/carrito";
import type { MedioPago } from "@/lib/negocio";
import { normalizarNombre } from "@/lib/nombres";
import { formatearCentavos } from "@/lib/plata";
import type { ProductoVendible } from "@/lib/stock";
import type { FilaVenta } from "@/lib/ventas";

type Renglon = {
  clave: string;
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  precio: number;
  costo: number | null;
  imagen: string | null;
  imagenRubro: string | null;
};

const MAXIMO = 6;

/**
 * Sumar, sacar o cambiar cantidades de una venta ya cobrada.
 *
 * Lo que ya estaba conserva el precio y el costo con que se vendió; lo que se
 * agrega entra al precio de hoy, el del medio con que se cobró (el de
 * transferencia si fue por Mercado Pago o banco). El total se recalcula y se
 * muestra la diferencia, porque esa plata hay que cobrarla o devolverla: la
 * app no la mueve sola.
 */
export default function ModificarVenta({
  venta,
  medio,
  productos,
  onCancelar,
  onListo,
}: {
  venta: FilaVenta;
  /** el único medio con que se cobró */
  medio: MedioPago;
  productos: ProductoVendible[];
  onCancelar: () => void;
  onListo: () => void;
}) {
  const router = useRouter();
  const [renglones, setRenglones] = useState<Renglon[]>(() =>
    venta.items.map((item, i) => ({
      clave: `v${i}`,
      productoId: item.productoId,
      descripcion: item.descripcion,
      cantidad: item.cantidad,
      precio: item.precioCentavos ?? 0,
      costo: item.costoCentavos,
      imagen: item.imagen,
      imagenRubro: item.imagenRubro,
    })),
  );
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();

  const descuento = venta.descuentoCentavos;
  const suma = renglones.reduce((s, r) => s + r.cantidad * r.precio, 0);
  const total = suma - descuento;
  const diferencia = total - venta.totalCentavos;
  const sinPrecio = renglones.some((r) => r.cantidad > 0 && r.precio <= 0);

  const sugerencias = useMemo(() => {
    const palabras = normalizarNombre(busqueda).split(" ").filter(Boolean);
    if (!palabras.length) return [];
    return productos
      .filter((p) => {
        const donde = normalizarNombre(`${p.nombre} ${p.marca ?? ""}`);
        return palabras.every((palabra) => donde.includes(palabra));
      })
      .sort(
        (a, b) =>
          (b.vendidas ?? 0) - (a.vendidas ?? 0) || a.nombre.localeCompare(b.nombre),
      )
      .slice(0, MAXIMO);
  }, [productos, busqueda]);

  function precioDe(p: ProductoVendible): number {
    const base = p.precioVentaCentavos ?? 0;
    return medio === "efectivo"
      ? base
      : conRecargo(base, p.recargoMilesimas, p.precioOtroMedioCentavos);
  }

  function agregar(p: ProductoVendible) {
    const precio = precioDe(p);
    setRenglones((previo) => {
      const igual = previo.find((r) => r.productoId === p.id && r.precio === precio);
      if (igual) {
        return previo.map((r) =>
          r === igual ? { ...r, cantidad: r.cantidad + 1 } : r,
        );
      }
      return [
        ...previo,
        {
          clave: `n${Date.now()}`,
          productoId: p.id,
          descripcion: p.nombre,
          cantidad: 1,
          precio,
          costo: p.costoRealCentavos,
          imagen: p.imagenUrl,
          imagenRubro: p.imagenRubroUrl,
        },
      ];
    });
    setBusqueda("");
    setError(null);
  }

  function cambiar(clave: string, delta: number) {
    setRenglones((previo) =>
      previo.map((r) =>
        r.clave === clave ? { ...r, cantidad: Math.max(0, r.cantidad + delta) } : r,
      ),
    );
  }

  function guardar() {
    setError(null);
    empezar(async () => {
      const r = await modificarVenta(venta.id, {
        items: renglones
          .filter((x) => x.cantidad > 0)
          .map((x) => ({
            productoId: x.productoId,
            descripcion: x.descripcion,
            cantidad: x.cantidad,
            precioUnitarioCentavos: x.precio,
            costoUnitarioCentavos: x.costo,
          })),
      });
      if (!r.ok) return setError(r.error);
      router.refresh();
      onListo();
    });
  }

  const quedan = renglones.filter((r) => r.cantidad > 0).length;

  return (
    <div className="space-y-4">
      <section>
        <h3 className="mb-2 text-xs uppercase tracking-wide text-tinta-suave">Qué se llevó</h3>
        <ul className="divide-y divide-linea/70">
          {renglones.map((r) => (
            <li
              key={r.clave}
              className={"flex items-center gap-3 py-2 " + (r.cantidad === 0 ? "opacity-40" : "")}
            >
              <Miniatura
                item={{ descripcion: r.descripcion, imagen: r.imagen, imagenRubro: r.imagenRubro }}
                tamano="h-10 w-10"
              />
              <div className="min-w-0 flex-1">
                <p className={"truncate text-sm " + (r.cantidad === 0 ? "line-through" : "")}>
                  {r.descripcion}
                </p>
                <p className="cifra text-xs text-tinta-suave">
                  {r.precio > 0 ? formatearCentavos(r.precio) : "sin precio"} c/u
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Boton
                  variante="secundario"
                  tamano="chico"
                  aria-label={`Una menos de ${r.descripcion}`}
                  onClick={() => cambiar(r.clave, -1)}
                  disabled={r.cantidad === 0}
                >
                  −
                </Boton>
                <span className="cifra w-7 text-center text-sm font-semibold">{r.cantidad}</span>
                <Boton
                  variante="secundario"
                  tamano="chico"
                  aria-label={`Una más de ${r.descripcion}`}
                  onClick={() => cambiar(r.clave, 1)}
                >
                  +
                </Boton>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <label
          className="mb-2 block text-xs uppercase tracking-wide text-tinta-suave"
          htmlFor="agregar-a-venta"
        >
          Agregar un producto
        </label>
        <input
          id="agregar-a-venta"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscá por nombre"
          autoComplete="off"
          className="h-control-m w-full rounded-control border border-linea bg-tarjeta px-3 text-base"
        />
        {sugerencias.length > 0 && (
          <ul className="mt-1 divide-y divide-linea/70 rounded-control border border-linea bg-tarjeta">
            {sugerencias.map((p) => {
              const precio = precioDe(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={precio <= 0}
                    onClick={() => agregar(p)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-papel disabled:opacity-50"
                  >
                    <span className="truncate">{p.nombre}</span>
                    <span className="cifra shrink-0 text-tinta-suave">
                      {precio > 0 ? formatearCentavos(precio) : "sin precio"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-1 rounded-superficie bg-papel p-3 text-sm">
        {descuento > 0 && (
          <p className="cifra flex justify-between text-deuda">
            <span>Descuento (se mantiene)</span>
            <span>−{formatearCentavos(descuento)}</span>
          </p>
        )}
        <p className="cifra flex justify-between text-tinta-suave">
          <span>Antes</span>
          <span>{formatearCentavos(venta.totalCentavos)}</span>
        </p>
        <p className="cifra flex justify-between text-lg font-semibold">
          <span>Ahora</span>
          <span>{formatearCentavos(Math.max(0, total))}</span>
        </p>
        {diferencia !== 0 && (
          <p className={"font-medium " + (diferencia > 0 ? "text-deuda" : "text-tinta")}>
            {diferencia > 0
              ? `Hay que cobrarle ${formatearCentavos(diferencia)} más`
              : `Hay que devolverle ${formatearCentavos(-diferencia)}`}
            {medio !== "efectivo" && " (aparte: la app no mueve esa plata en Mercado Pago)"}
          </p>
        )}
      </section>

      {quedan === 0 && (
        <Aviso tono="info">No quedó ningún producto: si no se llevó nada, anulala.</Aviso>
      )}
      {sinPrecio && <Aviso tono="error">Hay un producto sin precio.</Aviso>}
      {error && <Aviso tono="error">{error}</Aviso>}

      <div className="flex items-center justify-between gap-3">
        <Boton variante="texto" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </Boton>
        <Boton
          onClick={guardar}
          disabled={guardando || quedan === 0 || sinPrecio || total <= 0}
        >
          {guardando ? "Guardando…" : "Guardar venta"}
        </Boton>
      </div>
      <p className="text-xs text-tinta-suave">
        La venta de antes queda anulada y se guarda la corregida, con la misma hora:
        el stock y la ganancia se acomodan solos.
      </p>
    </div>
  );
}
