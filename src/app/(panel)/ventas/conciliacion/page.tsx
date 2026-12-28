import type { Metadata } from "next";
import Link from "next/link";
import CabeceraVentas from "@/components/CabeceraVentas";
import BotonCargarCobro from "@/components/BotonCargarCobro";
import BotonNoVenta from "@/components/BotonNoVenta";
import GraficoCuentaMp from "@/components/GraficoCuentaMp";
import FormSucursal from "@/components/FormSucursal";
import Planilla from "@/components/Planilla";
import TarjetaSucursal from "@/components/TarjetaSucursal";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import Tira from "@/components/Tira";
import Aviso from "@/components/ui/Aviso";
import type { CobroLeido } from "@/lib/conciliacion";
import type { VentaCruzada } from "@/lib/conciliacion-dia";
import { leerCuentaMp } from "@/lib/mp-cuenta";
import type { SalidaClasificada } from "@/lib/mp-cuenta-cuentas";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { sumarDias } from "@/lib/mp-cuenta-cuentas";
import { formatearCentavos } from "@/lib/plata";
import { listarSucursales } from "@/lib/sucursales";
import { contarDeudores } from "@/lib/ventas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Tu cuenta de Mercado Pago — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

const HORA = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });

const colCobro: Columna<CobroLeido>[] = [
  { clave: "hora", titulo: "Hora", ancho: "w-24", celda: (c) => <span className="cifra">{HORA.format(c.fechaEn)}</span> },
  { clave: "quien", titulo: "Quién pagó", ancho: "min-w-40", celda: (c) => c.pagadorNombre ?? <Nada /> },
  {
    clave: "tipo",
    titulo: "Cómo",
    celda: (c) => (c.referenciaExterna ? "QR" : c.tipo === "money_transfer" || c.medio === "account_money" ? "Transferencia" : (c.medio ?? <Nada />)),
  },
  {
    clave: "monto",
    titulo: "Monto",
    numerica: true,
    celda: (c) => formatearCentavos(c.montoCentavos),
    total: (cs) => formatearCentavos(cs.reduce((t, c) => t + c.montoCentavos, 0)),
  },
];

const colVenta: Columna<VentaCruzada>[] = [
  { clave: "hora", titulo: "Hora", ancho: "w-24", celda: (v) => <span className="cifra">{HORA.format(v.cuando)}</span> },
  { clave: "detalle", titulo: "Detalle", ancho: "min-w-48", celda: (v) => v.detalle ?? <Nada /> },
  {
    clave: "monto",
    titulo: "Por MP / banco",
    numerica: true,
    celda: (v) => formatearCentavos(v.montoCentavos),
    total: (vs) => formatearCentavos(vs.reduce((t, v) => t + v.montoCentavos, 0)),
  },
];

type Par = { venta: VentaCruzada; cobro: CobroLeido };

const colPar: Columna<Par>[] = [
  { clave: "hora", titulo: "Venta", ancho: "w-24", celda: (p) => <span className="cifra">{HORA.format(p.venta.cuando)}</span> },
  { clave: "detalle", titulo: "Detalle", ancho: "min-w-48", celda: (p) => p.venta.detalle ?? <Nada /> },
  { clave: "cobro", titulo: "Cobro", ancho: "w-24", celda: (p) => <span className="cifra">{HORA.format(p.cobro.fechaEn)}</span> },
  { clave: "quien", titulo: "Quién pagó", celda: (p) => p.cobro.pagadorNombre ?? <Nada /> },
  { clave: "monto", titulo: "Monto", numerica: true, celda: (p) => formatearCentavos(p.venta.montoCentavos) },
];

const FECHA = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit" });
const diaMes = (iso: string) => FECHA.format(new Date(iso));
const diaCorto = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
const firmado = (n: number) => `${n < 0 ? "−" : ""}${formatearCentavos(Math.abs(n))}`;

