/**
 * Cuánto rindió cada compra de un insumo. Función pura: le entran las compras
 * del insumo y las ventas de los productos que lo usan, y devuelve, para cada
 * compra, cuántas unidades se vendieron desde que entró hasta que entró la
 * siguiente.
 *
 * Sirve sobre todo para los insumos que NO se miden por unidad (el aderezo:
 * un pote de mayonesa no se descuenta pancho por pancho). Ahí lo que se sabe
 * es «esta compra duró hasta la próxima, y en el medio se vendieron N
 * panchos»: el costo por pancho es el costo de la compra ÷ N.
 *
 * La compra vigente (la última) todavía no terminó: va «en curso», sin costo
 * por unidad, porque dividir por lo que se vendió hasta hoy daría un número
 * que baja solo con cada venta. Lo que no se sabe va null, nunca cero.
 */

import { fechaArgentina } from "@/lib/existencias";

export type CompraDeInsumo = {
  compraId: string;
  /** fecha de la factura (AAAA-MM-DD) */
  fecha: string;
  creadoEn: Date;
  unidades: number;
  /** neto de descuentos y con IVA si va; null si algún renglón no tiene importe */
  costoCentavos: number | null;
};

export type VentaDeUsuario = {
  productoId: string;
  cantidad: number;
  en: Date;
};

export type TramoDeRinde = {
  compraId: string;
  fecha: string;
  unidades: number;
  costoCentavos: number | null;
  /** la compra vigente: todavía no la reemplazó otra */
  enCurso: boolean;
  /** unidades vendidas de los productos que usan el insumo, en el tramo */
  vendidos: number;
  /** lo que se descontó del insumo en el tramo; null si no se mide por unidad */
  descontadas: number | null;
  /** costo de la compra ÷ vendidos, a centavos enteros; null si no se sabe o está en curso */
  costoPorVendidoCentavos: number | null;
};

/**
 * @param usuarios producto vendido → cantidad que gasta del insumo (null = no se mide)
 */
export function calcularRinde(
  compras: CompraDeInsumo[],
  ventas: VentaDeUsuario[],
  usuarios: Map<string, number | null>,
): TramoDeRinde[] {
  const ordenadas = [...compras].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) || a.creadoEn.getTime() - b.creadoEn.getTime(),
  );

  const tramos: TramoDeRinde[] = ordenadas.map((c, i) => ({
    compraId: c.compraId,
    fecha: c.fecha,
    unidades: c.unidades,
    costoCentavos: c.costoCentavos,
    enCurso: i === ordenadas.length - 1,
    vendidos: 0,
    descontadas: null,
    costoPorVendidoCentavos: null,
  }));

  for (const v of ventas) {
    if (!usuarios.has(v.productoId)) continue;
    // La venta cae en la ÚLTIMA compra que ya había entrado (misma regla que
    // el stock: fecha de factura, y si es el mismo día, la hora de carga).
    let destino = -1;
    const dia = fechaArgentina(v.en);
    for (let i = 0; i < ordenadas.length; i++) {
      const c = ordenadas[i];
      const despues =
        dia !== c.fecha ? dia > c.fecha : v.en.getTime() > c.creadoEn.getTime();
      if (!despues) break;
      destino = i;
    }
    if (destino < 0) continue;
    const t = tramos[destino];
    t.vendidos += v.cantidad;
    const gasta = usuarios.get(v.productoId);
    if (gasta != null) t.descontadas = (t.descontadas ?? 0) + v.cantidad * gasta;
  }

  for (const t of tramos) {
    if (!t.enCurso && t.costoCentavos != null && t.vendidos > 0) {
      t.costoPorVendidoCentavos = Math.round(t.costoCentavos / t.vendidos);
    }
  }
  return tramos;
}
