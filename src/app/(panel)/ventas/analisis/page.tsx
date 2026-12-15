import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import CalendarioCaja from "@/components/CalendarioCaja";
import { MapaDeHoras } from "@/components/GraficosVentas";
import Planilla from "@/components/Planilla";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import Tira from "@/components/Tira";
import TablaProductosVendidos from "@/components/TablaProductosVendidos";
import {
  demanda,
  plataDormida,
  porDia,
  porHora,
  productosVendidos,
  rangoAnterior,
  resumen,
  ventasPorRubro,
  type Demanda,
  type Dormido,
  type RubroVendido,
} from "@/lib/analisis";
import { porcentajeArribaDelCosto } from "@/lib/analisis-cuentas";
import { diasDeCaja, plataEnElNegocio } from "@/lib/bitacora";
import { ETIQUETA_MEDIO, MEDIOS } from "@/lib/negocio";
import { hoy, leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { contarDeudores } from "@/lib/ventas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Análisis de ventas — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

/** "+12%" / "−8%" contra el período anterior; nada si no hay con qué comparar. */
function variacion(
  ahora: number,
  antes: number | null,
  contra = "el anterior",
): string | null {
  if (antes == null || antes <= 0) return null;
  const p = Math.round(((ahora - antes) / antes) * 100);
  return `${p > 0 ? "+" : p < 0 ? "−" : "±"}${Math.abs(p)}% que ${contra}`;
}

/**
 * «Análisis»: qué se vende, cuándo y a qué ritmo.
 *
 * Es una solapa de Ventas y no una sección nueva (CLAUDE.md: el menú tiene
 * cinco y no se le agregan más). Sigue el esqueleto de las planillas:
 * período → solapas → tira → tablas. Los gráficos van entre la tira y las
 * tablas porque responden "cuándo", y las tablas "qué".
 */
export default async function Analisis({
  searchParams,
}: PageProps<"/ventas/analisis">) {
  const params = await searchParams;
  const rango = resolverRango(
    leerPeriodo(uno(params.periodo) ?? "mes"),
    leerFecha(uno(params.fecha)),
  );
  const anterior = rangoAnterior(rango);

  const contra = rango.periodo === "dia" ? "el mismo día de la semana pasada" : "el anterior";

  // El calendario muestra el mes del día que se está mirando (con «todo», el
  // de hoy): un calendario de varios meses ya no se lee de un vistazo.
  const hoyIso = hoy();
  const mes = (rango.periodo === "todo" ? hoyIso : rango.fecha).slice(0, 7);
  const finDeMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

  const [r, rAntes, dias, diasCaja, plata, horas, productos, rubros, dormidos, ritmo, deben] = await Promise.all([
    resumen(rango),
    anterior ? resumen(anterior) : Promise.resolve(null),
    // Sólo para saber desde cuándo hay ventas cuando el período es «todo».
    rango.desde ? Promise.resolve([]) : porDia(rango),
    diasDeCaja(`${mes}-01`, finDeMes),
    plataEnElNegocio(hoyIso),
    porHora(rango),
    productosVendidos(rango),
    ventasPorRubro(rango),
    plataDormida(hoy()),
    demanda(hoy()),
    contarDeudores(),
  ]);

  // Al peso: los centavos de un promedio son ruido en un mostrador.
  const ticket = r.ventas ? Math.round(r.cobradoCentavos / r.ventas / 100) * 100 : 0;
  const ganancia = r.conCostoCentavos - r.costoCentavos;
  // Sobre qué parte de lo vendido se sabe la ganancia. Lo que entró como total
  // suelto no tiene costo: no suma como ganancia entera ni como cero.
  const cobertura =
    r.cobradoCentavos > 0
      ? Math.min(100, Math.round((r.conCostoCentavos / r.cobradoCentavos) * 100))
      : 0;
  const masUsado = MEDIOS.reduce((a, b) => (r.porMedio[a] >= r.porMedio[b] ? a : b));

  // Días que abarca el período (hasta hoy), para el «te dura» de cada producto.
  const diasDelRango = (() => {
    const fin = rango.hasta && rango.hasta < hoy() ? rango.hasta : hoy();
    const ini = rango.desde ?? dias[0]?.fecha ?? fin;
    return Math.max(
      1,
      Math.round((Date.parse(`${fin}T12:00:00Z`) - Date.parse(`${ini}T12:00:00Z`)) / 86_400_000) + 1,
    );
  })();

  const totalRubros = rubros.reduce((t, x) => t + x.vendidoCentavos, 0);
  const columnasRubros: Columna<RubroVendido>[] = [
    {
      clave: "rubro",
      titulo: "Rubro",
      ancho: "min-w-36",
      celda: (x) => <span className="font-medium">{x.rubro}</span>,
      total: (xs) => (
        <span className="text-xs font-normal text-tinta-suave">
          {xs.length === 1 ? "1 rubro" : `${xs.length} rubros`}
        </span>
      ),
    },
    {
      clave: "unidades",
      titulo: "Unidades",
      numerica: true,
      celda: (x) => x.unidades,
      total: (xs) => xs.reduce((t, x) => t + x.unidades, 0),
    },
    {
      clave: "vendido",
      titulo: "Vendido",
      numerica: true,
      celda: (x) => <span className="font-medium">{formatearCentavos(x.vendidoCentavos)}</span>,
      total: (xs) => formatearCentavos(xs.reduce((t, x) => t + x.vendidoCentavos, 0)),
    },
    {
      clave: "ganancia",
      titulo: "Ganancia",
      ayuda: "con el costo al vender",
      numerica: true,
      celda: (x) =>
        x.gananciaCentavos != null ? (
          <span className={x.gananciaCentavos < 0 ? "text-deuda" : "text-pago"}>
            {formatearCentavos(x.gananciaCentavos)}
          </span>
        ) : (
          <Nada />
        ),
      total: (xs) => {
        const con = xs.filter((x) => x.gananciaCentavos != null);
        return con.length ? formatearCentavos(con.reduce((t, x) => t + x.gananciaCentavos!, 0)) : <Nada />;
      },
    },
    {
      clave: "pct",
      titulo: "% s/ costo",
      ayuda: "arriba del costo",
      numerica: true,
      celda: (x) => {
        const p = porcentajeArribaDelCosto(x.gananciaCentavos, x.costoCentavos);
        return p != null ? `${Math.round(p)}%` : <Nada />;
      },
      total: (xs) => {
        const con = xs.filter((x) => x.gananciaCentavos != null);
        const p = porcentajeArribaDelCosto(
          con.length ? con.reduce((t, x) => t + x.gananciaCentavos!, 0) : null,
          con.reduce((t, x) => t + x.costoCentavos, 0),
        );
        return p != null ? `${Math.round(p)}%` : <Nada />;
      },
    },
    {
      clave: "parte",
      titulo: "Parte",
      numerica: true,
      celda: (x) => {
        const p = totalRubros > 0 ? (x.vendidoCentavos / totalRubros) * 100 : 0;
        return (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-12 overflow-hidden rounded-full bg-papel-hondo">
              <span
                className="block h-full rounded-full bg-tinta/70"
                style={{ width: `${Math.max(2, p)}%` }}
              />
            </span>
            <span className="text-tinta-suave">{p < 1 ? "<1" : Math.round(p)}%</span>
          </span>
        );
      },
      total: () => "100%",
    },
  ];

  const totalParado = dormidos.reduce((t, d) => t + (d.paradaCentavos ?? 0), 0);
  const columnasDormidos: Columna<Dormido>[] = [
    {
      clave: "producto",
      titulo: "Producto",
      ancho: "min-w-44",
      celda: (d) => (
        <>
          <span className="font-medium">{d.nombre}</span>
          <span className="block text-[0.65rem] text-tinta-suave">{d.rubro}</span>
        </>
      ),
      total: (ds) => (
        <span className="text-xs font-normal text-tinta-suave">
          {ds.length === 1 ? "1 producto" : `${ds.length} productos`}
        </span>
      ),
    },
    { clave: "hay", titulo: "Hay", numerica: true, celda: (d) => d.hay },
    {
      clave: "costo",
      titulo: "Costo",
      ayuda: "de cada una",
      numerica: true,
      celda: (d) => (d.costoCentavos != null ? formatearCentavos(d.costoCentavos) : <Nada />),
    },
    {
      clave: "parada",
      titulo: "Plata parada",
      ayuda: "hay × costo",
      numerica: true,
      celda: (d) =>
        d.paradaCentavos != null ? (
          <span className="font-medium">{formatearCentavos(d.paradaCentavos)}</span>
        ) : (
          <Nada />
        ),
      total: () => formatearCentavos(totalParado),
    },
  ];

  const columnasRitmo: Columna<Demanda>[] = [
    {
      clave: "producto",
      titulo: "Producto",
      ancho: "min-w-44",
      celda: (d) => (
        <>
          <span className="font-medium">{d.nombre}</span>
          {d.falta && (
            <span className="ml-1.5 rounded bg-deuda-tenue px-1 py-px text-[0.6rem] font-medium text-deuda">
              falta
            </span>
          )}
        </>
      ),
    },
    {
      clave: "semanas",
      titulo: "Últimas 4 semanas",
      ayuda: "unidades, la última a la derecha",
      numerica: true,
      celda: (d) => {
        const max = Math.max(1, ...d.semanas);
        return (
          <span className="inline-flex items-end gap-1" title={d.semanas.join(" · ")}>
            {d.semanas.map((n, i) => (
              <span key={i} className="flex flex-col items-center">
                <span
                  className="block w-3 rounded-t-[2px] bg-tinta/70"
                  style={{ height: Math.max(2, (n / max) * 18) }}
                />
                <span className="text-[0.6rem] text-tinta-suave">{n}</span>
              </span>
            ))}
          </span>
        );
      },
    },
    {
      clave: "semana",
      titulo: "Por semana",
      ayuda: "promedio",
      numerica: true,
      celda: (d) => (
        <span className="font-medium">
          {d.porSemana >= 10 ? Math.round(d.porSemana) : d.porSemana.toFixed(1).replace(".", ",")}
        </span>
      ),
    },
    {
      clave: "proxima",
      titulo: "Próxima semana",
      ayuda: "al mismo ritmo",
      numerica: true,
      celda: (d) =>
        d.diasConVenta < 4 ? (
          <span className="text-tinta-suave" title="Se vendió en menos de 4 días: el promedio todavía no dice mucho.">
            pocos datos
          </span>
        ) : (
          <span>≈ {Math.ceil(d.porSemana)}</span>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <CabeceraVentas rango={rango} activa="/ventas/analisis" deben={deben} />

      <Tira
        datos={[
          {
            etiqueta: "Ventas",
            valor: r.ventas,
            pie: variacion(r.ventas, rAntes?.ventas ?? null, contra) ?? undefined,
          },
          {
            etiqueta: "Ticket promedio",
            valor: formatearCentavos(ticket),
            pie:
              variacion(
                ticket,
                rAntes && rAntes.ventas ? rAntes.cobradoCentavos / rAntes.ventas : null,
                contra,
              ) ?? undefined,
          },
          {
            etiqueta: "Ganancia",
            valor: r.conCostoCentavos > 0 ? formatearCentavos(ganancia) : "—",
            tono: r.conCostoCentavos > 0 ? (ganancia < 0 ? "deuda" : "pago") : "suave",
            pie:
              r.conCostoCentavos > 0
                ? `sobre el ${cobertura}% de lo vendido, el que tiene costo`
                : "ninguna venta tiene costo cargado",
          },
          ...MEDIOS.filter((m) => m !== "banco" || r.porMedio[m] > 0).map((m) => ({
            etiqueta: ETIQUETA_MEDIO[m],
            valor: formatearCentavos(r.porMedio[m]),
            tono: (r.porMedio[m] > 0 ? "normal" : "suave") as "normal" | "suave",
            pie:
              r.cobradoCentavos > 0
                ? `${Math.round((r.porMedio[m] / r.cobradoCentavos) * 100)}% del total${m === masUsado && r.porMedio[m] > 0 ? " · el más usado" : ""}`
                : undefined,
          })),
        ]}
        destacado={{
          etiqueta: "Cobrado",
          valor: formatearCentavos(r.cobradoCentavos),
          pie:
            variacion(r.cobradoCentavos, rAntes?.cobradoCentavos ?? null, contra) ??
            rango.titulo,
        }}
      />

      <Planilla titulo="Bitácora de la caja" derecha="lo que entró y salió cada día">
        <CalendarioCaja mes={mes} dias={diasCaja} plata={plata} hoy={hoyIso} />
      </Planilla>

      <Planilla titulo="Horas de más movimiento" derecha="ventas del mostrador">
        <div className="py-3">
          <MapaDeHoras celdas={horas} />
        </div>
      </Planilla>

      <Planilla titulo="Por rubro" derecha={rango.titulo}>
        <Tabla
          columnas={columnasRubros}
          filas={rubros}
          claveDe={(x) => x.rubro}
          vacio="No se vendió nada con detalle de productos en este período."
        />
      </Planilla>

      <Planilla titulo="Lo más vendido" derecha={rango.titulo}>
        {productos.length ? (
          <TablaProductosVendidos productos={productos} diasDelRango={diasDelRango} />
        ) : (
          <p className="px-1 py-3 text-sm text-tinta-suave">
            No se vendió nada con detalle de productos en este período.
          </p>
        )}
      </Planilla>

      <Planilla titulo="Plata dormida" derecha="con stock y sin vender en 14 días">
        <Tabla
          columnas={columnasDormidos}
          filas={dormidos}
          claveDe={(d) => d.id}
          cabeceraFija
          vacio="No hay productos con stock sin movimiento en los últimos 14 días."
        />
        <p className="pb-2 text-xs text-tinta-suave">
          Stock calculado de conteos, compras y ventas. Lo que no tiene costo
          cargado muestra «—» y no suma a la plata parada.
        </p>
      </Planilla>

      <Planilla
        titulo="Ritmo de venta: qué reponer"
        derecha="últimas 4 semanas, sin importar el período elegido"
      >
        <Tabla
          columnas={columnasRitmo}
          filas={ritmo.slice(0, 30)}
          claveDe={(d) => d.productoId}
          vacio="Todavía no hay ventas de productos del catálogo en las últimas cuatro semanas."
        />
        <p className="pb-2 text-xs text-tinta-suave">
          Es el promedio de las últimas cuatro semanas, no una predicción
          mágica: con meses de historia, un modelo más fino no acertaría más.
          Fijate en las barritas si viene subiendo o bajando. La app no lleva
          cuánto hay en la góndola, así que «cuánto pedir» es esto menos lo que
          te queda.
        </p>
      </Planilla>
    </div>
  );
}