const colSalida: Columna<SalidaClasificada>[] = [
  { clave: "dia", titulo: "Día", ancho: "w-20", celda: (s) => <span className="cifra">{diaMes(s.cuando)} {HORA.format(new Date(s.cuando))}</span> },
  {
    clave: "que",
    titulo: "Qué es",
    ancho: "min-w-48",
    celda: (s) =>
      s.clase === "sin_explicar" ? (
        <span className="font-medium text-deuda">Sin explicar</span>
      ) : (
        s.explicacion
      ),
  },
  {
    clave: "dato",
    titulo: "Dato de Mercado Pago",
    ancho: "min-w-40",
    celda: (s) => [s.destinatario, s.tipo === "payout" ? "Transferencia a banco" : s.descripcion].filter(Boolean).join(" · ") || <Nada />,
  },
  {
    clave: "monto",
    titulo: "Monto",
    numerica: true,
    celda: (s) => <span className={s.clase === "sin_explicar" ? "text-deuda" : ""}>{formatearCentavos(s.montoCentavos)}</span>,
    total: (ss) => formatearCentavos(ss.reduce((t, s) => t + s.montoCentavos, 0)),
  },
];

/**
 * «Tu cuenta de Mercado Pago»: cuánto entró, cuánto salió, cuánto se quedó MP,
 * el alquiler que se va separando en la reserva, y lo que hay que revisar
 * (cobros sin venta y salidas que nadie cargó). La conciliación de siempre
 * queda plegada abajo.
 */
