"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import BarrasEan from "@/components/BarrasEan";
import { nombreParaEtiqueta } from "@/lib/etiquetas";
import { formatearCentavos } from "@/lib/plata";
import "./etiquetas.css";

/**
 * Etiquetas con el código de barras de UN producto, para pegar en cada
 * paquetito: las bolsitas de gomitas de $1.000 llevan todas la misma.
 *
 * Usa la misma hoja A4 de 24 que las etiquetas de precio, así se imprime en
 * el mismo papel y con la misma configuración de impresora.
 */
export default function EtiquetasCodigo({
  nombre,
  codigo,
  precioCentavos,
}: {
  nombre: string;
  codigo: string;
  precioCentavos: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [cantidad, setCantidad] = useState("24");
  const [corto, setCorto] = useState(() =>
    nombre.length <= 18 ? nombre : nombreParaEtiqueta(nombre).slice(0, 18),
  );
  const n = Math.min(240, Math.max(1, Math.round(Number(cantidad)) || 1));
  const hojas = Array.from({ length: Math.ceil(n / 24) }, (_, i) =>
    Math.min(24, n - i * 24),
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="rounded-full border border-acento px-3.5 py-1.5 text-xs font-medium text-acento"
      >
        Imprimir etiquetas con código
      </button>
      {abierto &&
        createPortal(
          <div
            className="etiquetas-editor"
            role="dialog"
            aria-modal="true"
            aria-label="Etiquetas con código"
            onKeyDown={(e) => {
              if (e.key === "Escape") setAbierto(false);
            }}
          >
            <div className="etiquetas-controles space-y-4">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">Etiquetas de «{nombre}»</h2>
                  <p className="mt-1 text-sm text-tinta-suave">
                    A4 apaisada · 6 × 3 cm · 24 por hoja · código {codigo}
                  </p>
                </div>
                <button
                  autoFocus
                  type="button"
                  onClick={() => setAbierto(false)}
                  className="rounded-lg border border-linea px-4 py-2"
                >
                  Volver
                </button>
              </header>
              <div className="flex flex-wrap items-end gap-4">
                <label className="block">
                  <span className="text-sm">¿Cuántas?</span>
                  <input
                    value={cantidad}
                    inputMode="numeric"
                    onChange={(e) => setCantidad(e.target.value)}
                    className="cifra mt-1 block w-24 rounded-lg border border-linea px-3 py-2"
                  />
                </label>
                <label className="block min-w-0 flex-1">
                  <span className="text-sm">Nombre en la etiqueta</span>
                  <input
                    value={corto}
                    maxLength={18}
                    onChange={(e) => setCorto(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-linea px-3 py-2"
                  />
                </label>
              </div>
              <div className="etiquetas-acciones">
                <p className="text-sm">
                  {n} etiquetas · {hojas.length} {hojas.length === 1 ? "hoja" : "hojas"}
                </p>
                <p className="text-xs text-tinta-suave">
                  Escala 100%, sin encabezados. Probá una hoja con el lector antes
                  de imprimir muchas.
                </p>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-lg bg-acento px-5 py-3 font-semibold text-white"
                >
                  Imprimir
                </button>
              </div>
            </div>
            <div className="etiquetas-vista">
              {hojas.map((cuantas, i) => (
                <div className="etiquetas-hoja" key={i}>
                  {Array.from({ length: cuantas }, (_, j) => (
                    <div className="etiqueta-codigo" key={j}>
                      <div className="etiqueta-valor">
                        {formatearCentavos(precioCentavos)}
                      </div>
                      <div className="etiqueta-nombre">{corto}</div>
                      <div className="etiqueta-barras">
                        <BarrasEan codigo={codigo} />
                        <span className="etiqueta-digitos">{codigo}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
