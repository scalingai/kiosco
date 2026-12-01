"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { crearFraccionado, editarProducto } from "@/app/acciones";
import EtiquetasCodigo from "@/components/EtiquetasCodigo";
import { calcularMargen } from "@/lib/negocio";
import { formatearCentavos, parsearMonto } from "@/lib/plata";
import type { FilaStock } from "@/lib/stock";

/**
 * Lo "propio" de un producto, en su ficha: si se arma partiendo otro, cuánto
 * rinde y cuánto deja cada bolsón; y si no, el botón para fraccionarlo.
 *
 * La carga grande de estos datos la hace el asistente (sabe cuántas bolsitas
 * salen de cada bolsón y busca las fotos). Esta pantalla es para MIRAR la
 * cuenta y corregir el rinde cuando no dio lo que se esperaba, no para cargar
 * a mano producto por producto.
 */
export default function ProductoPropio({ fila }: { fila: FilaStock }) {
  return (
    <section className="mt-3 space-y-3 border-t border-linea pt-3">
      {fila.fraccion ? <Fraccionado fila={fila} /> : <Fraccionar fila={fila} />}
      {fila.codigoBarras && fila.precioVentaCentavos != null && (
        <EtiquetasCodigo
          nombre={fila.nombre}
          codigo={fila.codigoBarras}
          precioCentavos={fila.precioVentaCentavos}
        />
      )}
    </section>
  );
}

