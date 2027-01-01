"use client";

import { useState, useSyncExternalStore } from "react";
import DetalleVenta from "@/components/DetalleVenta";
import { useBusquedaVentas } from "@/components/BusquedaVentas";
import { Miniatura, SinDetalle } from "@/components/FotosVenta";
import { normalizarNombre } from "@/lib/nombres";
import type { ProductoVendible } from "@/lib/stock";
import { Tilde } from "@/components/Pastilla";
import { IconoEfectivo, IconoPosnet, LogoMercadoPago } from "@/components/LogosDePago";
import { esRecargoPosnet } from "@/lib/carrito";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import { formatearCentavos } from "@/lib/plata";
import type { FilaVenta, ViaMp } from "@/lib/ventas";

const VIAS: ViaMp[] = ["transferencia", "qr", "debito", "credito"];
const ETIQUETA_VIA: Record<ViaMp, string> = {
  transferencia: "Transferencia",
  qr: "QR",
  debito: "Débito",
  credito: "Crédito",
};

const HORA = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const DIA_Y_HORA = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Una venta anulada se sigue viendo, pero apagada y tachada: ya no suma. */
function Apagable({ fila, children }: { fila: FilaVenta; children: React.ReactNode }) {
  return fila.anulada ? (
    <span className="text-tinta-suave line-through">{children}</span>
  ) : (
    <>{children}</>
  );
}

/** Lo que se llevó, sin el recargo del posnet: eso ya lo dice su columna. */
const mercaderia = (f: FilaVenta) => f.items.filter((i) => !esRecargoPosnet(i));

/**
 * Las tres columnas de cobro. El posnet cae en la cuenta de Mercado Pago pero
 * tiene la suya (Agus, 28/12): es la que cobra recargo y la que más comisión
 * deja. Banco no se usa nunca (Agus, 14/12).
 */
type Via = "efectivo" | "mercadopago" | "posnet";
const COBROS: { via: Via; titulo: string; icono: React.ReactNode }[] = [
  { via: "efectivo", titulo: "Efectivo", icono: <IconoEfectivo className="h-3.5 w-auto" /> },
  { via: "mercadopago", titulo: "Mercado Pago", icono: <LogoMercadoPago className="h-4 w-auto" /> },
  { via: "posnet", titulo: "Posnet", icono: <IconoPosnet className="h-4 w-auto" /> },
];

/** Cuánto de la venta entró por esa columna. */
function importePor(f: FilaVenta, via: Via): number {
  if (via === "efectivo") return f.porMedio.efectivo ?? 0;
  return f.conPosnet === (via === "posnet") ? (f.porMedio.mercadopago ?? 0) : 0;
}

/** En qué está el cobro: el color y el dibujo se leen de lejos, el texto de cerca. */
function EstadoDeCobro({ fila: f }: { fila: FilaVenta }) {
  const enMp = (f.porMedio.mercadopago ?? 0) > 0;
  const [tono, titulo, detalle] = f.anulada
    ? (["apagado", "Anulada", null] as const)
    : f.pendiente
      ? (["espera", "Esperando", f.esperaTransferencia ? "la transferencia" : "que escanee el QR"] as const)
      : enMp && !f.cobroMpVinculado
        ? (["espera", "Cobrada", "falta verla en MP"] as const)
        : (["pago", "Cobrada", enMp ? "acreditada en MP" : null] as const);
  const color = {
    pago: "bg-pago-tenue text-pago",
    espera: "bg-amber-100 text-amber-800",
    apagado: "bg-papel-hondo text-tinta-suave",
  }[tono];
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className={"flex h-6 w-6 shrink-0 items-center justify-center rounded-full " + color}>
        {tono === "pago" ? (
          <Tilde />
        ) : tono === "espera" ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3.5 2" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="h-3 w-3" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        )}
      </span>
      <span className="leading-tight">
        <span className={"block font-medium" + (f.anulada ? " text-tinta-suave" : "")}>{titulo}</span>
        {detalle && (
          <span className={"block text-[0.68rem] " + (tono === "espera" ? "text-amber-800" : "text-tinta-suave")}>
            {detalle}
          </span>
        )}
      </span>
    </span>
  );
}

