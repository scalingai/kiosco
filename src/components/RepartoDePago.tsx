"use client";

import { useEffect, useState } from "react";
import { ETIQUETA_MEDIO, MEDIOS, type MedioPago } from "@/lib/negocio";
import { centavosAPesos, formatearCentavos, parsearMonto } from "@/lib/plata";

export type MontosPorMedio = Record<MedioPago, string>;

export function montosVacios(): MontosPorMedio {
  return { efectivo: "", mercadopago: "", banco: "" };
}

/** Lo escrito en un medio, en centavos. Vacío o ilegible es cero. */
export function montoDe(montos: MontosPorMedio, medio: MedioPago): number {
  const escrito = montos[medio].trim();
  if (!escrito) return 0;
  return parsearMonto(escrito) ?? 0;
}

/** Lo repartido en total. */
export function sumarMontos(montos: MontosPorMedio): number {
  return MEDIOS.reduce((total, medio) => total + montoDe(montos, medio), 0);
}

/** Los medios que tienen plata puesta. */
export function mediosUsados(montos: MontosPorMedio): MedioPago[] {
  return MEDIOS.filter((medio) => montoDe(montos, medio) > 0);
}

/** Cómo se dice cada medio en un botón chico. */
const CORTO: Record<MedioPago, string> = {
  efectivo: "Efectivo",
  mercadopago: "Mercado Pago",
  banco: "Banco",
};

/** Los billetes con los que probablemente paga, para no tipearlos. */
function billetesProbables(totalCentavos: number): number[] {
  const pesos = Math.ceil(totalCentavos / 100);
  const opciones = new Set<number>();
  for (const paso of [1_000, 2_000, 10_000, 20_000]) {
    const redondo = Math.ceil(pesos / paso) * paso;
    if (redondo > pesos) opciones.add(redondo);
  }
  return [...opciones].sort((a, b) => a - b).slice(0, 3);
}

const aTexto = (centavos: number) => String(centavosAPesos(Math.max(0, centavos)));

/**
 * Con qué se pagó.
 *
 * Lo normal es UN medio, y eso es un toque: tres botones grandes y el elegido
 * se lleva el total, sin escribir ningún monto (y si el carrito cambia, se
 * ajusta solo). Efectivo es el de siempre y viene marcado.
 *
 * Cuando se paga con dos o tres, «Pagar con otro medio» agrega un renglón.
 * Se escribe cuánto va por uno y el ÚLTIMO se completa solo con lo que falta:
 * antes había tres campos fijos con un botón «total» cada uno, y repartir
 * obligaba a restar de cabeza y escribir en dos lugares.
 *
 * Con `conVuelto`, pagando en efectivo se pregunta con cuánto paga y se dice
 * el vuelto. Es una cuenta para el mostrador: no se guarda.
 *
 * Todo sale de `montos` (el estado del padre): un medio con texto, aunque sea
 * "0", es un renglón. Así no hay un segundo estado que se desincronice
 * cuando el padre vacía el formulario después de guardar.
 */
