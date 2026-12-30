"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { corregirVenta, modificarVenta } from "@/app/acciones";
import { esRecargoPosnet, recargoPosnet, RECARGO_POSNET_TEXTO } from "@/lib/carrito";
import BotonAnularFila from "@/components/BotonAnularFila";
import { Miniatura } from "@/components/FotosVenta";
import Hoja from "@/components/Hoja";
import ModificarVenta from "@/components/ModificarVenta";
import Aviso from "@/components/ui/Aviso";
import Boton from "@/components/ui/Boton";
import { IconoEfectivo, IconoPosnet, LogoMercadoPago } from "@/components/LogosDePago";
import { ETIQUETA_MEDIO, type MedioPago } from "@/lib/negocio";
import { formatearCentavos } from "@/lib/plata";
import type { ProductoVendible } from "@/lib/stock";
import type { FilaVenta } from "@/lib/ventas";

const DIA = new Intl.DateTimeFormat("es-AR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Argentina/Buenos_Aires",
});
const HORA = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
});
const VIA = { transferencia: "Transferencia", qr: "QR", debito: "Débito", credito: "Crédito" } as const;

/** Cómo se ve cada medio: el mismo logo y color que en el mostrador. */
type Opcion = MedioPago | "posnet";

const ESTILO_MEDIO: Record<Opcion, { icono: ReactNode; activo: string }> = {
  posnet: { icono: <IconoPosnet className="h-6 w-auto" />, activo: "border-[#5B4B8A] bg-[#5B4B8A]/10 text-[#2F2650]" },
  efectivo: { icono: <IconoEfectivo className="h-6 w-auto" />, activo: "border-pago bg-pago/10 text-pago" },
  mercadopago: {
    icono: <LogoMercadoPago className="h-7 w-auto" />,
    activo: "border-[#009EE3] bg-[#009EE3]/10 text-[#0A3D62]",
  },
  banco: { icono: null, activo: "border-tinta bg-papel-hondo text-tinta" },
};

/**
 * La venta abierta: qué se llevó, con foto, a cuánto y cómo pagó.
 *
 * Se corrige la nota y —si se cobró con un solo medio— el medio, que es el
 * error de todos los días («era Mercado Pago, no efectivo»). Lo que se llevó
 * se cambia con «Modificar» (`ModificarVenta`): por abajo anula esta venta y
 * guarda la corregida, que deja rastro de las dos.
 */
export default function DetalleVenta({
  venta,
  productos,
  soloMirar = false,
  onCerrar,
}: {
  venta: FilaVenta | null;
  productos: ProductoVendible[];
  /** el empleado mira la venta; corregirla o anularla es del administrador */
  soloMirar?: boolean;
  onCerrar: () => void;
}) {
  return (
    <Hoja abierta={venta !== null} titulo="Detalle de la venta" onCerrar={onCerrar}>
      {/* La key reinicia el formulario al abrir otra venta. */}
      {venta && (
        <Contenido key={venta.id} venta={venta} productos={productos} soloMirar={soloMirar} onCerrar={onCerrar} />
      )}
    </Hoja>
  );
}

