"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { guardarCompra } from "@/app/acciones";
import EditorRenglones from "@/components/EditorRenglones";
import RepartoDePago, {
  mediosUsados,
  montoDe,
  montosVacios,
  sumarMontos,
  type MontosPorMedio,
} from "@/components/RepartoDePago";
import SelectorNombre from "@/components/SelectorNombre";
import { AVISO_TARDANZA, conLimiteDeTiempo } from "@/lib/espera";
import {
  aRenglonesAGuardar,
  costoConIva,
  netoDelRenglon,
  renglonVacio,
  renglonesCargados,
  RenglonInvalido,
  repartirPago,
  sumarRenglones,
  type MedioPago,
  type RenglonBorrador,
} from "@/lib/negocio";
import { normalizarNombre } from "@/lib/nombres";
import { centavosAPesos, formatearCentavos, parsearMonto } from "@/lib/plata";
import { Nada } from "@/components/Tabla";

/** Lo escrito en cada medio, listo para `repartirPago`. */
function montosComoPagos(montos: MontosPorMedio) {
  return (Object.keys(montos) as MedioPago[]).map((medio) => ({
    medio,
    importeCentavos: montos[medio].trim()
      ? (parsearMonto(montos[medio]) ?? 0)
      : 0,
  }));
}

type Proveedor = { id: string; nombre: string };
type Producto = {
  id: string;
  nombre: string;
  precioVentaCentavos: number | null;
  multiplicadorMilesimas: number | null;
};

/**
 * Lo que trajo el proveedor. Las dos fechas están separadas a propósito:
 * `fecha` es cuándo llegó la mercadería y `pagadoEn` cuándo salió la plata. Una
 * compra a cuenta se anota hoy y recién impacta la caja el día que se paga.
 */
