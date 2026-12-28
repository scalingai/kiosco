"use client";

import { LogoMercadoPago } from "@/components/LogosDePago";
import { useEffect, useState } from "react";
import Boton from "@/components/ui/Boton";
import { formatearCentavos } from "@/lib/plata";

export type Espera = {
  ventaId: string;
  total: number;
  tipo: "qr" | "transferencia";
  /** cuándo se empezó a esperar, en ms: para el reloj */
  desde: number;
  /** cuando llegó: quién pagó, según Mercado Pago */
  llego?: { pagador: string | null; cliente: string | null; nuevo: boolean };
  /** pasaron muchos minutos sin novedad: se dejó de preguntar sola */
  cansada?: boolean;
};

/** "0:42", "3:05": cuánto hace que se espera. */
function reloj(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Las dos flechas de una transferencia. */
export function IconoTransferencia({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={"shrink-0 " + className}
      aria-hidden="true"
    >
      <path d="M4 8h13M13 4l4 4-4 4" />
      <path d="M20 16H7M11 12l-4 4 4 4" />
    </svg>
  );
}

/**
 * La espera de un cobro que no se hace en la caja: una transferencia al alias
 * o el QR del mostrador.
 *
 * Mientras el carrito está vacío ocupa el lugar de los botones de cobrar, y
 * es lo único que hay que mirar: el monto grande, a dónde transferir con un
 * botón para copiarlo, y que la app está revisando. Si se arranca otra venta
 * mientras tanto, se achica a una franja (`compacta`) y sigue revisando sola:
 * esperar una transferencia no tiene que frenar la cola.
 *
 * Cancelar pide confirmación: anula la venta, y estaba a un toque al lado de
 * todo lo demás.
 */
export default function EsperaDeCobro({
  espera,
  alias,
  compacta,
  onCancelar,
  onSeguirEsperando,
  onListo,
  onYaCobrada,
}: {
  espera: Espera;
  alias: string | null;
  compacta: boolean;
  onCancelar: () => void;
  onSeguirEsperando: () => void;
  onListo: () => void;
  /**
   * «Ya está cobrada»: el que atiende vio el pago y no espera más (el débito
   * del posnet tarda hasta una hora en aparecer en Mercado Pago). Sólo para
   * transferencias: el QR de la app se confirma solo por la orden.
   */
  onYaCobrada?: () => void;
}) {
  const [ahora, setAhora] = useState(() => Date.now());
  const [copiado, setCopiado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const esTransferencia = espera.tipo === "transferencia";

  // El reloj corre mientras se espera; quieto cuando llegó o se cansó.
  useEffect(() => {
    if (espera.llego || espera.cansada) return;
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, [espera.llego, espera.cansada]);

  useEffect(() => {
    if (!copiado) return;
    const id = setTimeout(() => setCopiado(false), 2000);
    return () => clearTimeout(id);
  }, [copiado]);

  async function copiar() {
    if (!alias) return;
    try {
      await navigator.clipboard.writeText(alias);
      setCopiado(true);
    } catch {
      // Sin permiso de portapapeles (http, navegador viejo): el alias está
      // escrito grande igual, se dicta.
    }
  }

  /* ── Llegó ─────────────────────────────────────────────────────────── */
  if (espera.llego) {
    const quien = espera.llego.cliente ?? espera.llego.pagador;
    if (compacta) {
      return (
        <button
          type="button"
          onClick={onListo}
          role="status"
          className="flex w-full items-center gap-2 rounded-xl bg-pago-tenue px-3 py-2 text-left text-sm text-pago"
        >
          <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-pago text-xs text-white">
            ✓
          </span>
          <span className="min-w-0 flex-1 truncate">
            Llegó la transferencia de{" "}
            <span className="cifra font-medium">{formatearCentavos(espera.total)}</span>
            {quien && ` · ${quien}`}
          </span>
          <span className="text-xs underline underline-offset-2">ok</span>
        </button>
      );
    }
    return (
      <div role="status" className="rounded-superficie border border-pago/30 bg-pago-tenue px-5 py-6 text-center">
        <span
          aria-hidden
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-pago text-3xl text-white shadow-sm [animation:aparecer_.35s_ease-out]"
        >
          ✓
        </span>
        <p className="mt-3 text-sm font-medium text-pago">
          {esTransferencia ? "Llegó la transferencia" : "Pagó con el QR"}
        </p>
        <p className="cifra mt-1 text-4xl font-semibold text-tinta">
          {formatearCentavos(espera.total)}
        </p>
        <p className="mt-2 text-sm text-tinta-suave">
          {quien ? (
            <>
              Pagó <span className="font-medium text-tinta">{quien}</span>
              {espera.llego.nuevo && (
                <span className="ml-1.5 rounded-full bg-tarjeta px-2 py-0.5 text-xs font-medium text-pago">
                  cliente nuevo
                </span>
              )}
            </>
          ) : (
            "Mercado Pago no informó quién pagó."
          )}
        </p>
        <Boton variante="exito" tamano="grande" ancho autoFocus onClick={onListo} className="mt-5">
          Listo
        </Boton>
      </div>
    );
  }

  /* ── Esperando, en chico: hay otra venta en curso ─────────────────── */
  if (compacta) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-xl border border-linea bg-tarjeta px-3 py-2 text-sm"
      >
        <span aria-hidden className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-acento/60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-acento" />
        </span>
        <span className="min-w-0 flex-1 truncate">
          Esperando{" "}
          <span className="cifra font-medium">{formatearCentavos(espera.total)}</span>{" "}
          {esTransferencia ? "por transferencia" : "por QR"}
        </span>
        <span className="cifra text-xs text-tinta-suave">{reloj(ahora - espera.desde)}</span>
        {esTransferencia && onYaCobrada && (
          <button
            type="button"
            onClick={onYaCobrada}
            className="shrink-0 text-xs text-pago underline underline-offset-2"
          >
            ya está
          </button>
        )}
      </div>
    );
  }

  /* ── Esperando, ocupando el lugar de los botones ──────────────────── */
  return (
    <div role="status" className="overflow-hidden rounded-superficie border border-linea bg-tarjeta shadow-sm">
      <div className="px-5 pb-4 pt-5 text-center">
        <LogoMercadoPago className="mx-auto mb-3 h-9 w-auto" />
        <p className="flex items-center justify-center gap-2 text-sm text-tinta-suave">
          {espera.cansada ? (
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-amber-500" />
          ) : (
            <span aria-hidden className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-acento/60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-acento" />
            </span>
          )}
          {espera.cansada
            ? "No llegó en 15 minutos"
            : esTransferencia
              ? "Esperando la transferencia"
              : "Esperando que escanee el QR"}
        </p>
        <p className="cifra mt-2 text-5xl font-semibold tracking-tight text-tinta">
          {formatearCentavos(espera.total)}
        </p>

        {esTransferencia && alias && (
          <div className="mt-4 rounded-control bg-papel-hondo p-3">
            <p className="text-xs text-tinta-suave">Que transfiera al alias</p>
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="cifra select-all break-all text-xl font-semibold text-tinta">
                {alias}
              </span>
              <Boton
                variante={copiado ? "exito" : "secundario"}
                tamano="chico"
                onClick={copiar}
                className="shrink-0"
              >
                {copiado ? "✓ Copiado" : "Copiar"}
              </Boton>
            </div>
          </div>
        )}
        {!esTransferencia && (
          <p className="mt-3 text-sm text-tinta-suave">
            El monto ya está en el QR del mostrador.
          </p>
        )}

        <p className="mt-3 text-xs text-tinta-suave">
          {espera.cansada
            ? "Si ya transfirió, revisá de nuevo. Si no, cancelá la venta."
            : esTransferencia
              ? "Si ya pagó, la encuentra sola. Apenas llegue, la venta se cobra y queda a nombre de quien pagó. Con el posnet, tocá «Ya está cobrada» cuando salga aprobado."
              : "Apenas pague, la venta se cobra sola."}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-linea bg-papel px-5 py-3">
        {confirmando ? (
          <>
            <span className="text-sm">¿Cancelar la venta?</span>
            <span className="flex gap-2">
              <Boton variante="texto" tamano="chico" onClick={() => setConfirmando(false)}>
                No
              </Boton>
              <Boton variante="peligro" tamano="chico" onClick={onCancelar}>
                Sí, cancelar
              </Boton>
            </span>
          </>
        ) : (
          <>
            <span className="cifra text-xs text-tinta-suave">
              {espera.cansada ? "15:00" : reloj(ahora - espera.desde)}
            </span>
            <span className="flex items-center gap-3">
              {espera.cansada && (
                <Boton tamano="chico" onClick={onSeguirEsperando}>
                  Revisar de nuevo
                </Boton>
              )}
              {esTransferencia && onYaCobrada && (
                <Boton variante="secundario" tamano="chico" onClick={onYaCobrada}>
                  Ya está cobrada
                </Boton>
              )}
              <Boton variante="texto" tamano="chico" onClick={() => setConfirmando(true)}>
                {esTransferencia ? "No transfirió" : "No pagó"}
              </Boton>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