function Contenido({
  venta,
  productos,
  soloMirar = false,
  onCerrar,
}: {
  venta: FilaVenta;
  productos: ProductoVendible[];
  /** el empleado mira la venta; corregirla o anularla es del administrador */
  soloMirar?: boolean;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const medios = Object.keys(venta.porMedio) as MedioPago[];
  const unSoloMedio = medios.length === 1 ? medios[0] : null;
  const editable = !soloMirar && !venta.anulada && !venta.pendiente;

  const [nota, setNota] = useState(venta.nota ?? "");
  // El posnet no es un medio en la base: es Mercado Pago con el ítem de recargo.
  const inicial: Opcion | null = venta.conPosnet ? "posnet" : unSoloMedio;
  const [medio, setMedio] = useState<Opcion | null>(inicial);
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();
  const [modificando, setModificando] = useState(false);
  // Repartida en varios medios no se modifica: no hay cómo saber de qué medio
  // sale la diferencia.
  const modificable = editable && unSoloMedio !== null;

  const cambio =
    (nota.trim() || null) !== venta.nota || (medio !== null && medio !== inicial);

  function guardar() {
    setError(null);
    empezar(async () => {
      const notaNueva = nota.trim() || null;
      const tocaPosnet = medio !== inicial && (medio === "posnet" || inicial === "posnet");
      if (!tocaPosnet) {
        const r = await corregirVenta(venta.id, {
          nota: notaNueva,
          medio: medio && medio !== "posnet" ? medio : undefined,
        });
        if (!r.ok) return setError(r.error);
      } else {
        // Entrar o salir del posnet cambia lo que se cobró: se rehace la venta
        // con (o sin) el recargo y, en el cigarrillo, con el precio de ese medio.
        const enEfectivo = medio === "efectivo";
        const base = venta.items
          .filter((i) => !esRecargoPosnet({ productoId: i.productoId, descripcion: i.descripcion }))
          .map((i) => {
            const p = productos.find((x) => x.id === i.productoId);
            let precio = i.precioCentavos ?? 0;
            if (p?.precioOtroMedioCentavos && p.precioVentaCentavos) {
              if (enEfectivo && precio === p.precioOtroMedioCentavos) precio = p.precioVentaCentavos;
              if (!enEfectivo && precio === p.precioVentaCentavos) precio = p.precioOtroMedioCentavos;
            }
            return {
              productoId: i.productoId,
              descripcion: i.descripcion,
              cantidad: i.cantidad,
              precioUnitarioCentavos: precio,
              costoUnitarioCentavos: i.costoCentavos,
            };
          });
        const subtotal = base.reduce((t, i) => t + i.cantidad * i.precioUnitarioCentavos, 0);
        const recargo = medio === "posnet" ? recargoPosnet(subtotal) : 0;
        const items =
          recargo > 0
            ? [
                ...base,
                {
                  productoId: null,
                  descripcion: `${RECARGO_POSNET_TEXTO} 5%`,
                  cantidad: 1,
                  precioUnitarioCentavos: recargo,
                  costoUnitarioCentavos: 0,
                },
              ]
            : base;
        const r = await modificarVenta(venta.id, { items, nota: notaNueva });
        if (!r.ok) return setError(r.error);
        const medioFinal: MedioPago = medio === "posnet" ? "mercadopago" : (medio ?? "mercadopago");
        if (medioFinal !== unSoloMedio) {
          const c = await corregirVenta(r.datos.id, { nota: notaNueva, medio: medioFinal });
          if (!c.ok) return setError(c.error);
        }
      }
      router.refresh();
      onCerrar();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <p className="text-sm text-tinta-suave">
            <span className="capitalize">{DIA.format(venta.cuando).replace(",", "").replace("-", "/")}</span> ·{" "}
            <span className="cifra">{HORA.format(venta.cuando)}</span>
          </p>
          <EstadoCobro venta={venta} />
        </div>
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

      {modificando && unSoloMedio ? (
        <ModificarVenta
          venta={venta}
          medio={unSoloMedio}
          productos={productos}
          onCancelar={() => setModificando(false)}
          onListo={onCerrar}
        />
      ) : (
      <>
      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-xs uppercase tracking-wide text-tinta-suave">Qué se llevó</h3>
          {modificable && (
            <Boton variante="secundario" tamano="chico" onClick={() => setModificando(true)}>
              Modificar
            </Boton>
          )}
        </div>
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
          <div role="radiogroup" aria-label="Medio de pago" className="grid grid-cols-3 gap-2">
            {(
              [
                "efectivo",
                "mercadopago",
                ...(venta.items.length > 0 ? ["posnet"] : []),
                ...(unSoloMedio === "banco" ? ["banco"] : []),
              ] as Opcion[]
            ).map((m) => {
              const activo = medio === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => setMedio(m)}
                  className={
                    "flex min-h-14 items-center justify-center gap-2 rounded-superficie border-2 px-2 text-sm font-semibold leading-tight transition max-sm:flex-col max-sm:py-2 " +
                    (activo
                      ? ESTILO_MEDIO[m].activo
                      : "border-linea bg-tarjeta text-tinta-suave hover:border-tinta-suave/40")
                  }
                >
                  {ESTILO_MEDIO[m].icono}
                  {m === "posnet"
                    ? `Posnet${venta.conPosnet && venta.viaMp && venta.viaMp !== "transferencia" && venta.viaMp !== "qr" ? ` · ${VIA[venta.viaMp]}` : " +5%"}`
                    : ETIQUETA_MEDIO[m]}
                </button>
              );
            })}
          </div>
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
        {(venta.comisionMpCentavos ?? 0) > 0 && !venta.anulada && (
          <p className="cifra mt-2 flex justify-between text-sm text-deuda">
            <span>Se quedó Mercado Pago</span>
            <span>−{formatearCentavos(venta.comisionMpCentavos ?? 0)}</span>
          </p>
        )}
        {venta.cliente && (
          <p className="mt-2 text-sm text-tinta-suave">Cliente: {venta.cliente.nombre}</p>
        )}
      </section>

      {(editable || venta.nota) && <section>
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
      </section>}

      {error && <Aviso tono="error">{error}</Aviso>}

      {editable && (
        <div className="flex items-center justify-between gap-3">
          <BotonAnularFila que="venta" id={venta.id} grande onListo={onCerrar} />
          <Boton onClick={guardar} disabled={!cambio || guardando}>
            {guardando ? "Guardando…" : "Guardar cambios"}
          </Boton>
        </div>
      )}
      {editable && !modificable && (
        <p className="text-xs text-tinta-suave">
          Se cobró con más de un medio: para cambiar lo que se llevó, anulala y
          cargala de nuevo.
        </p>
      )}
      </>
      )}
    </div>
  );
}

/** Si la plata ya se vio en Mercado Pago, en una línea. */
function EstadoCobro({ venta }: { venta: FilaVenta }) {
  if (venta.anulada || venta.pendiente) return null;
  const mp = (venta.porMedio.mercadopago ?? 0) > 0;
  if (!mp) return null;
  return venta.cobroMpVinculado ? (
    <p className="mt-0.5 text-xs font-medium text-pago">
      ✓ Acreditada en Mercado Pago{venta.viaMp ? ` · ${VIA[venta.viaMp]}` : ""}
    </p>
  ) : (
    <p className="mt-0.5 text-xs font-medium text-amber-800">Falta verla en Mercado Pago</p>
  );
}
