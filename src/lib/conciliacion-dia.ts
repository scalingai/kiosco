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
  /**
   * Para cada cobro sin venta, la venta EN EFECTIVO del mismo monto más
   * cercana (±15 min): casi siempre es una transferencia que se cargó como
   * efectivo. Es una sospecha para que la mire una persona, no se corrige sola.
   */
  posibles: Map<string, FilaVenta>;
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

  const todas = await listarVentas(rango);
  const ventas: VentaCruzada[] = todas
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

  const efectivo = todas.filter(
    (v) =>
      !v.anulada &&
      !v.pendiente &&
      Object.keys(v.porMedio).length === 1 &&
      (v.porMedio.efectivo ?? 0) === v.totalCentavos,
  );
  const posibles = new Map<string, FilaVenta>();
  const tomadas = new Set<string>();
  for (const c of [...resultado.cobrosSinVenta].sort((a, b) => a.fechaEn.getTime() - b.fechaEn.getTime())) {
    let mejor: FilaVenta | null = null;
    let distancia = Infinity;
    for (const v of efectivo) {
      if (tomadas.has(v.id) || v.totalCentavos !== c.montoCentavos) continue;
      const d = Math.abs(v.cuando.getTime() - c.fechaEn.getTime());
      if (d <= 15 * 60_000 && d < distancia) {
        mejor = v;
        distancia = d;
      }
    }
    if (mejor) {
      tomadas.add(mejor.id);
      posibles.set(c.mpId, mejor);
    }
  }

  return {
    ...resultado,
    posibles,
    entroCentavos: cobros
      .filter((c) => c.estado === "approved" && c.montoCentavos > 0)
      .reduce((t, c) => t + c.montoCentavos, 0),
    cargadoCentavos: ventas.reduce((t, v) => t + v.montoCentavos, 0),
    errores,
    conectadas: conectadas.length,
  };
}

/**
 * La conciliación de un día en JSON plano, para el asistente (`/api/carga`):
 * lo que no cruzó solo, para revisarlo y, si se valida, asociarlo con la
 * acción `asociarCobro` o cargarlo con `cargarVentaDesdeCobro`.
 */
export async function resumenConciliacion(fecha?: string) {
  const dia =
    fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)
      ? fecha
      : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(
          new Date(),
        );
  const c = await leerConciliacionDia({
    periodo: "dia",
    fecha: dia,
    desde: dia,
    hasta: dia,
    titulo: dia,
    esActual: false,
  });
  const cobro = (x: CobroLeido) => ({
    mpId: x.mpId,
    cuando: x.fechaEn,
    montoCentavos: x.montoCentavos,
    tipo: x.tipo,
    medio: x.medio,
    pagador: x.pagadorNombre,
    esQr: !!x.referenciaExterna,
  });
  const venta = (v: FilaVenta) => ({
    id: v.id,
    cuando: v.cuando,
    totalCentavos: v.totalCentavos,
    porMedio: v.porMedio,
    detalle: v.detalle,
    pendiente: v.pendiente,
  });
  return {
    fecha: dia,
    conectadas: c.conectadas,
    errores: c.errores,
    entroCentavos: c.entroCentavos,
    cargadoCentavos: c.cargadoCentavos,
    pareadas: c.pareadas.length,
    /** cruzadas por monto y hora pero SIN vínculo guardado: se pueden asociar */
    cruzadasSinVinculo: c.pareadas
      .filter((p) => !p.porVinculo)
      .map((p) => ({ venta: venta(p.venta), cobro: cobro(p.cobro) })),
    cobrosSinVenta: c.cobrosSinVenta.map((x) => ({
      ...cobro(x),
      /** venta EN EFECTIVO del mismo monto a ±15 min: sospecha, no certeza */
      posibleEnEfectivo: c.posibles.has(x.mpId) ? venta(c.posibles.get(x.mpId)!) : null,
    })),
    ventasSinCobro: c.ventasSinCobro.map(venta),
  };
}