export default async function Conciliacion({
  searchParams,
}: PageProps<"/ventas/conciliacion">) {
  const params = await searchParams;
  // El mes por defecto: es la pregunta de esta pantalla («cómo vengo este mes»).
  const rango = resolverRango(leerPeriodo(uno(params.periodo) ?? "mes"), leerFecha(uno(params.fecha)));
  const [deben, locales] = await Promise.all([contarDeudores(), listarSucursales()]);
  const sinConectar = locales.filter((l) => !l.conectada);

  // Conectar la cuenta vive acá y no en una entrada más del menú: es donde
  // uno viene a buscarla cuando la conciliación dice que no hay cuenta.
  const conexion =
    locales.length === 0 ? (
      <Planilla titulo="Conectá Mercado Pago">
        <p className="mb-3 text-sm text-tinta-suave">
          Primero poné el nombre del local; después aparece el botón para conectar la cuenta.
        </p>
        <div className="pb-3">
          <FormSucursal />
        </div>
      </Planilla>
    ) : sinConectar.length > 0 ? (
      <ul className="space-y-3">
        {sinConectar.map((l) => (
          <li key={l.id}>
            <TarjetaSucursal sucursal={l} />
          </li>
        ))}
      </ul>
    ) : null;

  let c;
  try {
    c = await leerCuentaMp(rango);
  } catch (e) {
    return (
      <div className="space-y-3">
        <CabeceraVentas rango={rango} activa="/ventas/conciliacion" deben={deben} />
        {conexion}
        <Aviso tono="error">No se pudo armar la cuenta de Mercado Pago — {e instanceof Error ? e.message : "error"}</Aviso>
      </div>
    );
  }

  const sinExplicar = c.salidas.filter((s) => s.clase === "sin_explicar");
  const paraRevisar = c.cobrosSinVenta.length + sinExplicar.length;
  const a = c.alquiler;

  // Todos los días del período, aunque no hayan tenido movimiento, para que el
  // gráfico se lea como un calendario.
  const desdeGrafico = rango.desde ?? c.dias[0]?.dia ?? c.hasta;
  const porDia = new Map(c.dias.map((d) => [d.dia, d]));
  const dias: { dia: string; entro: number; salio: number }[] = [];
  for (let d = desdeGrafico; d <= c.hasta && dias.length < 62; d = sumarDias(d, 1)) {
    dias.push(porDia.get(d) ?? { dia: d, entro: 0, salio: 0 });
  }

  return (
    <div className="space-y-3">
      <CabeceraVentas rango={rango} activa="/ventas/conciliacion" deben={deben} />

      {conexion}
      {c.errores.map((e) => (
        <Aviso key={e} tono="error">No se pudo leer Mercado Pago — {e}</Aviso>
      ))}
      {c.avisos.map((e) => (
        <Aviso key={e} tono="atencion">{e}</Aviso>
      ))}

      <Tira
        datos={[
          { etiqueta: "Entró", valor: formatearCentavos(c.entroCentavos), tono: "pago", pie: "ventas y otros ingresos cargados" },
          {
            etiqueta: "Salió",
            valor: formatearCentavos(c.salioCentavos),
            tono: "deuda",
            pie: c.sinExplicarCentavos > 0 ? `${formatearCentavos(c.sinExplicarCentavos)} sin explicar` : "proveedores, gastos y retiros",
          },
          { etiqueta: "Comisiones de MP", valor: formatearCentavos(c.comisionesCentavos), pie: "lo que se queda Mercado Pago" },
          {
            etiqueta: "Para revisar",
            valor: paraRevisar,
            tono: paraRevisar > 0 ? "deuda" : "suave",
          },
        ]}
        destacado={{
          etiqueta: `Neto · ${rango.titulo}`,
          valor: firmado(c.netoCentavos),
          pie: "entró − salió − comisiones",
          tono: c.netoCentavos >= 0 ? "pago" : "deuda",
        }}
      />

      <Planilla titulo={`Para revisar (${paraRevisar})`} derecha={`últimos ${Math.max(1, diasDesde(c.ventana.desde, c.ventana.hasta))} días en cobros; el período entero en salidas`}>
        <div className="space-y-4 pb-3">
          <div>
            <h3 className="mb-1 mt-2 text-xs font-medium text-tinta">Entró y no hay venta ({c.cobrosSinVenta.length})</h3>
            <Tabla
              columnas={[
                ...colCobro,
                {
                  clave: "posible",
                  titulo: "¿Será esta venta en efectivo?",
                  ancho: "min-w-56",
                  celda: (x) => {
                    const v = c.posibles.get(x.mpId);
                    return v ? (
                      <span>
                        <span className="cifra">{HORA.format(v.cuando)}</span> · {v.detalle ?? "venta suelta"}
                      </span>
                    ) : (
                      <Nada />
                    );
                  },
                },
                {
                  clave: "cargar",
                  titulo: "",
                  ancho: "w-44",
                  // Si hay una venta en efectivo sospechosa, primero se corrige esa:
                  // cargar otra duplicaría la venta.
                  celda: (x) => (
                    <span className="flex flex-col gap-1">
                      {c.posibles.has(x.mpId) ? null : <BotonCargarCobro mpId={x.mpId} />}
                      <BotonNoVenta mpId={x.mpId} motivo="Marcado desde Tu cuenta de Mercado Pago" />
                    </span>
                  ),
                },
              ]}
              filas={c.cobrosSinVenta}
              claveDe={(x) => x.mpId}
              vacio="Todo lo que entró tiene su venta."
            />
            {c.posibles.size > 0 && (
              <p className="mt-1 text-xs text-tinta-suave">
                {c.posibles.size} de estos tienen una venta en efectivo del mismo monto a la misma hora: seguramente se cobró por
                transferencia y se cargó como efectivo. Se corrige desde Ventas, tocando la venta y cambiando el medio.
              </p>
            )}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-medium text-tinta">Salió y no está cargado ({sinExplicar.length})</h3>
            <Tabla
              columnas={colSalida}
              filas={sinExplicar}
              claveDe={(s) => s.mpId}
              vacio="Todo lo que salió está cargado como compra o gasto."
            />
            {sinExplicar.length > 0 && (
              <p className="mt-1 text-xs text-tinta-suave">
                Cargalo como <Link href="/compras" className="underline underline-offset-4">compra</Link> o como{" "}
                <Link href="/caja" className="underline underline-offset-4">gasto</Link> pagado por Mercado Pago, con el monto exacto: así deja de aparecer acá.
              </p>
            )}
          </div>
        </div>
      </Planilla>

      {a && (
        <Planilla titulo="Alquiler" derecha={`vence el ${Number(a.vence.slice(8))}/${Number(a.vence.slice(5, 7))} · en ${a.diasHasta} días`}>
          <div className="space-y-2 pb-3 pt-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="cifra text-lg font-semibold">{formatearCentavos(a.separadoCentavos)}</span>
              <span className="text-xs text-tinta-suave">de {formatearCentavos(a.metaCentavos)}</span>
            </div>
            <div
              className="h-3 w-full overflow-hidden rounded-full bg-papel-hondo"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={a.porcentaje}
              aria-label="Alquiler separado"
            >
              <div className={"h-full rounded-full " + (a.llega ? "bg-pago" : "bg-deuda")} style={{ width: `${a.porcentaje}%` }} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div><dt className="text-tinta-suave">Falta</dt><dd className="cifra font-medium">{formatearCentavos(a.faltaCentavos)}</dd></div>
              <div><dt className="text-tinta-suave">Días hasta el {Number(a.vence.slice(8))}</dt><dd className="cifra font-medium">{a.diasHasta}</dd></div>
              <div><dt className="text-tinta-suave">Hace falta por día</dt><dd className="cifra font-medium">{a.faltaCentavos === 0 ? <Nada /> : formatearCentavos(a.porDiaNecesarioCentavos)}</dd></div>
              <div><dt className="text-tinta-suave">Venís separando por día</dt><dd className="cifra font-medium">{formatearCentavos(a.porDiaRealCentavos)}</dd></div>
            </dl>
            <p className={"text-xs " + (a.llega ? "text-pago" : "text-deuda")}>
              {a.faltaCentavos === 0
                ? "El alquiler ya está separado."
                : a.llega
                  ? `Al ritmo de ahora llegás: ${formatearCentavos(a.proyectadoCentavos)} para el ${Number(a.vence.slice(8))}.`
                  : `Al ritmo de ahora no llegás: quedarías en ${formatearCentavos(a.proyectadoCentavos)} (faltarían ${formatearCentavos(a.metaCentavos - a.proyectadoCentavos)}).`}
            </p>
            <p className="text-xs text-tinta-suave">
              Se suma todo lo que se pasó a la reserva desde el {Number(a.desde.slice(8))}/{Number(a.desde.slice(5, 7))}.
              Mercado Pago no dice si un pase entra o sale de la reserva, así que si sacaste plata de ahí, restala a mano.
              {a.incompleto && " Ojo: el reporte de Mercado Pago no está completo, puede haber más separado del que se ve."}
            </p>
          </div>
        </Planilla>
      )}

      <Planilla titulo="Entró y salió por día">
        <div className="pb-3 pt-2">
          <GraficoCuentaMp dias={dias} />
        </div>
      </Planilla>

      <Planilla titulo={`Salidas (${c.salidas.length})`} derecha="cada pago o transferencia que hizo la cuenta">
        <Tabla
          columnas={colSalida}
          filas={c.salidas}
          claveDe={(s) => s.mpId}
          vacio="La cuenta no hizo pagos en este período."
        />
      </Planilla>

      {c.appgenda.cantidad > 0 && (
        <Planilla titulo="AppGenda" derecha="no son ventas del kiosco: no suman arriba">
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              {c.appgenda.cantidad} {c.appgenda.cantidad === 1 ? "cobro" : "cobros"} de suscripciones
            </span>
            <span className="cifra font-medium">{formatearCentavos(c.appgenda.totalCentavos)}</span>
          </div>
          {c.appgenda.cobros.some((x) => !x.marcado) && (
            <ul className="space-y-1 pb-2 text-xs">
              {c.appgenda.cobros
                .filter((x) => !x.marcado)
                .map((x) => (
                  <li key={x.mpId} className="flex items-center justify-between gap-3">
                    <span>
                      {diaMes(x.cuando.toISOString())} · {x.descripcion ?? "AppGenda"} · <span className="cifra">{formatearCentavos(x.montoCentavos)}</span>
                    </span>
                    <BotonNoVenta mpId={x.mpId} motivo="AppGenda" etiqueta="Marcar como AppGenda" />
                  </li>
                ))}
            </ul>
          )}
        </Planilla>
      )}

      <details className="rounded-xl border border-linea bg-tarjeta">
        <summary className="cursor-pointer px-4 py-2 text-xs font-medium text-tinta">
          Cruzadas y conciliación de los últimos días ({c.ventana.pareadas.length} cruzadas)
        </summary>
        <div className="space-y-3 px-4 pb-3">
          <p className="text-xs text-tinta-suave">
            Del {diaCorto(c.ventana.desde)} al {diaCorto(c.ventana.hasta)}.
          </p>
          <Planilla titulo={`Dice MP / banco y no se ve la plata (${c.ventana.ventasSinCobro.length})`}>
            <Tabla
              columnas={colVenta}
              filas={c.ventana.ventasSinCobro}
              claveDe={(x) => x.id}
              vacio="Todas las ventas por MP o banco tienen su cobro."
            />
          </Planilla>
          <Planilla titulo={`Cruzadas (${c.ventana.pareadas.length})`}>
            <Tabla
              columnas={colPar}
              filas={c.ventana.pareadas}
              claveDe={(p) => p.venta.id}
              vacio="Nada cruzado todavía."
            />
          </Planilla>
          <p className="text-xs text-tinta-suave">
            Se cruza por monto exacto y hora (media hora de margen), nunca por nombre. Una venta repartida entre efectivo y MP
            se compara por la parte de MP / banco. Las cuentas de banco que no son de Mercado Pago no se ven acá.
          </p>
        </div>
      </details>
    </div>
  );
}

function diasDesde(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000) + 1;
}