export default function RepartoDePago({
  montos,
  alCambiar,
  totalCentavos,
  conVuelto = false,
}: {
  montos: MontosPorMedio;
  alCambiar: (montos: MontosPorMedio) => void;
  /** el total a cubrir */
  totalCentavos: number;
  /** pagando en efectivo, preguntar con cuánto paga y decir el vuelto */
  conVuelto?: boolean;
}) {
  const lineas = MEDIOS.filter((m) => montos[m] !== "");
  const dividido = lineas.length >= 2;
  // Un solo medio: el elegido, o efectivo si no se tocó nada.
  const elegido: MedioPago = lineas[0] ?? "efectivo";
  const repartido = sumarMontos(montos);
  const falta = totalCentavos - repartido;
  const [pagaCon, setPagaCon] = useState("");

  /*
   * Con un solo medio que no es efectivo, su monto ES el total: si el carrito
   * cambia después de elegirlo, se acompaña. (Efectivo solo se guarda vacío,
   * que el padre ya lee como "todo en efectivo".)
   */
  useEffect(() => {
    if (lineas.length !== 1) return;
    const unico = lineas[0];
    if (montoDe(montos, unico) !== totalCentavos && totalCentavos > 0) {
      alCambiar({ ...montosVacios(), [unico]: aTexto(totalCentavos) });
    }
  }, [lineas, montos, totalCentavos, alCambiar]);

  function elegirUno(medio: MedioPago) {
    alCambiar(
      medio === "efectivo"
        ? montosVacios()
        : { ...montosVacios(), [medio]: aTexto(totalCentavos) },
    );
  }

  function dividir() {
    const segundo = MEDIOS.find((m) => m !== elegido)!;
    alCambiar({
      ...montosVacios(),
      [elegido]: aTexto(totalCentavos),
      [segundo]: "0",
    });
  }

  function agregar() {
    const libre = MEDIOS.find((m) => montos[m] === "");
    if (!libre) return;
    alCambiar({ ...montos, [libre]: aTexto(falta) });
  }

  function sacar(medio: MedioPago) {
    const quedan = lineas.filter((m) => m !== medio);
    if (quedan.length === 1) elegirUno(quedan[0]);
    else alCambiar({ ...montos, [medio]: "" });
  }

  /** Escribir en un renglón: si no es el último, el último se completa. */
  function escribir(medio: MedioPago, texto: string) {
    const nuevo = { ...montos, [medio]: texto };
    const ultimo = lineas[lineas.length - 1];
    if (medio !== ultimo) {
      const otros = lineas
        .filter((m) => m !== ultimo)
        .reduce((t, m) => t + montoDe(nuevo, m), 0);
      nuevo[ultimo] = aTexto(totalCentavos - otros);
    }
    alCambiar(nuevo);
  }

  /* ── Un solo medio ────────────────────────────────────────────────── */
  if (!dividido) {
    const pagaConCentavos = pagaCon.trim() ? parsearMonto(pagaCon) : null;
    const vuelto =
      pagaConCentavos != null ? pagaConCentavos - totalCentavos : null;
    return (
      <div className="space-y-2.5">
        <div role="radiogroup" aria-label="Con qué paga" className="grid grid-cols-3 gap-1.5">
          {MEDIOS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={elegido === m}
              onClick={() => elegirUno(m)}
              className={
                "rounded-xl border px-2 py-2.5 text-sm transition-colors " +
                (elegido === m
                  ? "border-tinta bg-tinta font-medium text-white"
                  : "border-linea bg-tarjeta text-tinta hover:border-tinta-suave")
              }
            >
              {CORTO[m]}
            </button>
          ))}
        </div>

        {conVuelto && elegido === "efectivo" && totalCentavos > 0 && (
          <div className="rounded-xl bg-papel-hondo px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-tinta-suave">Paga con</span>
              <button
                type="button"
                onClick={() => setPagaCon(aTexto(totalCentavos))}
                className="rounded-full border border-linea bg-tarjeta px-2.5 py-1 text-xs"
              >
                Justo
              </button>
              {billetesProbables(totalCentavos).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setPagaCon(String(b))}
                  className="cifra rounded-full border border-linea bg-tarjeta px-2.5 py-1 text-xs"
                >
                  {formatearCentavos(b * 100)}
                </button>
              ))}
              <input
                value={pagaCon}
                inputMode="decimal"
                placeholder="otro"
                aria-label="Con cuánto paga"
                onChange={(e) => setPagaCon(e.target.value)}
                className="cifra w-20 min-w-0 flex-1 rounded-full border border-linea bg-white px-2.5 py-1 text-xs"
              />
            </div>
            {vuelto != null && (
              <p className="mt-2 flex items-baseline justify-between">
                <span className="text-sm text-tinta-suave">
                  {vuelto >= 0 ? "Vuelto" : "Le falta"}
                </span>
                <span
                  className={
                    "cifra text-2xl font-semibold " +
                    (vuelto >= 0 ? "text-tinta" : "text-deuda")
                  }
                >
                  {formatearCentavos(Math.abs(vuelto))}
                </span>
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={dividir}
          disabled={totalCentavos <= 0}
          className="text-sm text-acento underline-offset-4 hover:underline disabled:opacity-40"
        >
          + Pagar con dos medios
        </button>
      </div>
    );
  }

  /* ── Repartido ────────────────────────────────────────────────────── */
  const libres = MEDIOS.filter((m) => montos[m] === "");
  return (
    <div className="space-y-2">
      <p className="text-xs text-tinta-suave">
        Escribí cuánto va por cada uno: el último se completa solo.
      </p>
      <ul className="space-y-1.5">
        {lineas.map((m, i) => (
          <li key={m} className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-sm font-medium">{CORTO[m]}</span>
            <div className="flex min-w-0 flex-1 items-center rounded-xl border border-linea bg-white px-3 focus-within:border-acento">
              <span className="cifra text-sm text-tinta-suave">$</span>
              <input
                value={montos[m] === "0" ? "" : montos[m]}
                inputMode="decimal"
                placeholder="0"
                autoFocus={i === 0}
                aria-label={"Cuánto por " + ETIQUETA_MEDIO[m]}
                onChange={(e) => escribir(m, e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                className="cifra min-w-0 flex-1 bg-transparent px-2 py-2.5 text-right text-base outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => sacar(m)}
              aria-label={"Sacar " + ETIQUETA_MEDIO[m]}
              className="shrink-0 rounded-lg px-1.5 py-2 text-lg leading-none text-tinta-suave"
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {libres.length > 0 ? (
          <button
            type="button"
            onClick={agregar}
            className="text-sm text-acento underline-offset-4 hover:underline"
          >
            + Otro medio
          </button>
        ) : (
          <span />
        )}
        <p role="status" className="text-sm">
          {falta === 0 ? (
            <span className="text-pago">✓ Cubre el total</span>
          ) : falta > 0 ? (
            <span className="text-deuda">
              Falta <span className="cifra font-medium">{formatearCentavos(falta)}</span>
            </span>
          ) : (
            <span className="text-deuda">
              Sobra <span className="cifra font-medium">{formatearCentavos(-falta)}</span>
            </span>
          )}
        </p>
      </div>
    </div>
  );
}
