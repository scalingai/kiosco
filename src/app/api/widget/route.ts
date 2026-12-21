import { NextResponse } from "next/server";
import { and, gte, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { ventas } from "@/db/schema";
import { hoyLocal } from "@/lib/fechas";

/**
 * Resumen para el widget del celu (2026-12-16, pedido de Agus). PÚBLICO a
 * propósito (ver middleware), sabiendo que la facturación del día queda a la
 * vista de quien tenga la URL: el widget no puede guardar el PIN ni un token.
 * Por eso devuelve SOLO agregados del día y
 * de la semana: nada de clientes, costos, proveedores ni renglones.
 *
 * Cuenta igual que `ventasPorDia`: sin anuladas y sin QR pendientes.
 * `ticket` sale sólo de las ventas de carrito (total_declarado = false): una
 * carga a mano tipo "vendí $40.000 en la mañana" no es UNA venta y rompería
 * el promedio.
 *
 * `?dias=N` (2026-12-21, pedido de Agus: el gráfico del mes no mostraba los
 * días de antes de instalar el widget) agrega `historial`: el total de cada
 * día de los últimos N días, hasta 400. Sigue siendo sólo un agregado diario.
 */
export const dynamic = "force-dynamic";

export async function GET(pedido: Request) {
  const db = await getDb();
  const hoy = hoyLocal();
  const pedidos = Number(new URL(pedido.url).searchParams.get("dias"));
  const dias = Number.isInteger(pedidos) && pedidos > 7 ? Math.min(pedidos, 400) : 7;
  const desde = new Date(`${hoy}T12:00:00Z`);
  desde.setUTCDate(desde.getUTCDate() - (dias - 1));
  const inicioSemana = new Date(`${hoy}T12:00:00Z`);
  inicioSemana.setUTCDate(inicioSemana.getUTCDate() - 6);
  const desdeIso = desde.toISOString().slice(0, 10);

  const filas = await db
    .select({
      fecha: ventas.fecha,
      total: sql<string>`coalesce(sum(${ventas.montoCentavos}), 0)`,
      cantidad: sql<string>`count(*)`,
      totalCarrito: sql<string>`coalesce(sum(${ventas.montoCentavos}) filter (where ${ventas.totalDeclarado} = false), 0)`,
      cantidadCarrito: sql<string>`count(*) filter (where ${ventas.totalDeclarado} = false)`,
    })
    .from(ventas)
    .where(and(isNull(ventas.anuladoEn), isNull(ventas.pendienteEn), gte(ventas.fecha, desdeIso)))
    .groupBy(ventas.fecha);

  const porFecha = new Map(filas.map((f) => [String(f.fecha), f]));
  const serie = (inicio: Date, n: number) => Array.from({ length: n }, (_, i) => {
    const d = new Date(inicio);
    d.setUTCDate(d.getUTCDate() + i);
    const fecha = d.toISOString().slice(0, 10);
    return { fecha, totalCentavos: Number(porFecha.get(fecha)?.total ?? 0) };
  });
  const semana = serie(inicioSemana, 7);
  const historial = dias > 7 ? serie(desde, dias) : undefined;

  const h = porFecha.get(hoy);
  const cantCarrito = Number(h?.cantidadCarrito ?? 0);

  return NextResponse.json(
    {
      fecha: hoy,
      facturacionCentavos: Number(h?.total ?? 0),
      ventas: Number(h?.cantidad ?? 0),
      // null y no cero: sin ventas de carrito el promedio no existe todavía
      ticketCentavos: cantCarrito ? Math.round(Number(h?.totalCarrito ?? 0) / cantCarrito) : null,
      semana,
      historial,
      at: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
