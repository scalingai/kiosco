import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import { BarrasPorDia, MapaDeHoras } from "@/components/GraficosVentas";
import Planilla from "@/components/Planilla";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import Tira from "@/components/Tira";
import {
  demanda,
  porDia,
  porHora,
  productosVendidos,
  rangoAnterior,
  resumen,
  type Demanda,
  type ProductoVendido,
} from "@/lib/analisis";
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
function variacion(ahora: number, antes: number | null): string | null {
  if (antes == null || antes <= 0) return null;
  const p = Math.round(((ahora - antes) / antes) * 100);
  return `${p > 0 ? "+" : p < 0 ? "−" : "±"}${Math.abs(p)}% que el anterior`;
}

/** La flecha de tendencia de un producto, con el número al lado. */
function Tendencia({ ahora, antes }: { ahora: number; antes: number | null }) {
  if (antes == null) return <Nada />;
  if (antes === 0) {
    return <span className="text-pago">nuevo</span>;
  }
  const p = Math.round(((ahora - antes) / antes) * 100);
  if (p === 0) return <span className="text-tinta-suave">igual</span>;
  return (
    <span className={p > 0 ? "text-pago" : "text-deuda"}>
      {p > 0 ? "▲" : "▼"} {Math.abs(p)}%
    </span>
  );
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

  const [r, rAntes, dias, horas, productos, ritmo, deben] = await Promise.all([
    resumen(rango),
    anterior ? resumen(anterior) : Promise.resolve(null),
    porDia(rango),
    porHora(rango),
    productosVendidos(rango),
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

  const columnasProductos: Columna<ProductoVendido>[] = [
    {
      clave: "producto",
      titulo: "Producto",
      ancho: "min-w-44",
      celda: (p) => <span className="font-medium">{p.nombre}</span>,
      total: (ps) => (
        <span className="text-xs font-normal text-tinta-suave">
          {ps.length === 1 ? "1 producto" : `${ps.length} productos`}
        </span>
      ),
    },
    {
      clave: "unidades",
      titulo: "Unidades",
      numerica: true,
      celda: (p) => p.unidades,
    },
    {
      clave: "vendido",
      titulo: "Vendido",
      ayuda: "a precio de góndola",
      numerica: true,
      celda: (p) => (
        <span className="font-medium">{formatearCentavos(p.vendidoCentavos)}</span>
      ),
    },
    {
      clave: "parte",
      titulo: "Parte",
      numerica: true,
      celda: (p) => {
        const total = productos.reduce((t, x) => t + x.vendidoCentavos, 0);
        const pc = total > 0 ? (p.vendidoCentavos / total) * 100 : 0;
        return (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-12 overflow-hidden rounded-full bg-papel-hondo">
              <span
                className="block h-full rounded-full bg-tinta/70"
                style={{ width: `${Math.max(2, pc)}%` }}
              />
            </span>
            <span className="text-tinta-suave">{pc < 1 ? "<1" : Math.round(pc)}%</span>
          </span>
        );
      },
    },
    {
      clave: "ganancia",
      titulo: "Ganancia",
      ayuda: "con el costo al vender",
      numerica: true,
      celda: (p) =>
        p.gananciaCentavos != null ? (
          <span className={p.gananciaCentavos < 0 ? "text-deuda" : "text-pago"}>
            {formatearCentavos(p.gananciaCentavos)}
          </span>
        ) : (
          <Nada />
        ),
    },
    {
      clave: "tendencia",
      titulo: "vs. antes",
      ayuda: "unidades",
      numerica: true,
      celda: (p) => <Tendencia ahora={p.unidades} antes={p.unidadesAntes} />,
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
            pie: variacion(r.ventas, rAntes?.ventas ?? null) ?? undefined,
          },
          {
            etiqueta: "Ticket promedio",
            valor: formatearCentavos(ticket),
            pie:
              variacion(
                ticket,
                rAntes && rAntes.ventas ? rAntes.cobradoCentavos / rAntes.ventas : null,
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
          ...MEDIOS.map((m) => ({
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
            variacion(r.cobradoCentavos, rAntes?.cobradoCentavos ?? null) ??
            rango.titulo,
        }}
      />

      <div className="grid gap-3 escritorio:grid-cols-2">
        {rango.periodo !== "dia" && (
          <Planilla titulo="Día por día" derecha={rango.titulo}>
            <div className="py-3">
              {dias.length ? (
                <BarrasPorDia dias={dias} />
              ) : (
                <p className="text-sm text-tinta-suave">No hubo ventas en este período.</p>
              )}
            </div>
          </Planilla>
        )}
        <Planilla titulo="Horas de más movimiento" derecha="ventas del mostrador">
          <div className="py-3">
            <MapaDeHoras celdas={horas} />
          </div>
        </Planilla>
      </div>

      <Planilla titulo="Lo más vendido" derecha={rango.titulo}>
        <Tabla
          columnas={columnasProductos}
          filas={productos.slice(0, 30)}
          claveDe={(p) => p.clave}
          vacio="No se vendió nada con detalle de productos en este período."
        />
        {productos.length > 30 && (
          <p className="pb-2 text-xs text-tinta-suave">
            Se muestran los 30 que más facturaron de {productos.length}.
          </p>
        )}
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
