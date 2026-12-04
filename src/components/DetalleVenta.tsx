"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { corregirVenta } from "@/app/acciones";
import BotonAnularFila from "@/components/BotonAnularFila";
import { Miniatura } from "@/components/FotosVenta";
import Hoja from "@/components/Hoja";
import Aviso from "@/components/ui/Aviso";
import Boton from "@/components/ui/Boton";
import Segmentado from "@/components/ui/Segmentado";
import { ETIQUETA_MEDIO, MEDIOS, type MedioPago } from "@/lib/negocio";
import { formatearCentavos } from "@/lib/plata";
import type { FilaVenta } from "@/lib/ventas";

const CUANDO = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * La venta abierta: qué se llevó, con foto, a cuánto y cómo pagó.
 *
 * Se corrige la nota y —si se cobró con un solo medio— el medio, que es el
 * error de todos los días («era Mercado Pago, no efectivo»). Lo que se llevó
 * no se edita acá: cambia stock y ganancia, y eso se arregla anulando y
 * cargando de nuevo, que deja rastro.
 */
export default function DetalleVenta({
  venta,
  onCerrar,
}: {
  venta: FilaVenta | null;
  onCerrar: () => void;
}) {
  return (
    <Hoja abierta={venta !== null} titulo="Detalle de la venta" onCerrar={onCerrar}>
      {/* La key reinicia el formulario al abrir otra venta. */}
      {venta && <Contenido key={venta.id} venta={venta} onCerrar={onCerrar} />}
    </Hoja>
  );
}

function Contenido({ venta, onCerrar }: { venta: FilaVenta; onCerrar: () => void }) {
  const router = useRouter();
  const medios = Object.keys(venta.porMedio) as MedioPago[];
  const unSoloMedio = medios.length === 1 ? medios[0] : null;
  const editable = !venta.anulada && !venta.pendiente;

  const [nota, setNota] = useState(venta.nota ?? "");
  const [medio, setMedio] = useState<MedioPago | null>(unSoloMedio);
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();

  const cambio =
    (nota.trim() || null) !== venta.nota || (medio !== null && medio !== unSoloMedio);

  function guardar() {
    setError(null);
    empezar(async () => {
      const r = await corregirVenta(venta.id, {
        nota: nota.trim() || null,
        medio: medio ?? undefined,
      });
      if (!r.ok) return setError(r.error);
      router.refresh();
      onCerrar();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm capitalize text-tinta-suave">{CUANDO.format(venta.cuando)}</p>
        <p className="cifra text-2xl font-semibold">
          {formatearCentavos(venta.totalCentavos)}
        </p>
      </div>

      {venta.anulada && <Aviso tono="error">Esta venta está anulada: ya no suma.</Aviso>}
      {venta.pendiente && (
        <Aviso tono="info">
          Esperando el cobro: se puede corregir cuando entre.
        </Aviso>
      )}

      <section>
        <h3 className="mb-2 text-xs uppercase tracking-wide text-tinta-suave">Qué se llevó</h3>
        {venta.items.length === 0 ? (
          <p className="text-sm text-tinta-suave">
            Venta por total suelto: no dice qué se llevó.
          </p>
        ) : (
          <ul className="divide-y divide-linea/70">
            {venta.items.map((item, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <Miniatura item={item} tamano="h-12 w-12" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{item.descripcion}</p>
                  <p className="cifra text-xs text-tinta-suave">
                    {item.cantidad} ×{" "}
                    {item.precioCentavos === null
                      ? "sin precio"
                      : formatearCentavos(item.precioCentavos)}
                  </p>
                </div>
                <p className="cifra text-sm">
                  {item.precioCentavos === null
                    ? "—"
                    : formatearCentavos(item.cantidad * item.precioCentavos)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {venta.descuentoCentavos > 0 && (
          <p className="cifra mt-1 flex justify-between text-sm text-deuda">
            <span>Descuento</span>
            <span>−{formatearCentavos(venta.descuentoCentavos)}</span>
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-xs uppercase tracking-wide text-tinta-suave">Cómo pagó</h3>
        {editable && unSoloMedio ? (
          <Segmentado
            etiqueta="Medio de pago"
            tamano="medio"
            valor={medio ?? unSoloMedio}
            alCambiar={setMedio}
            opciones={MEDIOS.map((m) => ({ valor: m, texto: ETIQUETA_MEDIO[m] }))}
          />
        ) : (
          <ul className="space-y-1 text-sm">
            {medios.map((m) => (
              <li key={m} className="cifra flex justify-between">
                <span>{ETIQUETA_MEDIO[m]}</span>
                <span>{formatearCentavos(venta.porMedio[m] ?? 0)}</span>
              </li>
            ))}
          </ul>
        )}
        {venta.cliente && (
          <p className="mt-2 text-sm text-tinta-suave">Cliente: {venta.cliente.nombre}</p>
        )}
      </section>

      <section>
        <label className="mb-2 block text-xs uppercase tracking-wide text-tinta-suave" htmlFor="nota-venta">
          Nota
        </label>
        <textarea
          id="nota-venta"
          value={nota}
          disabled={!editable}
          onChange={(e) => setNota(e.target.value)}
          rows={2}
          placeholder="Ej: pagó con billete de $10.000"
          className="w-full rounded-control border border-linea bg-tarjeta px-3 py-2 text-sm disabled:opacity-60"
        />
      </section>

      {error && <Aviso tono="error">{error}</Aviso>}

      {editable && (
        <div className="flex items-center justify-between gap-3">
          <BotonAnularFila que="venta" id={venta.id} />
          <Boton onClick={guardar} disabled={!cambio || guardando}>
            {guardando ? "Guardando…" : "Guardar cambios"}
          </Boton>
        </div>
      )}
      {editable && (
        <p className="text-xs text-tinta-suave">
          ¿Se cargó otro producto o una cantidad mal? Anulala y cargala de nuevo:
          así el stock y la ganancia quedan bien.
        </p>
      )}
    </div>
  );
}
