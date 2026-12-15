import "server-only";
import { and, eq, gte, isNotNull, isNull, lte, notInArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import {
  compras,
  comprasPagos,
  consignacionMovimientos,
  gastos,
  movimientos,
  pasesDeCaja,
  ventas,
  ventasPagos,
} from "@/db/schema";
import { MEDIOS, medioVacio, type MedioPago, type PorMedio } from "@/lib/negocio";
import { listarStock } from "@/lib/stock";

/*
 * La bitácora de la caja: lo que ENTRÓ y lo que SALIÓ cada día, como el
 * calendario de un diario de trading (pedido de Agus, 15/12).
 *
 * Mismo criterio que el balance del día (`balanceDelDia` en caja.ts), pero
 * sumado en la base de un saque en vez de día por día:
 *
 * - Entra: ventas cobradas (ni anuladas ni esperando el cobro) y lo que pagaron
 *   los que tenían fiado.
 * - Sale: compras el día que se PAGARON (no el que llegó la mercadería), gastos
 *   del negocio, pagos de consignación y retiros de los socios.
 * - No entra ni sale: la inversión (salió del bolsillo de un socio, nunca pasó
 *   por la caja) y las compras que pagó un socio (`compras.socio_id`).
 * - Los pases entre cajas (efectivo → Mercado Pago) mueven el reparto por
 *   medio, no el total.
 *
 * El retiro sí sale acá, aunque no sea un gasto: para la ganancia no cuenta,
 * pero la plata ya no está en la caja, y lo que esta pantalla contesta es
 * cuánta plata tendría que haber.
 */

export type DiaDeCaja = {
  fecha: string;
  entro: number;
  salio: number;
  /** De lo que salió, cuánto fue mercadería (compras pagadas). */
  enMercaderia: number;
  /** De lo que salió, cuánto fueron retiros de los socios. */
  retiros: number;
  entroPorMedio: PorMedio;
  salioPorMedio: PorMedio;
};

function fechas(columna: AnyPgColumn, desde: string | null, hasta: string | null): (SQL | undefined)[] {
  return [desde ? gte(columna, desde) : undefined, hasta ? lte(columna, hasta) : undefined];
}

const num = (v: string | number | null | undefined) => Number(v ?? 0);

/** Los días con movimiento entre `desde` y `hasta` (los dos incluidos; null = sin tope). */
export async function diasDeCaja(desde: string | null, hasta: string | null): Promise<DiaDeCaja[]> {
  const db = await getDb();

  // Una venta repartida en dos medios tiene filas en ventas_pagos; la que se
  // cobró con uno solo (o es vieja) no tiene, y vale su medio único.
  const medioVenta = sql<MedioPago>`coalesce(${ventasPagos.medio}, ${ventas.medio})`;
  const medioCompra = sql<MedioPago>`coalesce(${comprasPagos.medio}, ${compras.medio}, 'efectivo')`;
  const medioConsignacion = sql<MedioPago>`coalesce(${consignacionMovimientos.medio}, 'efectivo')`;

  const [entradasVentas, cobrosFiado, salidasCompras, salidasGastos, pagosConsignacion, pases] =
    await Promise.all([
      db
        .select({
          fecha: ventas.fecha,
          medio: medioVenta,
          monto: sql<string>`sum(coalesce(${ventasPagos.importeCentavos}, ${ventas.montoCentavos}))`,
        })
        .from(ventas)
        .leftJoin(ventasPagos, eq(ventasPagos.ventaId, ventas.id))
        .where(and(isNull(ventas.anuladoEn), isNull(ventas.pendienteEn), ...fechas(ventas.fecha, desde, hasta)))
        .groupBy(ventas.fecha, medioVenta),

      db
        .select({
          fecha: movimientos.fecha,
          medio: movimientos.medio,
          monto: sql<string>`sum(${movimientos.montoCentavos})`,
        })
        .from(movimientos)
        .where(
          and(
            eq(movimientos.tipo, "pago"),
            isNull(movimientos.anuladoEn),
            ...fechas(movimientos.fecha, desde, hasta),
          ),
        )
        .groupBy(movimientos.fecha, movimientos.medio),

      db
        .select({
          fecha: sql<string>`${compras.pagadoEn}`,
          medio: medioCompra,
          monto: sql<string>`sum(coalesce(${comprasPagos.importeCentavos}, ${compras.montoCentavos}))`,
        })
        .from(compras)
        .leftJoin(comprasPagos, eq(comprasPagos.compraId, compras.id))
        .where(
          and(
            isNull(compras.anuladoEn),
            isNotNull(compras.pagadoEn),
            isNull(compras.socioId),
            ...fechas(compras.pagadoEn, desde, hasta),
          ),
        )
        .groupBy(compras.pagadoEn, medioCompra),

      db
        .select({
          fecha: gastos.fecha,
          medio: gastos.medio,
          retiro: sql<boolean>`${gastos.categoria} = 'retiro'`,
          monto: sql<string>`sum(${gastos.montoCentavos})`,
        })
        .from(gastos)
        .where(
          and(
            isNull(gastos.anuladoEn),
            notInArray(gastos.categoria, ["inversion"]),
            ...fechas(gastos.fecha, desde, hasta),
          ),
        )
        .groupBy(gastos.fecha, gastos.medio, sql`${gastos.categoria} = 'retiro'`),

      db
        .select({
          fecha: consignacionMovimientos.fecha,
          medio: medioConsignacion,
          monto: sql<string>`sum(coalesce(${consignacionMovimientos.montoCentavos}, 0))`,
        })
        .from(consignacionMovimientos)
        .where(
          and(
            eq(consignacionMovimientos.tipo, "pago"),
            isNull(consignacionMovimientos.anuladoEn),
            ...fechas(consignacionMovimientos.fecha, desde, hasta),
          ),
        )
        .groupBy(consignacionMovimientos.fecha, medioConsignacion),

      db
        .select({
          fecha: pasesDeCaja.fecha,
          de: pasesDeCaja.de,
          a: pasesDeCaja.a,
          monto: sql<string>`sum(${pasesDeCaja.montoCentavos})`,
        })
        .from(pasesDeCaja)
        .where(and(isNull(pasesDeCaja.anuladoEn), ...fechas(pasesDeCaja.fecha, desde, hasta)))
        .groupBy(pasesDeCaja.fecha, pasesDeCaja.de, pasesDeCaja.a),
    ]);

  const dias = new Map<string, DiaDeCaja>();
  const dia = (fecha: string) => {
    let d = dias.get(fecha);
    if (!d) {
      d = {
        fecha,
        entro: 0,
        salio: 0,
        enMercaderia: 0,
        retiros: 0,
        entroPorMedio: medioVacio(),
        salioPorMedio: medioVacio(),
      };
      dias.set(fecha, d);
    }
    return d;
  };
  const entra = (fecha: string, medio: MedioPago, monto: number) => {
    const d = dia(fecha);
    d.entro += monto;
    d.entroPorMedio[medio] += monto;
  };
  const sale = (fecha: string, medio: MedioPago, monto: number) => {
    const d = dia(fecha);
    d.salio += monto;
    d.salioPorMedio[medio] += monto;
  };

  for (const f of entradasVentas) entra(f.fecha, f.medio, num(f.monto));
  for (const f of cobrosFiado) entra(f.fecha, f.medio, num(f.monto));
  for (const f of salidasCompras) {
    sale(f.fecha, f.medio, num(f.monto));
    dia(f.fecha).enMercaderia += num(f.monto);
  }
  for (const f of salidasGastos) {
    sale(f.fecha, f.medio, num(f.monto));
    if (f.retiro) dia(f.fecha).retiros += num(f.monto);
  }
  for (const f of pagosConsignacion) {
    sale(f.fecha, f.medio, num(f.monto));
    dia(f.fecha).enMercaderia += num(f.monto);
  }
  // El pase no es entrada ni salida del negocio: sólo cambia de caja.
  for (const f of pases) {
    const d = dia(f.fecha);
    d.entroPorMedio[f.a] += num(f.monto);
    d.salioPorMedio[f.de] += num(f.monto);
  }

  return [...dias.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export type PlataEnElNegocio = {
  /** Todo lo que entró menos todo lo que salió, desde el primer día. */
  deberiaHaber: number;
  deberiaHaberPorMedio: PorMedio;
  /** Lo que hay en la góndola, a costo: hay × costo de cada producto. */
  mercaderia: number;
  /** Productos con stock que no tienen costo: no suman (no valen cero, no se sabe). */
  sinCosto: number;
};

/** La foto de hoy: cuánta plata tendría que haber y cuánto hay en mercadería. */
export async function plataEnElNegocio(hasta: string): Promise<PlataEnElNegocio> {
  const [historia, stock] = await Promise.all([diasDeCaja(null, hasta), listarStock()]);

  const porMedio = medioVacio();
  for (const d of historia) {
    for (const m of MEDIOS) porMedio[m] += d.entroPorMedio[m] - d.salioPorMedio[m];
  }

  let mercaderia = 0;
  let sinCosto = 0;
  // El fraccionado no tiene stock propio: es el de su origen, que ya se cuenta.
  for (const f of stock) {
    if (f.fraccion || f.hay == null || f.hay <= 0) continue;
    if (f.costoRealCentavos == null) sinCosto += 1;
    else mercaderia += Math.round(f.hay * f.costoRealCentavos);
  }

  return {
    deberiaHaber: MEDIOS.reduce((t, m) => t + porMedio[m], 0),
    deberiaHaberPorMedio: porMedio,
    mercaderia,
    sinCosto,
  };
}