/** Los productos de la venta, juntando lo que la promo partió en dos precios. */
function juntar(f: FilaVenta) {
  const juntos = new Map<string, { item: FilaVenta["items"][number]; cantidad: number; importe: number | null }>();
  for (const item of mercaderia(f)) {
    const llave = item.productoId ?? item.descripcion;
    const previo = juntos.get(llave);
    // Sin precio no es cero: es que no se sabe, y no se escribe.
    const importe = item.precioCentavos == null ? null : item.cantidad * item.precioCentavos;
    if (previo) {
      previo.cantidad += item.cantidad;
      previo.importe = previo.importe == null || importe == null ? null : previo.importe + importe;
    } else juntos.set(llave, { item, cantidad: item.cantidad, importe });
  }
  return [...juntos.values()];
}

/**
 * Un renglón por producto: su foto y a la derecha el nombre (Agus, 01/01: «cada
 * producto una subfila»).
 * El importe va sólo si hay más de uno: con uno solo repetiría el total.
 */
function Productos({ fila: f }: { fila: FilaVenta }) {
  const renglones = juntar(f);
  return (
    <span className="flex flex-col gap-1.5">
      {renglones.map(({ item, cantidad, importe }, n) => (
        <span key={n} className="flex items-center gap-2.5">
          <Miniatura item={item} tamano="h-9 w-9" />
          <span className="min-w-0 flex-1 break-words leading-snug">
            <Apagable fila={f}>
              {cantidad > 1 && <span className="cifra font-semibold">{cantidad} × </span>}
              {item.descripcion}
            </Apagable>
          </span>
          {renglones.length > 1 && importe != null && (
            <span className="cifra shrink-0 text-[0.8125rem] text-tinta-suave">
              <Apagable fila={f}>{formatearCentavos(importe)}</Apagable>
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

/** Con qué se pagó, en dibujitos: no hace falta escribirlo (Agus, 01/01). */
function IconosDeCobro({ fila: f }: { fila: FilaVenta }) {
  if (f.anulada) return null;
  return (
    <>
      {COBROS.filter(({ via }) => importePor(f, via) > 0).map(({ via, titulo, icono }) => (
        <span key={via} role="img" aria-label={titulo} className="shrink-0">
          {icono}
        </span>
      ))}
    </>
  );
}

/**
 * La venta en un solo renglón (Agus, 01/01): hora, las fotos de lo que se llevó,
 * el dibujito del pago y el total. Con un solo producto sobra lugar y va el nombre.
 */
function VentaEnUnaLinea({ fila: f, conFecha }: { fila: FilaVenta; conFecha: boolean }) {
  const renglones = juntar(f);
  // Las que entran sin pisar el total en un celular angosto; el resto, «+ N».
  const entran = (conFecha ? 3 : 4) - (f.anulada || f.pendiente || f.nota ? 1 : 0);
  const fotos = renglones.slice(0, entran);
  const faltan = renglones.length - fotos.length;
  return (
    <span className="flex items-center gap-2">
      <span className={"cifra shrink-0 whitespace-nowrap font-semibold " + (conFecha ? "text-[0.6875rem]" : "text-xs")}>
        {(conFecha ? DIA_Y_HORA : HORA).format(f.cuando)}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1">
        {fotos.map(({ item, cantidad }, n) => (
          <span key={n} className="relative flex shrink-0">
            <Miniatura item={item} tamano="h-8 w-8" />
            {cantidad > 1 && (
              <span className="cifra absolute -bottom-1 -right-1 rounded-full bg-tinta px-1 text-[0.625rem] font-semibold leading-4 text-white">
                {cantidad}
              </span>
            )}
          </span>
        ))}
        {faltan > 0 && <span className="cifra shrink-0 text-xs text-tinta-suave">+{faltan}</span>}
        {renglones.length <= 1 && (
          <span className="min-w-0 truncate pl-0.5 text-[0.8125rem]">
            {renglones[0]?.item.descripcion ?? (f.detalle || "Venta suelta")}
          </span>
        )}
      </span>
      {f.nota && (
        <span role="img" aria-label="Tiene una nota" className="shrink-0 text-xs text-acento">
          ✎
        </span>
      )}
      {(f.anulada || f.pendiente) && (
        <span className={"shrink-0 text-[0.6875rem] font-medium " + (f.anulada ? "text-tinta-suave" : "text-amber-800")}>
          {f.anulada ? "Anulada" : "Esperando"}
        </span>
      )}
      <IconosDeCobro fila={f} />
      <span className="cifra shrink-0 font-semibold">
        <Apagable fila={f}>{formatearCentavos(f.totalCentavos)}</Apagable>
      </span>
    </span>
  );
}

/** Cómo se ve la lista en este celular: se recuerda, y arranca compacta. */
const CLAVE_VISTA = "kiosco:ventas-detalladas";
function escucharVista(avisar: () => void) {
  window.addEventListener(CLAVE_VISTA, avisar);
  return () => window.removeEventListener(CLAVE_VISTA, avisar);
}
const leerVista = () => localStorage.getItem(CLAVE_VISTA) === "1";
function cambiarVista(detallada: boolean) {
  localStorage.setItem(CLAVE_VISTA, detallada ? "1" : "0");
  window.dispatchEvent(new Event(CLAVE_VISTA));
}

/** Lo que cuenta para los totales: ni anuladas ni esperando el QR. */
const cuenta = (f: FilaVenta) => !f.anulada && !f.pendiente;

function sumar(filas: FilaVenta[], valor: (f: FilaVenta) => number): number {
  return filas.filter(cuenta).reduce((t, f) => t + valor(f), 0);
}

/**
 * La planilla de ventas: una fila por venta y una columna por medio de pago,
 * para ver la mezcla de cobro del período de un vistazo.
 *
 * Los totales del pie suman SÓLO lo cobrado. Una venta anulada o esperando el
 * QR sigue en la lista pero no mueve plata, y sumarla haría que el pie dijera
 * un número que no coincide con la caja.
 */
export default function TablaVentas({
  filas,
  productos,
  conFecha,
  soloMirar = false,
}: {
  filas: FilaVenta[];
  /** el catálogo, para agregar productos al modificar una venta */
  productos: ProductoVendible[];
  /** `true` cuando el período abarca más de un día: la hora sola no alcanza */
  conFecha: boolean;
  /** el empleado: sin totales al pie y sin modificar ni anular */
  soloMirar?: boolean;
}) {
  const [abierta, setAbierta] = useState<FilaVenta | null>(null);
  const detallada = useSyncExternalStore(escucharVista, leerVista, () => false);
  // El texto lo escribe la lupa de la cabecera (`BusquedaVentas`).
  const { busqueda } = useBusquedaVentas();

  // Busca en lo que ya está dibujado (el período, hasta el tope de filas):
  // producto, cliente o nota. Misma normalización que los nombres de la base,
  // así «coca cola» encuentra «Coca-Cola».
  const q = normalizarNombre(busqueda);
  const vistas = q
    ? filas.filter((f) =>
        [f.cliente?.nombre, f.nota, f.detalle, ...f.items.map((i) => i.descripcion)]
          .filter(Boolean)
          .some((t) => normalizarNombre(t as string).includes(q)),
      )
    : filas;

  // La columna de descuentos aparece sólo si hubo alguno: casi siempre era una
  // fila de guiones que le sacaba lugar al detalle.
  const hayDescuentos = vistas.some((f) => f.descuentoCentavos > 0);

  const definidas: Columna<FilaVenta>[] = [
    {
      clave: "cuando",
      titulo: "Hora",
      ancho: "w-24",
      celda: (f) => (
        <span className="cifra whitespace-nowrap">
          <Apagable fila={f}>
            {(conFecha ? DIA_Y_HORA : HORA).format(f.cuando)}
          </Apagable>
        </span>
      ),
      total: (todas) => `${todas.filter(cuenta).length} cobradas`,
    },
    {
      clave: "detalle",
      titulo: "Detalle",
      ancho: "min-w-72 w-full",
      celda: (f) => (
        <span className={"block" + (f.anulada ? " opacity-50" : "")}>
          {/* Cada producto con su foto al lado (Agus, 29/12): antes eran las
              fotos encimadas y una tira de nombres, y no se sabía cuál era cuál.
              Todos, no «+ 2 más» (14/12): uno por renglón, la fila crece. */}
          {mercaderia(f).length > 0 ? (
            <Productos fila={f} />
          ) : (
            <span className="flex items-center gap-2.5">
              <SinDetalle />
              {f.detalle ? (
                <span className="break-words leading-snug">
                  <Apagable fila={f}>{f.detalle}</Apagable>
                </span>
              ) : (
                <Nada />
              )}
            </span>
          )}
          {/* La nota se ve sin abrir la venta (Agus, 12/12): es lo que explica
              un total raro o un descuento. */}
          {f.nota && (
            <span className="mt-1 block break-words text-xs text-acento">
              ✎ {f.nota}
            </span>
          )}
        </span>
      ),
    },
    {
      clave: "total",
      titulo: "Total",
      numerica: true,
      celda: (f) => (
        <span className="font-semibold">
          <Apagable fila={f}>{formatearCentavos(f.totalCentavos)}</Apagable>
        </span>
      ),
      total: (todas) => formatearCentavos(sumar(todas, (f) => f.totalCentavos)),
    },
    {
      clave: "descuento",
      titulo: "Desc.",
      numerica: true,
      celda: (f) =>
        f.descuentoCentavos > 0 ? (
          <span className="text-deuda">
            −{formatearCentavos(f.descuentoCentavos)}
          </span>
        ) : (
          <Nada />
        ),
      total: (todas) => {
        const suma = sumar(todas, (f) => f.descuentoCentavos);
        return suma > 0 ? `−${formatearCentavos(suma)}` : <Nada />;
      },
    },
    ...COBROS.map(
      ({ via, titulo, icono }): Columna<FilaVenta> => ({
        clave: `cobro-${via}`,
        titulo,
        icono,
        numerica: true,
        celda: (f) => {
          const importe = importePor(f, via);
          if (!importe) return <Nada />;
          return (
            <>
              <Apagable fila={f}>{formatearCentavos(importe)}</Apagable>
              {/* La transferencia es lo normal: sólo se aclara cuando fue otra cosa (Agus, 28/12). */}
              {via !== "efectivo" && f.viaMp && f.viaMp !== "transferencia" && (
                <span className="block text-[0.68rem] font-normal text-tinta-suave">
                  {ETIQUETA_VIA[f.viaMp]}
                </span>
              )}
              {/* Lo que se quedó Mercado Pago de esta venta (Agus, 22/12). */}
              {via !== "efectivo" && (f.comisionMpCentavos ?? 0) > 0 && !f.anulada && (
                <span className="block text-[0.68rem] font-normal text-deuda">
                  Comisión −{formatearCentavos(f.comisionMpCentavos ?? 0)}
                </span>
              )}
            </>
          );
        },
        total: (todas) => {
          const suma = sumar(todas, (f) => importePor(f, via));
          if (suma <= 0) return <Nada />;
          if (via === "efectivo") return formatearCentavos(suma);
          // Debajo del total, cuánto fue por cada camino.
          const partes = VIAS.map((camino) => {
            const suyas = todas.filter((f) => f.viaMp === camino && importePor(f, via) > 0);
            return {
              camino,
              suma: sumar(suyas, (f) => importePor(f, via)),
              comision: sumar(suyas, (f) => f.comisionMpCentavos ?? 0),
            };
          }).filter((p) => p.suma > 0 && (p.camino !== "transferencia" || p.comision > 0));
          const sinVer = sumar(
            todas.filter((f) => !f.viaMp),
            (f) => importePor(f, via),
          );
          return (
            <>
              {formatearCentavos(suma)}
              {partes.map((p) => (
                <span key={p.camino} className="block text-[0.68rem] font-normal text-tinta-suave">
                  {ETIQUETA_VIA[p.camino]} {formatearCentavos(p.suma)}
                  {p.comision > 0 && (
                    <span className="block text-deuda">
                      comisión −{formatearCentavos(p.comision)}
                    </span>
                  )}
                </span>
              ))}
              {sinVer > 0 && (
                <span className="block text-[0.68rem] font-normal text-amber-800">
                  Sin ver {formatearCentavos(sinVer)}
                </span>
              )}
            </>
          );
        },
      }),
    ),
    {
      clave: "estado",
      titulo: "Estado",
      ancho: "w-40",
      celda: (f) => <EstadoDeCobro fila={f} />,
    },
  ];
  const columnas = definidas
    .filter((c) => hayDescuentos || c.clave !== "descuento")
    .map((c) => (soloMirar ? { ...c, total: undefined } : c));

  return (
    <>
      {q && (
        <p className="px-4 py-1 text-xs text-tinta-suave sm:px-6">
          {soloMirar ? `${vistas.length} encontradas` : `${vistas.length} de ${filas.length} ventas`}
        </p>
      )}

      {/* En el celular, una tarjeta por venta: nueve columnas no entran. */}
      <div className="flex justify-end px-4 sm:hidden">
        <button
          type="button"
          onClick={() => cambiarVista(!detallada)}
          className="flex min-h-control-m items-center gap-1.5 text-xs font-medium text-tinta-suave"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {detallada ? <path d="M4 7h16M4 12h16M4 17h16" /> : <path d="M4 5h3M4 12h3M4 19h3M11 5h9M11 12h9M11 19h9" />}
          </svg>
          {detallada ? "Compactar" : "Ver productos"}
        </button>
      </div>
      <ul className="divide-y divide-linea/70 border-t border-linea px-4 sm:hidden">
        {vistas.length === 0 && (
          <li className="py-3 text-sm text-tinta-suave">No hay ventas para mostrar.</li>
        )}
        {vistas.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => setAbierta(f)}
              className={"block w-full text-left text-sm " + (detallada ? "py-3" : "py-2") + (f.anulada ? " opacity-50" : "")}
            >
              {!detallada ? (
                <VentaEnUnaLinea fila={f} conFecha={conFecha} />
              ) : (
              <>
              {/* Arriba, la venta; abajo, lo que se llevó. */}
              <span className="mb-2 flex items-center gap-2">
                <span className="min-w-0 flex-1 text-xs leading-snug text-tinta-suave">
                  <span className="cifra font-semibold text-tinta">
                    {(conFecha ? DIA_Y_HORA : HORA).format(f.cuando)}
                  </span>
                  {f.anulada
                    ? " · Anulada"
                    : f.pendiente
                      ? " · Esperando cobro"
                      : // El medio lo dice el dibujito; el camino, sólo si no fue transferencia.
                        f.viaMp && f.viaMp !== "transferencia"
                        ? ` · ${ETIQUETA_VIA[f.viaMp]}`
                        : ""}
                  {!f.anulada && (f.comisionMpCentavos ?? 0) > 0 && (
                    <span className="text-deuda">
                      {" "}
                      · comisión −{formatearCentavos(f.comisionMpCentavos ?? 0)}
                    </span>
                  )}
                  {f.cliente ? ` · ${f.cliente.nombre}` : ""}
                </span>
                <IconosDeCobro fila={f} />
                <span className="cifra text-base font-semibold">
                  <Apagable fila={f}>{formatearCentavos(f.totalCentavos)}</Apagable>
                </span>
              </span>
              {mercaderia(f).length > 0 ? (
                <Productos fila={f} />
              ) : (
                <span className="flex items-center gap-2.5">
                  <SinDetalle />
                  <Apagable fila={f}>{f.detalle || "Venta suelta"}</Apagable>
                </span>
              )}
              {f.nota && <span className="mt-1.5 block truncate text-xs text-acento">✎ {f.nota}</span>}
              </>
              )}
            </button>
          </li>
        ))}
      </ul>

      <div className="hidden sm:contents">
      <Tabla
        columnas={columnas}
        filas={vistas}
        claveDe={(f) => f.id}
        vacio="No hay ventas en este período."
        alClickearFila={setAbierta}
      />
      </div>
      <DetalleVenta venta={abierta} productos={productos} soloMirar={soloMirar} onCerrar={() => setAbierta(null)} />
    </>
  );
}
