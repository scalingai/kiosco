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
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const db = await getDb();
  const hoy = hoyLocal();
  const desde = new Date(`${hoy}T12:00:00Z`);
  desde.setUTCDate(desde.getUTCDate() - 6);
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
  const semana = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(desde);
    d.setUTCDate(d.getUTCDate() + i);
    const fecha = d.toISOString().slice(0, 10);
    return { fecha, totalCentavos: Number(porFecha.get(fecha)?.total ?? 0) };
  });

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
      at: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
