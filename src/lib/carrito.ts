/**
 * El carrito del mostrador: qué se está llevando el cliente que está adelante.
 *
 * Vive sólo en la pantalla hasta que se cobra. Nada de acá toca la base, así
 * que lo puede importar un componente de cliente — misma regla que
 * `movimiento.ts` y `negocio.ts`.
 *
 * El precio y el costo se COPIAN al renglón cuando el producto entra al
 * carrito, no se leen después. Una venta de marzo tiene que seguir diciendo lo
 * que se cobró en marzo: si la pantalla leyera el precio actual del catálogo,
 * actualizar una lista de precios reescribiría la historia.
 */

/** El recargo neutro: 1000 milésimas es "por uno", o sea sin recargo. */
export const SIN_RECARGO = 1000;

/**
 * El precio con el recargo de no-efectivo aplicado, redondeado a peso entero.
 *
 * Se redondea porque un recargo del 10% sobre $4.350 da $4.785, y nadie cobra
 * centavos: dejarlo sin redondear mete fracciones en el vuelto de una venta de
 * mostrador.
 */
export function conRecargo(
  precioCentavos: number,
  recargoMilesimas: number | null | undefined,
  /** el precio fijo para transferencia/MP, si el producto lo tiene: gana */
  precioOtroMedioCentavos?: number | null,
): number {
  if (precioOtroMedioCentavos != null && precioOtroMedioCentavos > 0) {
    return precioOtroMedioCentavos;
  }
  if (!recargoMilesimas || recargoMilesimas <= SIN_RECARGO) {
    return precioCentavos;
  }
  const conRecargoExacto = (precioCentavos * recargoMilesimas) / SIN_RECARGO;
  return Math.round(conRecargoExacto / 100) * 100;
}

export type RenglonCarrito = {
  /** null cuando se vendió algo que no está en el catálogo */
  productoId: string | null;
  descripcion: string;
  /**
   * La foto, sólo para dibujar. NO se guarda con la venta: es del producto y
   * ya vive en su ficha, así que copiarla acá sería tener la misma URL en dos
   * lugares para que el día que cambie queden distintas.
   */
  imagenUrl?: string | null;
  /**
   * El precio de lista en efectivo, y cuánto más sale con tarjeta. Los dos son
   * sólo para la pantalla: lo que se guarda es `precioUnitarioCentavos`, que
   * ya tiene el recargo adentro si correspondía.
   *
   * El base se conserva para poder volver atrás exacto al cambiar de forma de
   * pago: recalcularlo dividiendo el precio con recargo perdería los pesos que
   * se redondearon al aplicarlo.
   */
  precioBaseCentavos?: number;
  recargoMilesimas?: number | null;
  /** el precio fijo para transferencia/MP; le gana al recargo */
  precioOtroMedioCentavos?: number | null;
  /** «2 por $1.500»: se aplica sola al juntar la cantidad, en efectivo */
  promoCantidad?: number | null;
  promoPrecioCentavos?: number | null;
  /**
   * Con qué otros renglones se junta para llegar a la promo. Los gustos de una
   * misma línea se mezclan —«5 Tang por $2.500», de los sabores que quieran—:
   * si cada renglón tuviera que llegar solo a la cantidad, dos de naranja y
   * tres de manzana se cobrarían sueltos. Lo arma `grupoDePromo()`; null =
   * la promo es sólo de este producto.
   */
  promoGrupo?: string | null;
  cantidad: number;
  precioUnitarioCentavos: number;
  /** lo que costaba esa unidad; null si el producto nunca se compró por la app */
  costoUnitarioCentavos: number | null;
};

/**
 * La clave con la que se mezclan gustos en una promo: misma marca, mismo precio
 * suelto y la misma promo. Es lo que comparten los sabores de una línea (los
 * Tang, los Mentho-Plus) y lo que NO comparten dos productos de la marca que
 * se venden distinto. Sin marca no se mezcla con nada: no hay cómo saber que
 * dos productos sueltos son «la misma cosa en otro gusto».
 */
