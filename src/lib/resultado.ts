import {
  CATEGORIAS_GASTO,
  esGastoOperativo,
  type CategoriaGasto,
} from "@/lib/negocio";

/**
 * El estado de resultados: de lo que se vendió a lo que quedó, renglón por
 * renglón. Función pura: le entran los totales del período y sale la cascada.
 *
 * Dos reglas que no se negocian (CLAUDE.md):
 *
 * - **El margen de la mercadería sale de lo que tiene costo.** Una venta
 *   cargada como total suelto no tiene costo: no se cuenta como ganancia
 *   entera ni como cero, ni se "estima" con el promedio de las demás. Se
 *   muestra sobre qué parte de las ventas está calculado, y con cobertura
 *   parcial el resultado es un piso, no el número real.
 * - **Los porcentajes de gastos son sobre las ventas totales**, porque los
 *   gastos están enteros: el alquiler se paga aunque la venta no tenga costo.
 */

/**
 * Los gastos que crecen con lo que se vende. El resto son fijos: se pagan
 * igual aunque no entre nadie.
 *
 * Importa para el punto de equilibrio: la comisión de Mercado Pago no se
 * "cubre" con ventas, cada venta trae la suya. Los impuestos van como fijos
 * porque en un monotributo lo son; si un día se paga Ingresos Brutos sobre lo
 * facturado, eso es variable y habría que moverlo acá.
 */
export const GASTOS_VARIABLES: readonly CategoriaGasto[] = [
  "insumos",
  "comisiones",
  "fletes",
];

export type Renglon = {
  categoria: CategoriaGasto;
  montoCentavos: number;
  /** sobre las ventas totales; null si no hubo ventas */
  porcentaje: number | null;
  variable: boolean;
};

export type Resultado = {
  ventasCentavos: number;
  ventasConCostoCentavos: number;
  /** 0–100; null sin ventas */
  cobertura: number | null;
  costoMercaderiaCentavos: number;
  margenBrutoCentavos: number;
  /** margen bruto sobre lo que tiene costo, 0–100; null si nada tiene costo */
  margenBrutoPorcentaje: number | null;
  gastos: Renglon[];
  gastosFijosCentavos: number;
  gastosVariablesCentavos: number;
  /** margen bruto − gastos. Con cobertura parcial es un piso. */
  resultadoCentavos: number;
  esPiso: boolean;
  /**
   * Cuánto hay que vender en el período para cubrir los gastos fijos, con el
   * margen y los variables de este mismo período. null si no se puede
   * calcular (sin margen conocido), y "nunca" si el margen no alcanza ni para
   * los variables: cada venta pierde plata.
   */
  equilibrioCentavos: number | null | "nunca";
};

export function estadoDeResultados(t: {
  ventasCentavos: number;
  ventasConCostoCentavos: number;
  costoConocidoCentavos: number;
  gastosPorCategoria: Partial<Record<CategoriaGasto, number>>;
}): Resultado {
  const margen = t.ventasConCostoCentavos - t.costoConocidoCentavos;
  const margenPorcentaje =
    t.ventasConCostoCentavos > 0 ? (margen / t.ventasConCostoCentavos) * 100 : null;

  const gastos: Renglon[] = CATEGORIAS_GASTO.filter(esGastoOperativo)
    .map((categoria) => {
      const monto = t.gastosPorCategoria[categoria] ?? 0;
      return {
        categoria,
        montoCentavos: monto,
        porcentaje: t.ventasCentavos > 0 ? (monto / t.ventasCentavos) * 100 : null,
        variable: GASTOS_VARIABLES.includes(categoria),
      };
    })
    .filter((r) => r.montoCentavos > 0)
    .sort((a, b) => b.montoCentavos - a.montoCentavos);

  const fijos = gastos.filter((g) => !g.variable).reduce((s, g) => s + g.montoCentavos, 0);
  const variables = gastos.filter((g) => g.variable).reduce((s, g) => s + g.montoCentavos, 0);

  const cobertura =
    t.ventasCentavos > 0
      ? Math.min(100, (t.ventasConCostoCentavos / t.ventasCentavos) * 100)
      : null;

  /*
   * Equilibrio: V tal que V × (margen% − variables%) = fijos. Los variables se
   * toman como proporción de las ventas de ESTE período: si en el mes la
   * comisión fue el 2% de lo vendido, se asume que sigue siéndolo.
   */
  let equilibrio: Resultado["equilibrioCentavos"] = null;
  if (margenPorcentaje != null && t.ventasCentavos > 0) {
    const contribucion = margenPorcentaje / 100 - variables / t.ventasCentavos;
    equilibrio =
      contribucion <= 0 ? "nunca" : Math.round(fijos / contribucion);
  }

  return {
    ventasCentavos: t.ventasCentavos,
    ventasConCostoCentavos: t.ventasConCostoCentavos,
    cobertura,
    costoMercaderiaCentavos: t.costoConocidoCentavos,
    margenBrutoCentavos: margen,
    margenBrutoPorcentaje: margenPorcentaje,
    gastos,
    gastosFijosCentavos: fijos,
    gastosVariablesCentavos: variables,
    resultadoCentavos: margen - fijos - variables,
    esPiso: cobertura != null && t.ventasConCostoCentavos < t.ventasCentavos,
    equilibrioCentavos: equilibrio,
  };
}
