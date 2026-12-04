import "server-only";

import { inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cobrosMp, sucursales } from "@/db/schema";
import {
  conciliarDia,
  leerPagoMp,
  type CobroLeido,
  type Conciliacion,
} from "@/lib/conciliacion";
import { buscarPagosEntre } from "@/lib/mercadopago";
import type { Rango } from "@/lib/periodo";
import { listarVentas, type FilaVenta } from "@/lib/ventas";

export type VentaCruzada = FilaVenta & { montoCentavos: number };

export type ConciliacionDia = Conciliacion<VentaCruzada> & {
  entroCentavos: number;
  cargadoCentavos: number;
  /** sucursales que no se pudieron leer, con el motivo */
  errores: string[];
  conectadas: number;
};

/**
 * Las ventas del día cobradas por Mercado Pago o banco, contra lo que de
 * verdad entró a las cuentas de Mercado Pago conectadas. Sólo lee: no da por
 * cobrada ninguna venta ni toca `cobros_mp`.
 */
export async function leerConciliacionDia(rango: Rango): Promise<ConciliacionDia> {
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id, nombre: sucursales.nombre })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));

  // El día argentino entero, de 00:00 a 23:59:59 (UTC−3, sin horario de verano).
  const desde = new Date(`${rango.fecha}T00:00:00-03:00`);
  const hasta = new Date(`${rango.fecha}T23:59:59.999-03:00`);

  const errores: string[] = [];
  const porId = new Map<string, CobroLeido>();
  await Promise.all(
    conectadas.map(async (s) => {
      try {
        for (const crudo of await buscarPagosEntre(s.id, desde, hasta)) {
          const cobro = leerPagoMp(crudo);
          // Dos sucursales con la misma cuenta devuelven los mismos pagos.
          if (cobro) porId.set(cobro.mpId, cobro);
        }
      } catch (e) {
        errores.push(`${s.nombre}: ${e instanceof Error ? e.message : "no respondió"}`);
      }
    }),
  );
  const cobros = [...porId.values()];

  const ventas: VentaCruzada[] = (await listarVentas(rango))
    .filter((v) => !v.anulada && !v.pendiente)
    .map((v) => ({
      ...v,
      montoCentavos: (v.porMedio.mercadopago ?? 0) + (v.porMedio.banco ?? 0),
    }))
    .filter((v) => v.montoCentavos > 0);

  const vinculos = new Map<string, string>();
  if (ventas.length) {
    const filas = await db
      .select({ ventaId: cobrosMp.ventaId, mpId: cobrosMp.mpId })
      .from(cobrosMp)
      .where(inArray(cobrosMp.ventaId, ventas.map((v) => v.id)));
    for (const f of filas) if (f.ventaId) vinculos.set(f.ventaId, f.mpId);
  }

  const resultado = conciliarDia(ventas, cobros, vinculos);
  return {
    ...resultado,
    entroCentavos: cobros
      .filter((c) => c.estado === "approved" && c.montoCentavos > 0)
      .reduce((t, c) => t + c.montoCentavos, 0),
    cargadoCentavos: ventas.reduce((t, v) => t + v.montoCentavos, 0),
    errores,
    conectadas: conectadas.length,
  };
}