export function grupoDePromo(p: {
  marca: string | null;
  precioVentaCentavos: number | null;
  promoCantidad: number | null;
  promoPrecioCentavos: number | null;
}): string | null {
  const n = p.promoCantidad ?? 0;
  const x = p.promoPrecioCentavos ?? 0;
  if (!p.marca || n < 2 || x <= 0 || p.precioVentaCentavos == null) return null;
  return [p.marca.trim().toLowerCase(), p.precioVentaCentavos, n, x].join("|");
}

/**
 * Si el renglón puede entrar en una promo: tiene una, y se está cobrando al
 * precio de lista en efectivo (la promo es de ese precio, no del de
 * transferencia).
 */
function entraEnPromo(r: RenglonCarrito): boolean {
  const n = r.promoCantidad ?? 0;
  const x = r.promoPrecioCentavos ?? 0;
  if (n < 2 || x <= 0) return false;
  return r.precioBaseCentavos != null && r.precioUnitarioCentavos === r.precioBaseCentavos;
}

/** Cuánto de cada renglón va en promo y a cuánto sale cada una de esas unidades. */
type Reparto = {
  /** unidades del renglón que van a precio de promo */
  enPromo: number;
  /** lo que sale cada unidad en promo (la promo dividida, para abajo) */
  cada: number;
  /** los centavos que no se dividen justo; van a UNA unidad de este renglón */
  sobra: number;
};

/**
 * Reparte las promos del carrito. Los renglones del mismo grupo se suman para
 * ver cuántas tandas se completan, y las unidades en promo se asignan en el
 * orden del carrito. Si la promo no se divide justo —3 por $1.000— los
 * centavos que sobran van a la última unidad en promo del grupo, para que la
 * suma dé exacto lo que se cobró.
 */
export function repartirPromos(renglones: RenglonCarrito[]): Reparto[] {
  const reparto: Reparto[] = renglones.map(() => ({ enPromo: 0, cada: 0, sobra: 0 }));
  const grupos = new Map<string, number[]>();
  renglones.forEach((r, i) => {
    if (!entraEnPromo(r)) return;
    const clave = r.promoGrupo ?? `solo:${i}`;
    const lista = grupos.get(clave) ?? [];
    lista.push(i);
    grupos.set(clave, lista);
  });

  for (const indices of grupos.values()) {
    const primero = renglones[indices[0]];
    const n = primero.promoCantidad ?? 0;
    const x = primero.promoPrecioCentavos ?? 0;
    const unidades = indices.reduce((t, i) => t + renglones[i].cantidad, 0);
    const tandas = Math.floor(unidades / n);
    if (!tandas) continue;
    const cada = Math.floor(x / n);
    let quedan = tandas * n;
    let ultimo = -1;
    for (const i of indices) {
      if (quedan === 0) break;
      const toma = Math.min(quedan, renglones[i].cantidad);
      reparto[i] = { enPromo: toma, cada, sobra: 0 };
      quedan -= toma;
      ultimo = i;
    }
    const sobra = tandas * x - cada * tandas * n;
    if (ultimo >= 0) reparto[ultimo].sobra = sobra;
  }
  return reparto;
}

/** Lo que se cobra por cada renglón, con las promos aplicadas. */
export function importesDelCarrito(renglones: RenglonCarrito[]): number[] {
  const reparto = repartirPromos(renglones);
  return renglones.map((r, i) => {
    const { enPromo, cada, sobra } = reparto[i];
    return enPromo * cada + sobra + (r.cantidad - enPromo) * r.precioUnitarioCentavos;
  });
}

/** Cuántas unidades del renglón van a precio de promo (0 si ninguna). */
export function unidadesEnPromo(renglones: RenglonCarrito[]): number[] {
  return repartirPromos(renglones).map((p) => p.enPromo);
}

/** Lo que suma el carrito. */
export function totalDelCarrito(renglones: RenglonCarrito[]): number {
  return importesDelCarrito(renglones).reduce((t, x) => t + x, 0);
}

