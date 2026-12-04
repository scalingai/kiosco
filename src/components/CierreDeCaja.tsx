"use client";

import { useState } from "react";
import Hoja from "@/components/Hoja";
import Boton from "@/components/ui/Boton";
import Campo from "@/components/ui/Campo";
import { formatearCentavos, parsearMonto } from "@/lib/plata";
import type { FilaVenta } from "@/lib/ventas";

/**
 * El arqueo del día: cuánto efectivo debería haber en el cajón contra lo que
 * se contó. Es una cuenta, no un registro: no guarda nada (todavía no existe
 * dónde), así que no reemplaza a nadie anotando el cierre.
 *
 * Sólo mira ventas en efectivo cobradas. Los gastos o compras pagados en
 * efectivo desde el cajón no se restan acá: por eso se pide aparte «lo que
 * salió del cajón», en vez de adivinarlo.
 */
export default function CierreDeCaja({ filas }: { filas: FilaVenta[] }) {
  const [abierta, setAbierta] = useState(false);
  const [fondo, setFondo] = useState("");
  const [salio, setSalio] = useState("");
  const [contado, setContado] = useState("");

  const vendido = filas
    .filter((f) => !f.anulada && !f.pendiente)
    .reduce((t, f) => t + (f.porMedio.efectivo ?? 0), 0);

  const esperado = (parsearMonto(fondo) ?? 0) + vendido - (parsearMonto(salio) ?? 0);
  const hay = parsearMonto(contado);
  const diferencia = hay === null ? null : hay - esperado;

  return (
    <>
      <Boton variante="secundario" tamano="medio" onClick={() => setAbierta(true)}>
        Cerrar caja
      </Boton>
      <Hoja abierta={abierta} titulo="Cierre de caja" onCerrar={() => setAbierta(false)}>
        <div className="space-y-4">
          <p className="cifra flex justify-between text-sm">
            <span>Vendido en efectivo hoy</span>
            <span className="font-medium">{formatearCentavos(vendido)}</span>
          </p>
          <Campo
            rotulo="Con cuánto abriste el cajón"
            prefijo="$"
            inputMode="decimal"
            value={fondo}
            onChange={(e) => setFondo(e.target.value)}
          />
          <Campo
            rotulo="Lo que salió del cajón"
            ayuda="Pagos a proveedores, gastos o retiros en efectivo"
            prefijo="$"
            inputMode="decimal"
            value={salio}
            onChange={(e) => setSalio(e.target.value)}
          />
          <p className="cifra flex justify-between border-t border-linea pt-3 text-sm">
            <span>Debería haber</span>
            <span className="font-semibold">{formatearCentavos(esperado)}</span>
          </p>
          <Campo
            rotulo="Lo que contaste"
            prefijo="$"
            inputMode="decimal"
            value={contado}
            onChange={(e) => setContado(e.target.value)}
          />
          {diferencia !== null && (
            <p
              className={
                "cifra rounded-superficie px-4 py-3 text-center text-lg font-semibold " +
                (diferencia === 0
                  ? "bg-pago/10 text-pago"
                  : diferencia < 0
                    ? "bg-deuda/10 text-deuda"
                    : "bg-papel-hondo")
              }
            >
              {diferencia === 0
                ? "Cierra justo"
                : diferencia < 0
                  ? `Faltan ${formatearCentavos(-diferencia)}`
                  : `Sobran ${formatearCentavos(diferencia)}`}
            </p>
          )}
        </div>
      </Hoja>
    </>
  );
}