export default function FormCompra({
  fecha,
  proveedores,
  productos,
  proveedorInicial,
  alGuardar,
}: {
  fecha: string;
  proveedores: Proveedor[];
  /** los productos que ya existen, para elegir en vez de re-escribir */
  productos: Producto[];
  /** cuando el formulario se abre desde la ficha de un proveedor */
  proveedorInicial?: string;
  alGuardar?: () => void;
}) {
  const router = useRouter();
  const [nombre, setNombre] = useState(proveedorInicial ?? "");
  const [items, setItems] = useState<RenglonBorrador[]>([renglonVacio()]);
  const [monto, setMonto] = useState("");
  const [descuento, setDescuento] = useState("");
  const [descuentoNota, setDescuentoNota] = useState("");
  const [comprobante, setComprobante] = useState("");
  const [nota, setNota] = useState("");
  const [cuando, setCuando] = useState(fecha);
  const [pago, setPago] = useState<"ahora" | "cuenta">("ahora");
  const [fechaPago, setFechaPago] = useState(fecha);
  const [montos, setMontos] = useState<MontosPorMedio>(montosVacios());
  const [enBlanco, setEnBlanco] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Sólo para el placeholder: si no ponés total, esto es lo que se anota.
  let suma = 0;
  try {
    suma = sumarRenglones(aRenglonesAGuardar(items));
  } catch {
    suma = 0;
  }

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    setError(null);

    if (!nombre.trim()) {
      setError("Falta el proveedor.");
      return;
    }

    let itemsAGuardar;
    try {
      itemsAGuardar = aRenglonesAGuardar(items);
    } catch (problema) {
      setError(
        problema instanceof RenglonInvalido
          ? problema.message
          : "Revisá los renglones.",
      );
      return;
    }

    let descuentoCentavos: number | null = null;
    if (descuento.trim()) {
      descuentoCentavos = parsearMonto(descuento);
      if (descuentoCentavos == null || descuentoCentavos <= 0) {
        setError("Revisá el descuento de la factura.");
        return;
      }
    }

    let montoCentavos: number | null = null;
    if (monto.trim()) {
      montoCentavos = parsearMonto(monto);
      if (montoCentavos == null || montoCentavos <= 0) {
        setError("Poné un total mayor a cero, o dejalo vacío.");
        return;
      }
    }
    if (montoCentavos == null && !itemsAGuardar.length) {
      setError("Anotá el total de la factura o al menos un renglón.");
      return;
    }

    // Si lo escrito coincide con uno de la lista, mandamos su id. Se compara
    // normalizado —sin acentos ni signos— así "Coca Cola" encuentra a
    // "Coca-Cola" en vez de crear un proveedor nuevo por un guion.
    const coincide = proveedores.find(
      (p) => normalizarNombre(p.nombre) === normalizarNombre(nombre),
    );

    /*
     * Con qué se pagó sale de lo escrito en los tres campos, sin ningún modo
     * que declarar: uno solo con plata es un pago simple, dos o tres es un
     * reparto, y ninguno es todo en efectivo (lo más común, y por eso el
     * default). Se valida acá para decirlo con el formulario a la vista; el
     * servidor lo vuelve a validar igual, que es donde no se negocia.
     */
    const totalReal =
      montoCentavos ??
      Math.max(0, sumarRenglones(itemsAGuardar) - (descuentoCentavos ?? 0));
    const usados = mediosUsados(montos);
    let medio: MedioPago = usados[0] ?? "efectivo";
    let reparto;

    if (pago === "ahora" && usados.length) {
      if (sumarMontos(montos) !== totalReal) {
        setError(
          `Los medios suman ${formatearCentavos(sumarMontos(montos))} y la ` +
            `compra es ${formatearCentavos(totalReal)}. Tienen que dar lo mismo.`,
        );
        return;
      }
      if (usados.length > 1) {
        // El medio de la compra queda en el que más plata movió: es lo que se
        // muestra de un vistazo cuando no hay lugar para los tres.
        medio = usados.reduce((mayor, m) =>
          montoDe(montos, m) > montoDe(montos, mayor) ? m : mayor,
        );
        try {
          reparto = repartirPago(montosComoPagos(montos), totalReal) ?? undefined;
        } catch (problema) {
          setError(
            problema instanceof Error ? problema.message : "Revisá el reparto.",
          );
          return;
        }
      }
    }

    setGuardando(true);
    const espera = await conLimiteDeTiempo(
      guardarCompra({
        proveedorId: coincide?.id,
        nombreProveedor: coincide ? undefined : nombre.trim(),
        montoCentavos,
        items: itemsAGuardar,
        fecha: cuando,
        pagadoEn: pago === "ahora" ? fechaPago : null,
        medio: pago === "ahora" ? medio : null,
        pagos: pago === "ahora" ? reparto : undefined,
        comprobante,
        nota,
        descuentoCentavos,
        descuentoNota,
        enBlanco,
      }),
    );
    setGuardando(false);

    if (espera.venció) {
      setError(AVISO_TARDANZA);
      return;
    }
    if (!espera.valor.ok) {
      setError(espera.valor.error);
      return;
    }

    setNombre(proveedorInicial ?? "");
    setMonto("");
    setComprobante("");
    setDescuento("");
    setDescuentoNota("");
    setNota("");
    setItems([renglonVacio()]);
    setMontos(montosVacios());
    router.refresh();
    alGuardar?.();
  }

  /*
   * Contra qué se reparte el pago: el total declarado si lo escribiste, y si no
   * la suma de los renglones. Es el mismo número que va a guardar el servidor,
   * así que lo que dice la pantalla y lo que valida la base no pueden discrepar.
   */
  const descuentoDeLaFactura = descuento.trim()
    ? (parsearMonto(descuento) ?? 0)
    : 0;
  const totalDeLaCompra = monto.trim()
    ? (parsearMonto(monto) ?? 0)
    : Math.max(0, suma - descuentoDeLaFactura);

  const proveedorNuevo =
    nombre.trim().length > 0 &&
    !proveedores.some(
      (p) => normalizarNombre(p.nombre) === normalizarNombre(nombre),
    );

  const sinPrecioYSinTotal =
    !monto.trim() && renglonesCargados(items).some((i) => !i.importe.trim());

  /* ── El cuadre contra el papel ──────────────────────────────────────── */

  let guardables: ReturnType<typeof aRenglonesAGuardar> = [];
  try {
    guardables = aRenglonesAGuardar(items);
  } catch {
    guardables = [];
  }
  const bruto = guardables.reduce((t, r) => t + (r.importeCentavos ?? 0), 0);
  const descuentosDeRenglon = guardables.reduce(
    (t, r) =>
      t +
      (r.importeCentavos != null
        ? r.importeCentavos - (netoDelRenglon(r) ?? 0)
        : 0),
    0,
  );
  const calculado = Math.max(0, suma - descuentoDeLaFactura);
  const conIva = costoConIva(calculado, true);
  const declarado = monto.trim() ? parsearMonto(monto) : null;
  const sinImporte = guardables.filter((r) => r.importeCentavos == null).length;
  // El IVA del mayorista se redondea sobre el total y no renglón por
  // renglón: un peso de diferencia por renglón no es un error de carga.
  const tolerancia = 100 * Math.max(1, guardables.length);

  type Veredicto = { tono: "pago" | "deuda" | "espera"; texto: string } | null;
  const veredicto: Veredicto = (() => {
    if (calculado <= 0) return null;
    if (declarado == null) {
      return enBlanco
        ? {
            tono: "espera",
            texto: `Sin el total de la factura se anota ${formatearCentavos(calculado)}, que es SIN IVA. Si pagaste la factura con IVA, poné ese total.`,
          }
        : null;
    }
    if (declarado === calculado) {
      return { tono: "pago", texto: "Cuadra: los renglones dan lo mismo que la factura." };
    }
    if (enBlanco && Math.abs(declarado - conIva) <= tolerancia) {
      return {
        tono: "pago",
        texto: "Cuadra: los renglones más el 21% de IVA dan lo que dice la factura.",
      };
    }
    const diferencia = declarado - calculado;
    return {
      tono: "deuda",
      texto:
        `No cuadra: la factura dice ${formatearCentavos(declarado)} y los renglones dan ${formatearCentavos(calculado)}` +
        (enBlanco ? ` (${formatearCentavos(conIva)} con IVA)` : "") +
        `. Diferencia: ${diferencia > 0 ? "" : "−"}${formatearCentavos(Math.abs(diferencia))}. ` +
        (sinImporte > 0
          ? `Hay ${sinImporte === 1 ? "un renglón" : sinImporte + " renglones"} sin precio.`
          : "Revisá si falta un renglón o un precio."),
    };
  })();

  const CAMPO = "mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm";

  return (
    <form
      onSubmit={enviar}
      /*
       * Enter NO manda la compra. En el celular la tecla "Ir" del teclado
       * numérico está donde se busca "siguiente", y una compra a medio cargar
       * se iba con la mitad de los renglones. Se anota con el botón, que es
       * una decisión; los renglones usan Enter para pasar de campo.
       */
      onKeyDown={(e) => {
        if (
          e.key === "Enter" &&
          (e.target as HTMLElement).tagName === "INPUT"
        ) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      {/* La cabecera de la factura: de quién, cuándo y qué número. */}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem]">
        <label className="block">
          <span className="text-xs text-tinta-suave">Proveedor</span>
          <div className="mt-1">
            <SelectorNombre
              valor={nombre}
              alCambiar={(texto) => setNombre(texto)}
              opciones={proveedores}
              queEs="Proveedor"
              placeholder="Nombre del proveedor"
              autoFocus={!proveedorInicial}
            />
          </div>
          {proveedorNuevo && (
            <span className="mt-1 block text-xs text-tinta-suave">
              Proveedor nuevo. Si ya le comprabas, elegilo de la lista.
            </span>
          )}
        </label>

        <div className="grid grid-cols-2 gap-3 sm:contents">
          <label className="block">
            <span className="text-xs text-tinta-suave">Llegó el</span>
            <input
              type="date"
              value={cuando}
              onChange={(e) => setCuando(e.target.value)}
              className={"cifra " + CAMPO}
            />
          </label>

          <label className="block">
            <span className="text-xs text-tinta-suave">Factura N.º</span>
            <input
              value={comprobante}
              placeholder="opcional"
              onChange={(e) => setComprobante(e.target.value)}
              className={CAMPO}
            />
          </label>
        </div>
      </div>

      {/*
        Cambia el costo, no un rótulo: en blanco el mayorista factura + IVA, así
        que lo que sale de verdad cada unidad es el importe por 1,21.

        Va ANTES de los renglones porque es la decisión de la que dependen todos
        los números de abajo: el costo por unidad y el precio sugerido de cada
        producto se leen mientras se carga la factura.
      */}
      <div
        role="group"
        aria-label="Cómo se compró"
        className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
      >
        <div className="inline-flex rounded-lg bg-papel-hondo p-0.5">
          {[
            { valor: true, texto: "En blanco" },
            { valor: false, texto: "En negro" },
          ].map((o) => (
            <button
              key={o.texto}
              type="button"
              aria-pressed={enBlanco === o.valor}
              onClick={() => setEnBlanco(o.valor)}
              className={
                "rounded-md px-4 py-1.5 text-sm transition-colors " +
                (enBlanco === o.valor
                  ? "bg-acento font-medium text-white shadow-sm"
                  : "text-tinta-suave hover:text-tinta")
              }
            >
              {o.texto}
            </button>
          ))}
        </div>
        <span className="text-xs text-tinta-suave">
          {enBlanco
            ? "Con factura: el costo de cada producto es el importe + 21% de IVA."
            : "Sin factura: el importe ya es el costo."}
        </span>
      </div>

      <EditorRenglones
        renglones={items}
        onCambio={setItems}
        productos={productos}
        enBlanco={enBlanco}
      />

      {/*
        El cuadre. Es lo que se hace con la factura en la mano: sumar los
        renglones, restar el descuento y ver si da lo que dice el papel. Antes
        el total de la factura era un campo suelto "opcional" y la suma un
        texto gris arriba a la derecha: si no daba, no había forma de enterarse
        sin hacer la cuenta de cabeza.
      */}
      <section
        aria-label="Cuadre con la factura"
        className="rounded-xl border border-linea bg-tarjeta px-3 py-2.5"
      >
        <dl className="cifra space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="font-sans text-tinta-suave">
              Renglones
              {guardables.length > 0 && ` (${guardables.length})`}
            </dt>
            <dd>{bruto > 0 ? formatearCentavos(bruto) : <Nada />}</dd>
          </div>
          {descuentosDeRenglon > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="font-sans text-tinta-suave">Descuentos de renglón</dt>
              <dd className="text-pago">−{formatearCentavos(descuentosDeRenglon)}</dd>
            </div>
          )}
          <div className="flex items-start justify-between gap-3">
            {/* El descuento de toda la factura. El de un producto puntual va en
                su renglón: son cosas distintas y se cargan donde aparecen. */}
            <dt className="pt-1.5 font-sans text-tinta-suave">
              Descuento de la factura
              <span className="block text-[0.7rem]">
                baja lo que pagaste, no el precio de venta
              </span>
            </dt>
            <dd className="w-36 shrink-0 space-y-1">
              <input
                value={descuento}
                inputMode="decimal"
                placeholder="—"
                aria-label="Descuento de la factura"
                onChange={(e) => setDescuento(e.target.value)}
                className="cifra w-full rounded-lg border border-linea bg-white px-2 py-1.5 text-right text-sm"
              />
              {descuento.trim() && (
                <input
                  value={descuentoNota}
                  placeholder="por qué: promo, contado…"
                  aria-label="Por qué el descuento"
                  onChange={(e) => setDescuentoNota(e.target.value)}
                  className="w-full rounded-lg border border-linea bg-white px-2 py-1 font-sans text-xs"
                />
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-linea pt-1.5 font-medium">
            <dt className="font-sans">Dan los renglones</dt>
            <dd>{calculado > 0 ? formatearCentavos(calculado) : <Nada />}</dd>
          </div>
          {enBlanco && calculado > 0 && (
            <div className="flex justify-between gap-3 text-tinta-suave">
              <dt className="font-sans">con 21% de IVA</dt>
              <dd>{formatearCentavos(conIva)}</dd>
            </div>
          )}
          <div className="flex items-start justify-between gap-3 pt-1">
            <dt className="pt-1.5 font-sans font-medium">
              Total de la factura
              <span className="block text-[0.7rem] font-normal text-tinta-suave">
                {monto.trim()
                  ? "vale este, no la suma"
                  : "vacío usa lo que dan los renglones"}
              </span>
            </dt>
            <dd className="w-36 shrink-0">
              <input
                value={monto}
                inputMode="decimal"
                placeholder={calculado > 0 ? String(centavosAPesos(calculado)) : "lo que dice el papel"}
                aria-label="Total de la factura"
                onChange={(e) => setMonto(e.target.value)}
                className="cifra w-full rounded-lg border border-linea-fuerte bg-white px-2 py-1.5 text-right text-base font-medium"
              />
              {enBlanco && !monto.trim() && calculado > 0 && (
                <button
                  type="button"
                  onClick={() => setMonto(String(centavosAPesos(conIva)))}
                  className="mt-1 block w-full text-right font-sans text-xs text-acento underline underline-offset-2"
                >
                  usar {formatearCentavos(conIva)} con IVA
                </button>
              )}
            </dd>
          </div>
        </dl>

        {veredicto && (
          <p
            role="status"
            className={
              "mt-2 rounded-lg px-3 py-2 text-sm " +
              (veredicto.tono === "pago"
                ? "bg-pago-tenue text-pago"
                : veredicto.tono === "deuda"
                  ? "bg-deuda-tenue text-deuda"
                  : "bg-amber-100 text-amber-800")
            }
          >
            {veredicto.tono === "pago" && "✓ "}
            {veredicto.texto}
          </p>
        )}
      </section>

      <fieldset className="rounded-xl border border-linea bg-tarjeta px-3 py-2.5">
        <legend className="px-1 text-xs text-tinta-suave">Cómo se paga</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="pago"
              checked={pago === "ahora"}
              onChange={() => setPago("ahora")}
            />
            Se pagó
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="pago"
              checked={pago === "cuenta"}
              onChange={() => setPago("cuenta")}
            />
            Queda a cuenta
          </label>
        </div>

        {pago === "ahora" ? (
          <div className="mt-2 space-y-2">
            <label className="block">
              <span className="text-xs text-tinta-suave">Día en que se pagó</span>
              <input
                type="date"
                value={fechaPago}
                onChange={(e) => setFechaPago(e.target.value)}
                className="cifra mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm sm:w-48"
              />
            </label>
            <RepartoDePago
              montos={montos}
              alCambiar={setMontos}
              totalCentavos={totalDeLaCompra}
            />
          </div>
        ) : (
          <p className="mt-2 text-xs text-tinta-suave">
            No toca la caja de ningún día hasta que la marques pagada. Mientras
            tanto figura como deuda con el proveedor.
          </p>
        )}
      </fieldset>

      <div>
        <label className="block">
          <span className="text-xs text-tinta-suave">Nota</span>
          <input
            value={nota}
            placeholder="opcional"
            onChange={(e) => setNota(e.target.value)}
            className="mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
          />
        </label>
      </div>

      {sinPrecioYSinTotal && (
        <p className="rounded-lg bg-deuda-tenue px-3 py-2 text-sm text-deuda">
          Hay renglones sin importe y no pusiste el total de la factura: quedan
          anotados, pero ese total todavía no es el total.
        </p>
      )}

      {error && (
        <p className="rounded-lg bg-deuda-tenue px-3 py-2 text-sm text-deuda">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={guardando}
        className="w-full rounded-full bg-acento px-5 py-3 text-sm font-medium text-white disabled:opacity-45 sm:w-auto"
      >
        {guardando
          ? "Anotando…"
          : totalDeLaCompra > 0
            ? `Anotar compra · ${formatearCentavos(totalDeLaCompra)}`
            : "Anotar compra"}
      </button>
    </form>
  );
}
