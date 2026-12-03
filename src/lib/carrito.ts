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
  cantidad: number;
  precioUnitarioCentavos: number;
  /** lo que costaba esa unidad; null si el producto nunca se compró por la app */
  costoUnitarioCentavos: number | null;
};

/**
 * Cuántas tandas de promo entran en el renglón. Cero si no tiene promo, si no
 * llega a la cantidad o si se está cobrando a otro precio que el de lista en
 * efectivo (la promo es de ese precio, no del de transferencia).
 */
export function tandasDePromo(r: RenglonCarrito): number {
  const n = r.promoCantidad ?? 0;
  const x = r.promoPrecioCentavos ?? 0;
  if (n < 2 || x <= 0) return 0;
  if (r.precioBaseCentavos == null || r.precioUnitarioCentavos !== r.precioBaseCentavos) {
    return 0;
  }
  return Math.floor(r.cantidad / n);
}

/** Lo que se cobra por el renglón, con la promo aplicada si corresponde. */
export function importeDelRenglon(r: RenglonCarrito): number {
  const tandas = tandasDePromo(r);
  if (!tandas) return r.precioUnitarioCentavos * r.cantidad;
  const sueltas = r.cantidad - tandas * (r.promoCantidad ?? 0);
  return tandas * (r.promoPrecioCentavos ?? 0) + sueltas * r.precioUnitarioCentavos;
}

/** Lo que suma el carrito. */
export function totalDelCarrito(renglones: RenglonCarrito[]): number {
  return renglones.reduce((total, r) => total + importeDelRenglon(r), 0);
}

/**
 * Los renglones como se GUARDAN: la venta guarda precio por unidad, así que
 * un renglón con promo se parte en las unidades de la promo (a lo que salió
 * cada una) y las sueltas (a lista). Si la promo no se divide justo —3 por
 * $1.000— los centavos que sobran van a una unidad, para que la suma dé
 * exacto lo que se cobró.
 */
export function aItemsDeVenta(renglones: RenglonCarrito[]): RenglonCarrito[] {
  const salida: RenglonCarrito[] = [];
  for (const r of renglones) {
    const tandas = tandasDePromo(r);
    if (!tandas) {
      salida.push(r);
      continue;
    }
    const n = r.promoCantidad ?? 0;
    const x = r.promoPrecioCentavos ?? 0;
    const enPromo = tandas * n;
    const cada = Math.floor(x / n);
    const sobra = tandas * x - cada * enPromo;
    const base = { ...r, promoCantidad: null, promoPrecioCentavos: null };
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
  }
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

  for (const renglon of renglones) {
    if (renglon.costoUnitarioCentavos == null) {
      completa = false;
      continue;
    }
    centavos +=
      importeDelRenglon(renglon) -
      renglon.costoUnitarioCentavos * renglon.cantidad;
  }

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
