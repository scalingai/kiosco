import Link from "next/link";
import type { Metadata } from "next";
import CabeceraFinanzas from "@/components/CabeceraFinanzas";
import Planilla from "@/components/Planilla";
import Tira from "@/components/Tira";
import { porDia } from "@/lib/analisis";
import { totalesDelPeriodo } from "@/lib/finanzas";
import { ETIQUETA_GASTO } from "@/lib/negocio";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { estadoDeResultados } from "@/lib/resultado";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Resultado — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

/** "12,5%" — con una decimal debajo de 10, sin decimales arriba. */
function pc(valor: number | null): string {
  if (valor == null) return "—";
  return valor < 10
    ? `${valor.toFixed(1).replace(".", ",")}%`
    : `${Math.round(valor)}%`;
}

/** Una fila de la cascada: nombre, barra de cuánto pesa, monto y %. */
function Fila({
  nombre,
  detalle,
  monto,
  porcentaje,
  signo,
  fuerte,
  tono,
}: {
  nombre: string;
  detalle?: string;
  monto: number;
  porcentaje: number | null;
  signo?: "−" | "=";
  fuerte?: boolean;
  tono?: "pago" | "deuda";
}) {
  const color = tono === "pago" ? "text-pago" : tono === "deuda" ? "text-deuda" : "";
  return (
    <div
      className={
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-linea/70 py-2 last:border-0 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_8rem_4rem] " +
        (fuerte ? "font-semibold" : "")
      }
    >
      <span className="min-w-0 text-sm">
        {signo && <span className="mr-1 text-tinta-suave">{signo}</span>}
        {nombre}
        {detalle && (
          <span className="block text-[0.7rem] font-normal text-tinta-suave">{detalle}</span>
        )}
      </span>
      {/* Cuánto pesa sobre las ventas: un solo tono, la longitud dice. */}
      <span className="order-last col-span-2 h-1.5 overflow-hidden rounded-full bg-papel-hondo sm:order-none sm:col-span-1">
        <span
          className={"block h-full rounded-full " + (tono === "pago" ? "bg-pago" : tono === "deuda" ? "bg-deuda" : "bg-tinta/60")}
          style={{ width: `${Math.min(100, Math.max(0, porcentaje ?? 0))}%` }}
        />
      </span>
      <span className={"cifra whitespace-nowrap text-right text-sm " + color}>
        {signo === "−" ? "−" : ""}
        {formatearCentavos(Math.abs(monto))}
        {monto < 0 && signo !== "−" ? " en contra" : ""}
      </span>
      <span className="cifra hidden text-right text-xs text-tinta-suave sm:block">{pc(porcentaje)}</span>
    </div>
  );
}

/**
 * «Resultado»: de lo que se vendió a lo que quedó.
 *
 * El Balance cuenta la plata que entró y salió de la caja; esto responde otra
 * pregunta: ¿el negocio gana? Por eso las compras NO están acá (comprar
 * mercadería no es perder plata, es cambiarla por algo que se va a vender) y
 * sí está el costo de lo que se VENDIÓ, congelado en cada venta.
 */
