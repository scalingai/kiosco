"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ajustarStock,
  anularAjusteDeStock,
  contarStock,
  editarProducto,
  historialDelProducto,
} from "@/app/acciones";
import Boton from "@/components/ui/Boton";
import Campo from "@/components/ui/Campo";
import Segmentado from "@/components/ui/Segmentado";
import {
  formatearExistencia,
  MOTIVOS_AJUSTE,
  type TipoAjuste,
} from "@/lib/existencias";
import type { FilaStock, MovimientoDeStock } from "@/lib/stock";

const NOMBRE_MOVIMIENTO: Record<MovimientoDeStock["tipo"], string> = {
  conteo: "Conteo",
  compra: "Compra",
  venta: "Venta",
  ...MOTIVOS_AJUSTE,
};

function cuando(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/**
 * Cuánto hay de un producto, en su ficha: el número, de dónde sale, el mínimo,
 * y los dos gestos que lo corrigen —contar y anotar lo que se fue sin pasar
 * por la caja—.
 *
 * La historia está abajo a propósito: «hay 7» es un número que hay que creer,
 * y con la lista de compras, ventas y conteos se puede seguir la cuenta.
 */
export default function StockDelProducto({ fila }: { fila: FilaStock }) {
  if (fila.hayDeOrigen) {
    return (
      <section className="mb-3 border-b border-linea pb-3 text-sm">
        <h3 className="font-medium">Stock</h3>
        <p className="mt-1 text-tinta-suave">
          Se arma de «{fila.fraccion?.origen}». Con lo que queda salen{" "}
          <span className="cifra font-medium text-tinta">
            {fila.hay != null ? formatearExistencia(fila.hay) : "—"}
          </span>
          . Cada uno que se vende descuenta 1/{fila.fraccion?.rinde} del origen: para
          corregirlo, contá «{fila.fraccion?.origen}».
        </p>
      </section>
    );
  }
  return <Contable key={fila.id + ":" + (fila.hay ?? "")} fila={fila} />;
}

function Contable({ fila }: { fila: FilaStock }) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [contado, setContado] = useState("");
  const [motivo, setMotivo] = useState<TipoAjuste>("rotura");
  const [cuantas, setCuantas] = useState("");
  const [nota, setNota] = useState("");
  const [minimo, setMinimo] = useState(
    fila.stockMinimo != null ? String(fila.stockMinimo) : "",
  );
  const [historia, setHistoria] = useState<MovimientoDeStock[] | null>(null);

  useEffect(() => {
    let vivo = true;
    historialDelProducto(fila.id).then((r) => {
      if (vivo) setHistoria(r.ok ? r.datos : []);
    });
    return () => {
      vivo = false;
    };
  }, [fila.id, fila.hay]);

  function hacer(accion: () => Promise<{ ok: boolean; error?: string }>, limpiar: () => void) {
    setError(null);
    empezar(async () => {
      const r = await accion();
      if (!r.ok) {
        setError(r.error ?? "No se pudo guardar");
        return;
      }
      limpiar();
      router.refresh();
    });
  }

  const n = Number(contado);
  const puedeContar = contado.trim() !== "" && Number.isInteger(n) && n >= 0;
  const c = Number(cuantas);
  const puedeAjustar =
    cuantas.trim() !== "" &&
    Number.isInteger(c) &&
    c !== 0 &&
    (motivo !== "otro" || nota.trim() !== "");
  const minimoNuevo = minimo.trim() === "" ? null : Number(minimo);
  const cambioMinimo = (minimoNuevo ?? null) !== (fila.stockMinimo ?? null);

  return (
    <section className="mb-3 space-y-3 border-b border-linea pb-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">Stock</h3>
        <p className="text-right">
          <span
            className={
              "cifra text-xl font-semibold " +
              (fila.bajoMinimo || (fila.hay != null && fila.hay < 0) ? "text-deuda" : "")
            }
          >
            {fila.hay != null ? formatearExistencia(fila.hay) : "—"}
          </span>
          <span className="ml-1.5 text-xs text-tinta-suave">
            {fila.hay == null
              ? "nunca se contó ni se compró"
              : fila.hayBase === "conteo" && fila.contadoEn
                ? `contado el ${cuando(fila.contadoEn)}, más compras y ventas`
                : "sólo por compras y ventas: todavía no se contó"}
          </span>
        </p>
      </div>

      {fila.hay != null && fila.hay < 0 && (
        <p className="rounded-control bg-deuda-tenue px-3 py-2 text-xs text-deuda">
          Da negativo: se vendió más de lo que entró. Falta cargar una compra, o
          hay que contarlo.
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <Campo
          rotulo="Conté"
          numerico
          inputMode="numeric"
          tamano="medio"
          placeholder="¿cuántos hay?"
          value={contado}
          onChange={(e) => setContado(e.target.value)}
          ayuda="Pisa la cuenta: desde ahora parte de este número."
        />
        <Boton
          variante="secundario"
          tamano="medio"
          disabled={!puedeContar}
          cargando={pendiente}
          onClick={() =>
            hacer(
              () => contarStock([{ productoId: fila.id, cantidad: n }]),
              () => setContado(""),
            )
          }
        >
          Guardar conteo
        </Boton>
      </div>

      <div className="space-y-2">
        <p className="font-medium">Se fue sin venderse</p>
        <Segmentado
          etiqueta="Motivo"
          tamano="chico"
          opciones={(Object.keys(MOTIVOS_AJUSTE) as TipoAjuste[]).map((m) => ({
            valor: m,
            texto: MOTIVOS_AJUSTE[m],
          }))}
          valor={motivo}
          alCambiar={setMotivo}
        />
        <div className="grid gap-2 sm:grid-cols-[7rem_1fr_auto] sm:items-end">
          <Campo
            rotulo="Cuántas"
            numerico
            inputMode="numeric"
            placeholder={motivo === "otro" ? "+2 / −2" : "3"}
            value={cuantas}
            onChange={(e) => setCuantas(e.target.value)}
          />
          <Campo
            rotulo={motivo === "otro" ? "Qué pasó (obligatorio)" : "Nota"}
            placeholder={motivo === "otro" ? "qué pasó" : "opcional"}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
          <Boton
            variante="secundario"
            tamano="medio"
            disabled={!puedeAjustar}
            cargando={pendiente}
            onClick={() =>
              hacer(
                () => ajustarStock({ productoId: fila.id, tipo: motivo, cantidad: c, nota }),
                () => {
                  setCuantas("");
                  setNota("");
                },
              )
            }
          >
            Anotar
          </Boton>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <Campo
          rotulo="Mínimo"
          numerico
          inputMode="numeric"
          placeholder="sin mínimo"
          value={minimo}
          onChange={(e) => setMinimo(e.target.value)}
          ayuda="Con esto o menos, aparece en «hay que pedir»."
        />
        <Boton
          variante="secundario"
          tamano="medio"
          disabled={!cambioMinimo}
          cargando={pendiente}
          onClick={() =>
            hacer(
              () => editarProducto(fila.id, { stockMinimo: minimoNuevo }),
              () => {},
            )
          }
        >
          Guardar mínimo
        </Boton>
      </div>

      {error && (
        <p className="rounded-control bg-deuda-tenue px-3 py-2 text-xs text-deuda">{error}</p>
      )}

      <div>
        <p className="mb-1 font-medium">Movimientos</p>
        {historia == null ? (
          <p className="text-xs text-tinta-suave">Cargando…</p>
        ) : historia.length === 0 ? (
          <p className="text-xs text-tinta-suave">Todavía no hay movimientos.</p>
        ) : (
          <ul className="divide-y divide-linea rounded-control border border-linea">
            {historia.map((m, i) => (
              <li
                key={(m.id ?? m.tipo) + i}
                className={
                  "flex items-center gap-2 px-3 py-1.5 text-xs " +
                  (m.anulado ? "text-tinta-suave line-through" : "")
                }
              >
                <span className="w-[5.5rem] shrink-0 whitespace-nowrap text-tinta-suave">{cuando(m.en)}</span>
                <span className="w-24 shrink-0">{NOMBRE_MOVIMIENTO[m.tipo]}</span>
                <span className="min-w-0 flex-1 truncate text-tinta-suave">{m.detalle}</span>
                <span
                  className={
                    "cifra w-14 shrink-0 text-right font-medium " +
                    (m.tipo === "conteo" ? "" : m.cantidad < 0 ? "text-deuda" : "text-pago")
                  }
                >
                  {m.tipo === "conteo"
                    ? `= ${formatearExistencia(m.cantidad)}`
                    : (m.cantidad > 0 ? "+" : "") + formatearExistencia(m.cantidad)}
                </span>
                {m.id && !m.anulado ? (
                  <button
                    type="button"
                    className="shrink-0 text-tinta-suave hover:text-deuda"
                    title="Anular (la fila queda)"
                    aria-label="Anular este movimiento"
                    onClick={() => hacer(() => anularAjusteDeStock(m.id!), () => {})}
                  >
                    ×
                  </button>
                ) : (
                  <span className="w-[0.6rem] shrink-0" />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
