import "server-only";

/**
 * Recalcular por TANDA el costo congelado de ventas que ya se hicieron
 * (2026-12-10, pedido de Agus: «Recalculá desde el 30/11»).
 *
 * Las ventas guardaban el costo de la última compra. Desde el PR #62 cada venta
 * nueva guarda el de la tanda de donde sale (`src/lib/tandas.ts`); esto hace la
 * misma cuenta hacia atrás: recorre las ventas en el orden en que se hicieron
 * y, para cada renglón, arma las tandas y el stock COMO ESTABAN en ese momento
 * (sólo lo contado, comprado, vendido y ajustado antes) y le pone ese costo.
 *
 * Es la única excepción a «el costo congelado no se reescribe», y la decidió
 * Agus. Por eso es explícita, va con vista previa (`aplicar = false` no toca
 * nada) y sólo cambia `costo_unitario_centavos`: ni precios, ni totales, ni
 * cobros. Donde la cuenta no sabe (nunca contado ni comprado), deja el costo
 * que estaba.
 *
 * Relleno (2026-12-19, pedido de Agus: «podés arreglarlo»): un renglón que se
 * vendió SIN costo (null) antes de que el producto tuviera compra o costo a
 * mano queda «—» para siempre, y Finanzas lo cuenta fuera de la cobertura. Si
 * la cuenta por tanda no sabe y el renglón está en null, se le pone el costo
 * que el producto tiene HOY: el de su última compra con costo, o si no el costo
 * a mano. Sólo toca nulls: un costo ya congelado no se pisa con éste.
 */

import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { compras, comprasItems, productos, stockAjustes, ventas, ventasItems } from "@/db/schema";
import {
  calcularExistencias,
  entroDespues,
  raizDe,
  type Ajuste,
  type Conteo,
  type Entrada,
  type Salida,
  type Vinculo,
} from "@/lib/existencias";
import { costoConIva, costoDeReferencia } from "@/lib/negocio";
import { armarTandas, costoDeLaSalida, type CompraDeTanda } from "@/lib/tandas";

export type CambioDeCosto = {
  itemId: string;
  fecha: string;
  producto: string;
  cantidad: number;
  antes: number | null;
  despues: number;
};