export default async function Resultado({
  searchParams,
}: PageProps<"/finanzas/resultado">) {
  const params = await searchParams;
  const rango = resolverRango(
    leerPeriodo(uno(params.periodo) ?? "mes"),
    leerFecha(uno(params.fecha)),
  );
  const [totales, dias] = await Promise.all([totalesDelPeriodo(rango), porDia(rango)]);
  const r = estadoDeResultados(totales);
  // Lo que hay que vender se redondea PARA ARRIBA a los $100: es una meta, y
  // una meta con centavos no se puede cantar ni recordar.
  const equilibrio =
    typeof r.equilibrioCentavos === "number"
      ? Math.ceil(r.equilibrioCentavos / 10_000) * 10_000
      : r.equilibrioCentavos;
  const diasAbiertos = dias.length;
  const sinVentas = r.ventasCentavos === 0;

  const resultadoTono = r.resultadoCentavos >= 0 ? "pago" : "deuda";
  const cada100 =
    r.ventasCentavos > 0
      ? Math.round((r.resultadoCentavos / r.ventasCentavos) * 100)
      : null;

  return (
    <div className="space-y-3">
      <CabeceraFinanzas activa="/finanzas/resultado" rango={rango} />

      <Tira
        datos={[
          { etiqueta: "Ventas", valor: formatearCentavos(r.ventasCentavos) },
          {
            etiqueta: "Margen de la mercadería",
            valor: pc(r.margenBrutoPorcentaje),
            tono: "normal",
            pie:
              r.margenBrutoPorcentaje != null
                ? `${formatearCentavos(r.margenBrutoCentavos)} sobre lo que tiene costo`
                : "ninguna venta tiene costo",
          },
          {
            etiqueta: "Gastos fijos",
            valor: formatearCentavos(r.gastosFijosCentavos),
            tono: r.gastosFijosCentavos > 0 ? "normal" : "suave",
            pie: "alquiler, servicios, sueldos, impuestos…",
          },
          {
            etiqueta: "Gastos variables",
            valor: formatearCentavos(r.gastosVariablesCentavos),
            tono: r.gastosVariablesCentavos > 0 ? "normal" : "suave",
            pie: "bolsas, comisiones, fletes",
          },
          {
            etiqueta: "Equilibrio",
            valor:
              equilibrio === "nunca"
                ? "no cierra"
                : equilibrio == null
                  ? "—"
                  : formatearCentavos(equilibrio),
            tono: equilibrio === "nunca" ? "deuda" : "normal",
            pie:
              equilibrio === "nunca"
                ? "el margen no cubre ni los gastos variables"
                : "lo que hay que vender para no perder",
          },
        ]}
        destacado={{
          etiqueta: r.esPiso ? "Ganancia (al menos)" : "Ganancia neta",
          valor: sinVentas ? "—" : formatearCentavos(r.resultadoCentavos),
          tono: sinVentas ? "suave" : resultadoTono,
          pie:
            cada100 != null
              ? `${cada100 >= 0 ? "te quedan" : "perdés"} $${Math.abs(cada100)} de cada $100 vendidos`
              : rango.titulo,
        }}
      />

      {r.esPiso && (
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-800">
          El {pc(r.cobertura != null ? 100 - r.cobertura : null)} de lo vendido
          no tiene costo (se cargó como total suelto, sin productos), así que su
          margen no se sabe y no está sumado: la ganancia real es esta o más.
        </p>
      )}
      {(rango.periodo === "dia" || rango.periodo === "semana") && (
        <p className="rounded-lg bg-papel-hondo px-3 py-2 text-xs text-tinta-suave">
          El alquiler y los servicios se pagan una vez al mes: mirando un{" "}
          {rango.periodo === "dia" ? "día" : "semana"}, el resultado salta según
          caiga o no ese pago.{" "}
          <Link
            href={`/finanzas/resultado?periodo=mes&fecha=${rango.fecha}`}
            className="underline underline-offset-4"
          >
            Ver el mes
          </Link>
          .
        </p>
      )}

      <Planilla titulo="De lo vendido a lo que queda" derecha={rango.titulo}>
        {sinVentas ? (
          <p className="py-3 text-sm text-tinta-suave">
            No hubo ventas en {rango.titulo.toLowerCase()}.
          </p>
        ) : (
          <div className="py-1">
            <div className="hidden grid-cols-[minmax(0,14rem)_minmax(0,1fr)_8rem_4rem] gap-x-3 pb-1 pt-2 text-xs text-tinta-suave sm:grid">
              <span />
              <span>cuánto pesa sobre las ventas</span>
              <span className="text-right">monto</span>
              <span className="text-right">%</span>
            </div>
            <Fila nombre="Ventas" monto={r.ventasCentavos} porcentaje={100} fuerte />
            <Fila
              signo="−"
              nombre="Costo de la mercadería vendida"
              detalle={
                r.esPiso
                  ? `de los ${formatearCentavos(r.ventasConCostoCentavos)} que tienen costo`
                  : "con el costo que tenía cada cosa al venderla"
              }
              monto={r.costoMercaderiaCentavos}
              porcentaje={
                r.ventasCentavos > 0 ? (r.costoMercaderiaCentavos / r.ventasCentavos) * 100 : null
              }
            />
            <Fila
              signo="="
              nombre="Margen de la mercadería"
              detalle={`${pc(r.margenBrutoPorcentaje)} de lo que tiene costo`}
              monto={r.margenBrutoCentavos}
              porcentaje={
                r.ventasCentavos > 0 ? (r.margenBrutoCentavos / r.ventasCentavos) * 100 : null
              }
              fuerte
            />
            {r.gastos.map((g) => (
              <Fila
                key={g.categoria}
                signo="−"
                nombre={ETIQUETA_GASTO[g.categoria]}
                detalle={g.variable ? "crece con las ventas" : "fijo"}
                monto={g.montoCentavos}
                porcentaje={g.porcentaje}
              />
            ))}
            {r.gastos.length === 0 && (
              <p className="border-b border-linea/70 py-2 text-xs text-tinta-suave">
                No hay gastos anotados en este período. Si pagaste alquiler,
                luz o bolsas, anotalos en Balance → «Cargar gasto»: sin ellos la
                ganancia de acá está inflada.
              </p>
            )}
            <Fila
              signo="="
              nombre={r.esPiso ? "Ganancia neta (al menos)" : "Ganancia neta"}
              monto={r.resultadoCentavos}
              porcentaje={
                r.ventasCentavos > 0 ? (r.resultadoCentavos / r.ventasCentavos) * 100 : null
              }
              fuerte
              tono={resultadoTono}
            />
          </div>
        )}
      </Planilla>

      {typeof equilibrio === "number" && r.gastosFijosCentavos > 0 && (
        <Planilla titulo="Punto de equilibrio" derecha={rango.titulo}>
          <div className="space-y-2 py-3 text-sm">
            <p>
              Con un margen de {pc(r.margenBrutoPorcentaje)} y los gastos de
              este período, hay que vender{" "}
              <b className="cifra">{formatearCentavos(equilibrio)}</b>{" "}
              para cubrir los {formatearCentavos(r.gastosFijosCentavos)} de gastos
              fijos
              {diasAbiertos > 0 && (
                <>
                  {" "}
                  — unos{" "}
                  <b className="cifra">
                    {formatearCentavos(
                      Math.ceil(equilibrio / diasAbiertos / 10_000) * 10_000,
                    )}
                  </b>{" "}
                  por cada uno de los {diasAbiertos} días con ventas
                </>
              )}
              .
            </p>
            {/* Dónde estás parado respecto de esa raya. */}
            <div className="relative h-3 overflow-hidden rounded-full bg-papel-hondo">
              <span
                className={
                  "block h-full rounded-full " +
                  (r.ventasCentavos >= equilibrio ? "bg-pago" : "bg-deuda")
                }
                style={{
                  width: `${Math.min(100, (r.ventasCentavos / Math.max(r.ventasCentavos, equilibrio)) * 100)}%`,
                }}
              />
              <span
                aria-hidden
                className="absolute inset-y-0 w-0.5 bg-tinta"
                style={{
                  left: `${Math.min(100, (equilibrio / Math.max(r.ventasCentavos, equilibrio)) * 100)}%`,
                }}
              />
            </div>
            <p className={r.ventasCentavos >= equilibrio ? "text-pago" : "text-deuda"}>
              {r.ventasCentavos >= equilibrio
                ? `Vendiste ${formatearCentavos(r.ventasCentavos - equilibrio)} por encima del equilibrio: eso es lo que deja ganancia.`
                : `Faltan ${formatearCentavos(equilibrio - r.ventasCentavos)} de ventas para cubrir los gastos.`}
            </p>
            <p className="text-xs text-tinta-suave">
              Toma los gastos variables (bolsas, comisiones, fletes) como la
              misma parte de las ventas que fueron en este período, y los
              impuestos como fijos, que es lo que son en un monotributo.
            </p>
          </div>
        </Planilla>
      )}
    </div>
  );
}