/**
 * Los renglones como se GUARDAN: la venta guarda precio por unidad, así que
 * un renglón con promo se parte en las unidades de la promo (a lo que salió
 * cada una) y las sueltas (a lista). La suma de los ítems da exacto lo que
 * se cobró.
 */
export function aItemsDeVenta(renglones: RenglonCarrito[]): RenglonCarrito[] {
  const reparto = repartirPromos(renglones);
  const salida: RenglonCarrito[] = [];
  renglones.forEach((r, i) => {
    const { enPromo, cada, sobra } = reparto[i];
    if (!enPromo) {
      salida.push(r);
      return;
    }
    const base = { ...r, promoCantidad: null, promoPrecioCentavos: null, promoGrupo: null };
    if (sobra === 0) {
      salida.push({ ...base, cantidad: enPromo, precioUnitarioCentavos: cada });
    } else {
      if (enPromo > 1) {
        salida.push({ ...base, cantidad: enPromo - 1, precioUnitarioCentavos: cada });
      }
      salida.push({ ...base, cantidad: 1, precioUnitarioCentavos: cada + sobra });
    }
    const sueltas = r.cantidad - enPromo;
    if (sueltas > 0) salida.push({ ...base, cantidad: sueltas });
  });
  return salida;
}

/** Cuántas unidades hay adentro, para poder decir "4 productos". */
export function unidadesDelCarrito(renglones: RenglonCarrito[]): number {
  return renglones.reduce((total, r) => total + r.cantidad, 0);
}

/**
 * Lo que deja el carrito, si se sabe.
 *
 * `completa` dice si TODOS los renglones tenían costo. Con uno solo sin costo
 * la ganancia que se puede calcular es menor que la real, y mostrarla como si
 * fuera el número final haría tomar decisiones con plata que no está contada.
 */
export function gananciaDelCarrito(renglones: RenglonCarrito[]): {
  centavos: number;
  completa: boolean;
} {
  let centavos = 0;
  let completa = true;
  const importes = importesDelCarrito(renglones);

  renglones.forEach((renglon, i) => {
    if (renglon.costoUnitarioCentavos == null) {
      completa = false;
      return;
    }
    centavos += importes[i] - renglon.costoUnitarioCentavos * renglon.cantidad;
  });

  return { centavos, completa };
}

/**
 * Mete un producto al carrito. Si ya estaba, le suma uno a la cantidad en vez
 * de agregar otro renglón.
 *
 * Eso es lo que hace que escanear tres veces la misma gaseosa dé "3 Coca" y no
 * tres líneas de Coca: con el lector en la mano se pasa el producto una vez por
 * unidad, y una lista de veinte líneas repetidas no se puede revisar antes de
 * cobrar.
 *
 * Lo que identifica al renglón es el producto del catálogo; los sueltos se
 * comparan por el texto, que es lo único que tienen.
 */
export function agregar(
  renglones: RenglonCarrito[],
  nuevo: RenglonCarrito,
): RenglonCarrito[] {
  const posicion = renglones.findIndex((r) =>
    nuevo.productoId
      ? r.productoId === nuevo.productoId
      : r.productoId === null && r.descripcion === nuevo.descripcion,
  );

  if (posicion === -1) return [...renglones, nuevo];

  return renglones.map((r, i) =>
    i === posicion ? { ...r, cantidad: r.cantidad + nuevo.cantidad } : r,
  );
}

/**
 * Cambia la cantidad de un renglón. En cero lo saca: bajar hasta cero es cómo
 * se borra algo cuando se está apurado, y dejar un renglón en cero sumando nada
 * es una línea que confunde al revisar.
 */
export function cambiarCantidad(
  renglones: RenglonCarrito[],
  indice: number,
  cantidad: number,
): RenglonCarrito[] {
  if (cantidad <= 0) return renglones.filter((_, i) => i !== indice);
  return renglones.map((r, i) => (i === indice ? { ...r, cantidad } : r));
}

export function sacar(
  renglones: RenglonCarrito[],
  indice: number,
): RenglonCarrito[] {
  return renglones.filter((_, i) => i !== indice);
}