export type Recalculo = {
  desde: string;
  aplicado: boolean;
  renglonesRevisados: number;
  renglonesQueCambian: number;
  /** suma de costo × cantidad de los renglones revisados */
  costoAntesCentavos: number;
  costoDespuesCentavos: number;
  /** lo que cambia la ganancia: positivo = se ganó más de lo que decía */
  diferenciaGananciaCentavos: number;
  /** renglones que estaban sin costo y se rellenan con el costo de hoy */
  renglonesRellenados: number;
  /** venta de esos renglones (precio × cantidad), lo que pasa a tener costo */
  ventaRellenadaCentavos: number;
  /** los que más cambian, para mirar */
  mayoresCambios: CambioDeCosto[];
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function recalcularCostosPorTanda(desde: string, aplicar: boolean): Promise<Recalculo> {
  if (!FECHA.test(desde)) throw new Error("La fecha va como AAAA-MM-DD");
  const db = await getDb();

  const [filasCompras, conteosTodos, ajustesTodos, salidasTodas, fraccionados, manuales] = await Promise.all([
    db
      .select({
        productoId: comprasItems.productoId,
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        importeCentavos: comprasItems.importeCentavos,
        descuentoCentavos: comprasItems.descuentoCentavos,
        fecha: compras.fecha,
        creadoEn: compras.creadoEn,
        enBlanco: compras.enBlanco,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .where(and(isNull(compras.anuladoEn), isNotNull(comprasItems.productoId)))
      .orderBy(asc(compras.fecha), asc(compras.creadoEn)),
    db
      .select({ productoId: stockAjustes.productoId, cantidad: stockAjustes.cantidad, en: stockAjustes.en })
      .from(stockAjustes)
      .where(and(eq(stockAjustes.tipo, "conteo"), isNull(stockAjustes.anuladoEn))),
    db
      .select({ productoId: stockAjustes.productoId, cantidad: stockAjustes.cantidad, en: stockAjustes.en })
      .from(stockAjustes)
      .where(and(sql`${stockAjustes.tipo} <> 'conteo'`, isNull(stockAjustes.anuladoEn))),
    // Todas las ventas vivas, en el orden en que se hicieron: las de antes de
    // `desde` también descuentan stock, aunque no se recalculen.
    db
      .select({
        itemId: ventasItems.id,
        productoId: ventasItems.productoId,
        descripcion: ventasItems.descripcion,
        cantidad: ventasItems.cantidad,
        precio: ventasItems.precioUnitarioCentavos,
        costo: ventasItems.costoUnitarioCentavos,
        en: ventas.creadoEn,
        fecha: ventas.fecha,
        posicion: ventasItems.posicion,
        ventaId: ventas.id,
      })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(and(isNull(ventas.anuladoEn), isNotNull(ventasItems.productoId)))
      .orderBy(asc(ventas.creadoEn), asc(ventas.id), asc(ventasItems.posicion)),
    db
      .select({ id: productos.id, origen: productos.fraccionDeId, rinde: productos.fraccionRinde })
      .from(productos)
      .where(isNotNull(productos.fraccionDeId)),
    db
      .select({ id: productos.id, centavos: productos.costoManualCentavos })
      .from(productos)
      .where(isNotNull(productos.costoManualCentavos)),
  ]);

  const vinculos = new Map<string, Vinculo>(
    fraccionados.map((f) => [f.id, { origen: f.origen!, rinde: f.rinde }]),
  );
  const aMano = new Map(manuales.map((m) => [m.id, m.centavos!]));

  const raices = new Map<string, { id: string; divisor: number } | null>();
  const raiz = (id: string) => {
    if (!raices.has(id)) raices.set(id, raizDe(id, vinculos));
    return raices.get(id)!;
  };

  // Todo agrupado por la raíz que mueve, para no recorrer el kiosco entero en
  // cada renglón.
  type Grupo = {
    conteos: Conteo[];
    entradas: (Entrada & { costo: number | null })[];
    ajustes: Ajuste[];
    salidas: (Salida & { orden: number })[];
  };
  const grupos = new Map<string, Grupo>();
  const grupo = (id: string) => {
    let g = grupos.get(id);
    if (!g) grupos.set(id, (g = { conteos: [], entradas: [], ajustes: [], salidas: [] }));
    return g;
  };
  for (const c of conteosTodos) grupo(c.productoId).conteos.push(c);
  for (const a of ajustesTodos) grupo(a.productoId).ajustes.push(a);
  for (const f of filasCompras) {
    const referencia = f.unidad === "un" ? costoDeReferencia(f) : null;
    grupo(f.productoId!).entradas.push({
      productoId: f.productoId!,
      unidades: f.unidad && f.unidad !== "un" ? f.cantidad : f.cantidad * (f.unidadesPorBulto ?? 1),
      fecha: f.fecha,
      creadoEn: f.creadoEn,
      costo: referencia ? costoConIva(referencia.centavos, f.enBlanco) : null,
    });
  }
  salidasTodas.forEach((s, orden) => {
    const r = raiz(s.productoId!);
    if (r) grupo(r.id).salidas.push({ productoId: s.productoId!, cantidad: s.cantidad, en: s.en, orden });
  });

  // El costo de HOY de cada raíz, para el relleno: la última compra con costo
  // (las entradas vienen ordenadas por fecha), si no el costo a mano.
  const costoDeHoy = (id: string): number | null => {
    const g = grupos.get(id);
    if (g) {
      for (let i = g.entradas.length - 1; i >= 0; i--) {
        const c = g.entradas[i].costo;
        if (c != null) return c;
      }
    }
    return aMano.get(id) ?? null;
  };

  const cambios: CambioDeCosto[] = [];
  let rellenados = 0;
  let ventaRellenada = 0;
  let revisados = 0;
  let costoAntes = 0;
  let costoDespues = 0;

  salidasTodas.forEach((s, orden) => {
    if (s.fecha < desde) return;
    const r = raiz(s.productoId!);
    if (!r) return;
    const rellenar = () => {
      if (s.costo != null) return;
      const hoy = costoDeHoy(r.id);
      if (hoy == null) return;
      const nuevo = Math.round(hoy / r.divisor);
      rellenados++;
      ventaRellenada += Number(s.precio ?? 0) * s.cantidad;
      cambios.push({
        itemId: s.itemId,
        fecha: s.fecha,
        producto: s.descripcion ?? "",
        cantidad: s.cantidad,
        antes: null,
        despues: nuevo,
      });
    };
    const g = grupos.get(r.id);
    if (!g) return rellenar();
    const momento = { en: s.en };

    const conteos = g.conteos.filter((c) => c.en.getTime() < s.en.getTime());
    const entradas = g.entradas.filter((e) => !entroDespues(e, momento));
    const existencia = calcularExistencias({
      conteos,
      entradas,
      salidas: g.salidas.filter((x) => x.orden < orden),
      ajustes: g.ajustes.filter((a) => a.en.getTime() < s.en.getTime()),
      vinculos,
    }).get(r.id);
    if (existencia?.hay == null) return rellenar();

    let conteo: Conteo | null = null;
    for (const c of conteos) if (!conteo || c.en.getTime() > conteo.en.getTime()) conteo = c;
    const tandas = armarTandas({
      conteo,
      compras: entradas.map<CompraDeTanda>((e) => ({
        unidades: e.unidades,
        costo: e.costo,
        fecha: e.fecha,
        creadoEn: e.creadoEn,
      })),
      costoManual: aMano.get(r.id) ?? null,
    });
    const costoRaiz = costoDeLaSalida(tandas, existencia.hay, s.cantidad / r.divisor);
    if (costoRaiz == null) return rellenar();
    const nuevo = Math.round(costoRaiz / r.divisor);

    revisados++;
    const viejo = s.costo == null ? null : Number(s.costo);
    costoAntes += (viejo ?? nuevo) * s.cantidad;
    costoDespues += nuevo * s.cantidad;
    if (viejo !== nuevo) {
      cambios.push({
        itemId: s.itemId,
        fecha: s.fecha,
        producto: s.descripcion ?? "",
        cantidad: s.cantidad,
        antes: viejo,
        despues: nuevo,
      });
    }
  });

  if (aplicar && cambios.length) {
    await db.transaction(async (tx) => {
      for (const c of cambios) {
        await tx
          .update(ventasItems)
          .set({ costoUnitarioCentavos: c.despues })
          .where(eq(ventasItems.id, c.itemId));
      }
    });
  }

  const impacto = (c: CambioDeCosto) => Math.abs(((c.antes ?? c.despues) - c.despues) * c.cantidad);
  return {
    desde,
    aplicado: aplicar && cambios.length > 0,
    renglonesRevisados: revisados,
    renglonesQueCambian: cambios.length,
    renglonesRellenados: rellenados,
    ventaRellenadaCentavos: ventaRellenada,
    costoAntesCentavos: costoAntes,
    costoDespuesCentavos: costoDespues,
    diferenciaGananciaCentavos: costoAntes - costoDespues,
    mayoresCambios: [...cambios].sort((a, b) => impacto(b) - impacto(a)).slice(0, 15),
  };
}
