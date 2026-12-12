/**
 * Cuánto hay de cada producto. Función pura: le entran los hechos (conteos,
 * compras, ventas, ajustes) y sale la cuenta. No importa nada del servidor, así
 * que se puede probar sola y usar desde cualquier lado.
 *
 * La regla, por producto:
 *
 *   punto de partida = el último conteo (o cero, si nunca se contó pero se compró)
 *   + unidades compradas DESPUÉS de ese conteo
 *   − unidades vendidas DESPUÉS
 *   ± ajustes DESPUÉS (rotura, vencido, consumo…)
 *
 * Lo que no se sabe se dice: un producto que nunca se contó NI se compró da
 * `null` («—» en pantalla), no cero. Vender algo que no se sabe si había no
 * dice cuánto queda.
 *
 * **Fraccionados.** La bolsita de gomitas no tiene stock propio: se arma de la
 * bolsa de 1 kg. Vender una bolsita descuenta 1/rinde de la bolsa (de la RAÍZ,
 * si es una cadena: caja → bolsón → bolsita). Lo que se muestra en la bolsita
 * es cuántas se podrían armar con lo que queda del origen. Por eso las
 * existencias pueden tener decimales: «quedan 2,4 bolsas».
 *
 * **Recetas.** El pancho no tiene stock propio, pero cada pancho vendido gasta
 * un pan y una salchicha: una venta de un producto con receta genera además una
 * salida de cada insumo (cantidad vendida × cantidad de la receta). Un insumo
 * con cantidad null (el aderezo) no descuenta nada. Anular la venta lo devuelve
 * solo, porque la salida deja de existir.
 */

export type TipoAjuste = "rotura" | "vencido" | "consumo" | "robo" | "otro";

/** Lo que se fue sin pasar por la caja, dicho como se dice en el mostrador. */
export const MOTIVOS_AJUSTE: Record<TipoAjuste, string> = {
  rotura: "Se rompió",
  vencido: "Se venció",
  consumo: "Consumo propio",
  robo: "Faltante",
  otro: "Otro",
};

export type Conteo = { productoId: string; cantidad: number; en: Date };
export type Entrada = {
  productoId: string;
  /** cantidad × unidades por bulto */
  unidades: number;
  /** la fecha de la factura (AAAA-MM-DD) */
  fecha: string;
  /** cuándo se cargó: desempata contra un conteo del mismo día */
  creadoEn: Date;
};
export type Salida = { productoId: string; cantidad: number; en: Date };
export type Ajuste = { productoId: string; cantidad: number; en: Date };
export type Vinculo = { origen: string; rinde: number | null };
/** Lo que gasta una unidad vendida: `cantidad` null = se usa pero no se mide. */
export type RecetaItem = { insumoId: string; cantidad: number | null };

export type Existencia = {
  /** unidades (puede tener decimales si se vendieron fracciones); null = no se sabe */
  hay: number | null;
  /** de dónde sale el número: de un conteo, o sólo de compras y ventas */
  base: "conteo" | "compras" | null;
  /** cuándo se contó por última vez */
  contadoEn: Date | null;
};

/** La fecha (AAAA-MM-DD) de un momento, en hora de Buenos Aires. */
export function fechaArgentina(momento: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(momento);
}

/**
 * ¿Esta compra entró DESPUÉS del conteo?
 *
 * La compra tiene fecha de factura, no hora: la de un día anterior ya estaba
 * en la góndola cuando se contó, la de un día posterior no. Si es del mismo
 * día, decide cuándo se cargó: lo normal es contar a la mañana y cargar la
 * factura cuando llega el camión.
 */
export function entroDespues(
  entrada: Pick<Entrada, "fecha" | "creadoEn">,
  conteo: Pick<Conteo, "en">,
): boolean {
  const dia = fechaArgentina(conteo.en);
  if (entrada.fecha !== dia) return entrada.fecha > dia;
  return entrada.creadoEn.getTime() > conteo.en.getTime();
}

/**
 * De un fraccionado hasta lo que se compra de verdad, multiplicando lo que
 * rinde cada paso. Un ciclo o un rinde inválido corta en null: mejor «no se
 * sabe» que un número que no es.
 */
export function raizDe(
  id: string,
  vinculos: Map<string, Vinculo>,
): { id: string; divisor: number } | null {
  let actual = id;
  let divisor = 1;
  const vistos = new Set<string>();
  for (let paso = 0; paso < 10; paso++) {
    const vinculo = vinculos.get(actual);
    if (!vinculo) return { id: actual, divisor };
    if (!vinculo.rinde || vinculo.rinde < 1 || vistos.has(actual)) return null;
    vistos.add(actual);
    divisor *= vinculo.rinde;
    actual = vinculo.origen;
  }
  return null;
}