/** Ya es propio: de dónde sale, cuánto rinde y la cuenta del bolsón. */
function Fraccionado({ fila }: { fila: FilaStock }) {
  const f = fila.fraccion!;
  const router = useRouter();
  const [rinde, setRinde] = useState(String(f.rinde));
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const numero = Number(rinde);
  const cambio = rinde.trim() !== String(f.rinde);

  /*
   * La pregunta que importa: ¿cuánto le gano a cada bolsón? Es lo que se
   * decide al armar las bolsitas —más chicas y más caras, o más grandes—, y
   * por bolsita los números son tan chicos que no se ve la diferencia.
   */
  const venta =
    fila.precioVentaCentavos != null ? fila.precioVentaCentavos * f.rinde : null;
  const ganancia =
    venta != null && f.costoOrigenCentavos != null
      ? venta - f.costoOrigenCentavos
      : null;
  const margen =
    venta != null && f.costoOrigenCentavos != null
      ? calcularMargen(f.costoOrigenCentavos, venta)
      : null;

  function guardar() {
    if (!Number.isInteger(numero) || numero < 1) {
      setError("Tiene que ser un número entero, 1 o más.");
      return;
    }
    setError(null);
    empezar(async () => {
      const r = await editarProducto(fila.id, {
        fraccionDeId: f.origenId,
        fraccionRinde: numero,
      });
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <div className="rounded-xl border border-linea bg-tarjeta p-3">
      <p className="text-sm">
        <span className="rounded bg-papel-hondo px-1.5 py-0.5 text-[0.7rem] font-medium text-tinta-suave">
          propio
        </span>{" "}
        Sale de <b>«{f.origen}»</b>
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span>De cada uno salen</span>
        <input
          value={rinde}
          inputMode="numeric"
          aria-label="Cuántos salen de uno"
          onChange={(e) => setRinde(e.target.value)}
          className="cifra w-20 rounded-lg border border-linea bg-white px-2 py-1.5 text-center"
        />
        {cambio && (
          <button
            type="button"
            onClick={guardar}
            disabled={pendiente}
            className="rounded-full bg-acento px-3 py-1.5 text-xs font-medium text-white disabled:opacity-45"
          >
            {pendiente ? "Guardando…" : "Guardar"}
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-deuda">{error}</p>}

      <dl className="cifra mt-3 space-y-1 rounded-lg bg-papel-hondo px-3 py-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="font-sans text-tinta-suave">Cada «{f.origen}» cuesta</dt>
          <dd>
            {f.costoOrigenCentavos != null
              ? formatearCentavos(f.costoOrigenCentavos)
              : "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="font-sans text-tinta-suave">
            Vendiendo los {f.rinde}
            {fila.precioVentaCentavos != null &&
              ` a ${formatearCentavos(fila.precioVentaCentavos)}`}
          </dt>
          <dd>{venta != null ? formatearCentavos(venta) : "—"}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-linea pt-1 font-medium">
          <dt className="font-sans">Te deja cada uno</dt>
          <dd className={ganancia != null && ganancia < 0 ? "text-deuda" : "text-pago"}>
            {ganancia != null ? formatearCentavos(ganancia) : "—"}
            {margen && (
              <span className="ml-1 text-xs font-normal text-tinta-suave">
                ({Math.round(margen.porcentaje)}%)
              </span>
            )}
          </dd>
        </div>
      </dl>
      {f.costoOrigenCentavos == null && (
        <p className="mt-1.5 text-xs text-tinta-suave">
          «{f.origen}» todavía no tiene costo: cuando cargues una compra suya,
          esta cuenta se completa sola.
        </p>
      )}
      {fila.precioVentaCentavos == null && (
        <p className="mt-1.5 text-xs text-tinta-suave">
          Ponele precio de venta arriba para ver cuánto deja.
        </p>
      )}
    </div>
  );
}

/** Todavía no es propio: armar uno nuevo partiendo de éste. */
function Fraccionar({ fila }: { fila: FilaStock }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState(`${fila.nombre} suelto`);
  const [rinde, setRinde] = useState("");
  const [precio, setPrecio] = useState("");
  const [conCodigo, setConCodigo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const numero = Number(rinde);
  const rindeBien = Number.isInteger(numero) && numero >= 1;
  const costoCadaUno =
    rindeBien && fila.costoRealCentavos != null
      ? Math.round(fila.costoRealCentavos / numero)
      : null;

  if (!abierto) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="rounded-full border border-linea px-3.5 py-1.5 text-xs font-medium"
        >
          Fraccionar
        </button>
        <span className="text-xs text-tinta-suave">
          Para venderlo partido: sueltos, bolsitas, por unidad.
        </span>
        {listo && <span className="text-xs text-pago">✓ Se creó «{listo}».</span>}
      </div>
    );
  }

  function crear(evento: React.FormEvent) {
    evento.preventDefault();
    if (!rindeBien) {
      setError("Decí cuántos salen de uno.");
      return;
    }
    const centavos = precio.trim() ? parsearMonto(precio) : null;
    if (precio.trim() && (centavos == null || centavos <= 0)) {
      setError("Ese precio no se entiende.");
      return;
    }
    setError(null);
    empezar(async () => {
      const r = await crearFraccionado({
        nombre,
        origenId: fila.id,
        rinde: numero,
        precioVentaCentavos: centavos,
        codigoPropio: conCodigo,
      });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setListo(r.datos.nombre);
      setAbierto(false);
      router.refresh();
    });
  }

  return (
    <form onSubmit={crear} className="space-y-2 rounded-xl border border-linea bg-tarjeta p-3">
      <p className="text-sm font-semibold">Fraccionar «{fila.nombre}»</p>
      <label className="block">
        <span className="text-xs text-tinta-suave">Cómo se llama lo que armás</span>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          className="mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs text-tinta-suave">¿Cuántos salen de uno?</span>
          <input
            value={rinde}
            inputMode="numeric"
            placeholder="ej: 10"
            onChange={(e) => setRinde(e.target.value)}
            className="cifra mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs text-tinta-suave">Precio de cada uno</span>
          <input
            value={precio}
            inputMode="decimal"
            placeholder="opcional"
            onChange={(e) => setPrecio(e.target.value)}
            className="cifra mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
          />
        </label>
      </div>
      <p className="text-xs text-tinta-suave">
        {costoCadaUno != null
          ? `Cada uno te va a costar ${formatearCentavos(costoCadaUno)}.`
          : fila.costoRealCentavos == null
            ? "Este producto todavía no tiene costo: se calcula cuando cargues una compra."
            : "Con cuántos salen, te digo cuánto cuesta cada uno."}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={conCodigo}
          onChange={(e) => setConCodigo(e.target.checked)}
          className="h-4 w-4 accent-acento"
        />
        Darle un código de barras propio para las etiquetas
      </label>
      {error && <p className="text-xs text-deuda">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pendiente}
          className="rounded-full bg-acento px-4 py-2 text-xs font-medium text-white disabled:opacity-45"
        >
          {pendiente ? "Creando…" : "Crear"}
        </button>
        <button
          type="button"
          onClick={() => setAbierto(false)}
          className="rounded-full px-4 py-2 text-xs text-tinta-suave"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