/**
 * Las existencias de todos los productos que se compran (las raíces). Para un
 * fraccionado, usar `existenciaDe`.
 */
export function calcularExistencias(hechos: {
  conteos: Conteo[];
  entradas: Entrada[];
  salidas: Salida[];
  ajustes: Ajuste[];
  vinculos: Map<string, Vinculo>;
  /** producto vendido → insumos que gasta (sin receta, no va) */
  recetas?: Map<string, RecetaItem[]>;
}): Map<string, Existencia> {
  // El último conteo de cada uno
  const ultimo = new Map<string, Conteo>();
  for (const c of hechos.conteos) {
    const previo = ultimo.get(c.productoId);
    if (!previo || c.en.getTime() > previo.en.getTime()) ultimo.set(c.productoId, c);
  }

  const cuenta = new Map<string, { hay: number; base: "conteo" | "compras" }>();
  for (const [id, c] of ultimo) cuenta.set(id, { hay: c.cantidad, base: "conteo" });

  const despues = (id: string, en: Date) => {
    const c = ultimo.get(id);
    return !c || en.getTime() > c.en.getTime();
  };

  for (const e of hechos.entradas) {
    const c = ultimo.get(e.productoId);
    if (c && !entroDespues(e, c)) continue;
    const actual = cuenta.get(e.productoId) ?? { hay: 0, base: "compras" as const };
    actual.hay += e.unidades;
    cuenta.set(e.productoId, actual);
  }

  // Las ventas descuentan de la raíz: una bolsita es 1/rinde de la bolsa.
  // Y las ventas de un producto con receta también gastan sus insumos.
  const salidas: Salida[] = [...hechos.salidas];
  if (hechos.recetas?.size) {
    for (const s of hechos.salidas) {
      for (const item of hechos.recetas.get(s.productoId) ?? []) {
        if (item.cantidad == null) continue;
        salidas.push({
          productoId: item.insumoId,
          cantidad: s.cantidad * item.cantidad,
          en: s.en,
        });
      }
    }
  }

  for (const s of salidas) {
    const raiz = raizDe(s.productoId, hechos.vinculos);
    if (!raiz) continue;
    if (!despues(raiz.id, s.en)) continue;
    const actual = cuenta.get(raiz.id);
    // Sin conteo ni compra no hay de dónde restar: sigue siendo «no se sabe».
    if (!actual) continue;
    actual.hay -= s.cantidad / raiz.divisor;
  }

  for (const a of hechos.ajustes) {
    if (!despues(a.productoId, a.en)) continue;
    const actual = cuenta.get(a.productoId);
    if (!actual) continue;
    actual.hay += a.cantidad;
  }

  const salida = new Map<string, Existencia>();
  for (const [id, c] of cuenta) {
    salida.set(id, {
      // Las fracciones se redondean a milésimas: 0,1 + 0,2 no da 0,3.
      hay: Math.round(c.hay * 1000) / 1000,
      base: c.base,
      contadoEn: ultimo.get(id)?.en ?? null,
    });
  }
  return salida;
}

/**
 * La existencia de UN producto, fraccionado o no. La de un fraccionado es
 * cuántos se pueden armar con lo que queda de la raíz (para abajo: media
 * bolsita no se vende).
 */
export function existenciaDe(
  id: string,
  existencias: Map<string, Existencia>,
  vinculos: Map<string, Vinculo>,
): Existencia & { deOrigen: boolean } {
  const raiz = raizDe(id, vinculos);
  if (!raiz) return { hay: null, base: null, contadoEn: null, deOrigen: false };
  const e = existencias.get(raiz.id);
  if (!e || e.hay == null) {
    return { hay: null, base: null, contadoEn: null, deOrigen: raiz.divisor > 1 };
  }
  if (raiz.divisor === 1) return { ...e, deOrigen: false };
  return {
    ...e,
    hay: Math.max(0, Math.floor(e.hay * raiz.divisor + 1e-9)),
    deOrigen: true,
  };
}

/** «2», «2,5», «−1»: como se lee en la góndola. */
export function formatearExistencia(hay: number): string {
  const redondo = Math.round(hay * 10) / 10;
  return redondo.toLocaleString("es-AR", { maximumFractionDigits: 1 });
}
