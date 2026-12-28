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
  /** la marca, sólo para dibujar el nombre en capas; no se guarda con la venta */
  marca?: string | null;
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

/**
 * Un combo: productos DISTINTOS que juntos salen un precio (Fernet + Coca por
 * $30.000). Distinto de la promo por cantidad, que es de un mismo producto o
 * de gustos de una línea. Se arma solo en el carrito cuando están todas las
 * partes, y sólo en efectivo, igual que la promo.
 */
export type Combo = {
  id: string;
  nombre: string;
  precioCentavos: number;
  items: { productoId: string; cantidad: number }[];
};

/** Un pedazo del renglón: tantas unidades a tal precio cada una. */
type Tramo = { cantidad: number; precio: number };

type Desglose = {
  tramos: Tramo[];
  /** cómo se explica en pantalla, si algo del renglón entró en oferta */
  etiqueta: string | null;
  /** sólo la promo por cantidad (sin el nombre del combo) */
  etiquetaPromo: string | null;
  /** unidades del renglón que se cobran adentro de un combo */
  enCombo: number;
  /** lo que suman esas unidades (parte del precio del combo) */
  importeEnCombo: number;
};

function sumarTramo(tramos: Map<number, number>, precio: number, cantidad: number) {
  if (cantidad > 0) tramos.set(precio, (tramos.get(precio) ?? 0) + cantidad);
}

/**
 * Cómo se cobra cada renglón: primero los combos (el que más ahorra primero,
 * tantas veces como entre), y lo que queda suelto pasa por la promo por
 * cantidad. El precio del combo se reparte entre sus unidades en proporción a
 * su precio de lista, para que la venta guardada diga cuánto salió cada cosa
 * y la suma dé exacto lo cobrado.
 */
export function desglosarCarrito(
  renglones: RenglonCarrito[],
  combos: Combo[] = [],
): Desglose[] {
  return calcularDesglose(renglones, combos).desgloses;
}

function calcularDesglose(
  renglones: RenglonCarrito[],
  combos: Combo[],
): { desgloses: Desglose[]; veces: Map<string, number> } {
  const veces = new Map<string, number>();
  const libres = renglones.map((r) => (entraEnPrecioDeLista(r) && r.productoId ? r.cantidad : 0));
  const enCombo = renglones.map(() => new Map<number, number>());
  const nombresCombo = renglones.map(() => new Set<string>());

  const lista = (productoId: string) => {
    const i = renglones.findIndex((r) => r.productoId === productoId && entraEnPrecioDeLista(r));
    return i === -1 ? null : renglones[i].precioUnitarioCentavos;
  };

  const utiles = combos
    .filter((c) => c.items.length > 0 && c.precioCentavos > 0)
    .map((c) => {
      const precios = c.items.map((it) => lista(it.productoId));
      const deLista = precios.every((p) => p != null)
        ? c.items.reduce((t, it, k) => t + (precios[k] ?? 0) * it.cantidad, 0)
        : 0;
      return { c, deLista, ahorro: deLista - c.precioCentavos };
    })
    .filter((x) => x.ahorro > 0)
    .sort((x, y) => y.ahorro - x.ahorro);

  for (const { c, deLista } of utiles) {
    for (;;) {
      const disponible = (id: string) =>
        renglones.reduce((t, r, i) => t + (r.productoId === id ? libres[i] : 0), 0);
      if (!c.items.every((it) => disponible(it.productoId) >= it.cantidad)) break;
      veces.set(c.id, (veces.get(c.id) ?? 0) + 1);

      // Las unidades de esta vuelta del combo, cada una con su precio de lista.
      const unidades: { i: number; lista: number }[] = [];
      for (const it of c.items) {
        let faltan = it.cantidad;
        renglones.forEach((r, i) => {
          if (faltan === 0 || r.productoId !== it.productoId) return;
          const toma = Math.min(faltan, libres[i]);
          libres[i] -= toma;
          faltan -= toma;
          for (let k = 0; k < toma; k++) unidades.push({ i, lista: r.precioUnitarioCentavos });
        });
      }
      let repartido = 0;
      unidades.forEach((u, k) => {
        const precio =
          k === unidades.length - 1
            ? c.precioCentavos - repartido
            : Math.floor((c.precioCentavos * u.lista) / deLista);
        repartido += precio;
        sumarTramo(enCombo[u.i], precio, 1);
        nombresCombo[u.i].add(c.nombre);
      });
    }
  }

  // Lo que no entró en un combo, por la promo por cantidad.
  const resto = renglones.map((r, i) => ({
    ...r,
    cantidad: r.productoId && entraEnPrecioDeLista(r) ? libres[i] : r.cantidad,
  }));
  const reparto = repartirPromos(resto);

  const desgloses = renglones.map((r, i): Desglose => {
    const tramos = new Map(enCombo[i]);
    let enComboUnidades = 0;
    let importeEnCombo = 0;
    for (const [precio, cantidad] of enCombo[i]) {
      enComboUnidades += cantidad;
      importeEnCombo += precio * cantidad;
    }
    const { enPromo, cada, sobra } = reparto[i];
    if (enPromo) {
      if (sobra) {
        sumarTramo(tramos, cada, enPromo - 1);
        sumarTramo(tramos, cada + sobra, 1);
      } else {
        sumarTramo(tramos, cada, enPromo);
      }
    }
    sumarTramo(tramos, r.precioUnitarioCentavos, resto[i].cantidad - enPromo);
    const partes: string[] = [];
    if (nombresCombo[i].size) partes.push([...nombresCombo[i]].join(", "));
    let etiquetaPromo: string | null = null;
    if (enPromo) {
      const precio = ((r.promoPrecioCentavos ?? 0) / 100).toLocaleString("es-AR");
      etiquetaPromo = `promo ${r.promoCantidad} x $${precio}`;
      partes.push(etiquetaPromo);
    }
    return {
      tramos: [...tramos].map(([precio, cantidad]) => ({ precio, cantidad })),
      etiqueta: partes.length ? partes.join(" · ") : null,
      etiquetaPromo,
      enCombo: enComboUnidades,
      importeEnCombo,
    };
  });
  return { desgloses, veces };
}

/** Un combo armado en el carrito, visto como UNA unidad. */
export type ComboArmado = {
  combo: Combo;
  /** cuántos combos completos hay */
  veces: number;
  /** lo que suman: veces × el precio del combo */
  importeCentavos: number;
};

/** Lo que queda de un renglón una vez sacadas las unidades que están en combos. */
export type FilaSuelta = {
  /** índice del renglón en el carrito */
  indice: number;
  /** unidades que no están en ningún combo */
  cantidad: number;
  /** lo que cuestan esas unidades sueltas (con la promo por cantidad si entra) */
  importeCentavos: number;
  etiqueta: string | null;
};

/**
 * El carrito para DIBUJAR: los combos como una unidad cada uno y, aparte, lo
 * que quedó suelto de cada renglón. Se calcula siempre de los renglones, que
 * siguen siendo la verdad: lo que se guarda (`aItemsDeVenta`) no cambia.
 * Combos + sueltas suman exacto `totalDelCarrito`.
 */
export function agruparCarrito(
  renglones: RenglonCarrito[],
  combos: Combo[] = [],
): { combos: ComboArmado[]; sueltas: FilaSuelta[] } {
  const { desgloses, veces } = calcularDesglose(renglones, combos);
  const armados: ComboArmado[] = [];
  for (const c of combos) {
    const n = veces.get(c.id) ?? 0;
    if (n > 0) armados.push({ combo: c, veces: n, importeCentavos: n * c.precioCentavos });
  }
  const sueltas: FilaSuelta[] = [];
  renglones.forEach((r, i) => {
    const d = desgloses[i];
    const cantidad = r.cantidad - d.enCombo;
    if (cantidad <= 0) return;
    const total = d.tramos.reduce((t, x) => t + x.precio * x.cantidad, 0);
    sueltas.push({
      indice: i,
      cantidad,
      importeCentavos: total - d.importeEnCombo,
      etiqueta: d.etiquetaPromo,
    });
  });
  return { combos: armados, sueltas };
}

/**
 * Suma o resta combos enteros moviendo las cantidades de sus productos.
 * `delta` positivo agrega un combo más (de todas sus partes); negativo saca
 * uno. Un renglón que llega a cero se va. Si algún producto no está en el
 * carrito, lo agrega con `nuevoRenglon`.
 */
export function cambiarCombo(
  renglones: RenglonCarrito[],
  combo: Combo,
  delta: number,
  nuevoRenglon: (productoId: string) => RenglonCarrito | null,
): RenglonCarrito[] {
  let res = renglones;
  for (const it of combo.items) {
    const k = it.cantidad * delta;
    const i = res.findIndex((r) => r.productoId === it.productoId);
    if (i === -1) {
      const nuevo = k > 0 ? nuevoRenglon(it.productoId) : null;
      if (nuevo) res = [...res, { ...nuevo, cantidad: k }];
      continue;
    }
    res = cambiarCantidad(res, i, res[i].cantidad + k);
  }
  return res;
}

/**
 * Suma `n` unidades sueltas de un producto que ya está en el carrito (la parte
 * de un combo). Si completa otro combo, `agruparCarrito` lo arma solo: la regla
 * de siempre. Si el producto no está, no hace nada.
 */
export function sumarUnidad(
  renglones: RenglonCarrito[],
  productoId: string,
  n = 1,
): RenglonCarrito[] {
  const i = renglones.findIndex((r) => r.productoId === productoId);
  if (i === -1) return renglones;
  return cambiarCantidad(renglones, i, renglones[i].cantidad + n);
}

/** Si el renglón se está cobrando al precio de lista en efectivo. */
function entraEnPrecioDeLista(r: RenglonCarrito): boolean {
  return r.precioBaseCentavos != null && r.precioUnitarioCentavos === r.precioBaseCentavos;
}

/** Lo que se cobra por cada renglón, con combos y promos aplicados. */
export function importesDelCarrito(renglones: RenglonCarrito[], combos: Combo[] = []): number[] {
  return desglosarCarrito(renglones, combos).map((d) =>
    d.tramos.reduce((t, x) => t + x.precio * x.cantidad, 0),
  );
}

/** Lo que suma el carrito. */
export function totalDelCarrito(renglones: RenglonCarrito[], combos: Combo[] = []): number {
  return importesDelCarrito(renglones, combos).reduce((t, x) => t + x, 0);
}

/**
 * Los renglones como se GUARDAN: la venta guarda precio por unidad, así que
 * un renglón en combo o en promo se parte en tramos (cada uno a lo que salió
 * de verdad) y las sueltas (a lista). La suma de los ítems da exacto lo que
 * se cobró.
 */
export function aItemsDeVenta(renglones: RenglonCarrito[], combos: Combo[] = []): RenglonCarrito[] {
  const desglose = desglosarCarrito(renglones, combos);
  return renglones.flatMap((r, i) => {
    const base = { ...r, promoCantidad: null, promoPrecioCentavos: null, promoGrupo: null };
    const tramos = desglose[i].tramos;
    if (tramos.length === 0) return [r];
    return tramos.map((t) => ({ ...base, cantidad: t.cantidad, precioUnitarioCentavos: t.precio }));
  });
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
export function gananciaDelCarrito(renglones: RenglonCarrito[], combos: Combo[] = []): {
  centavos: number;
  completa: boolean;
} {
  let centavos = 0;
  let completa = true;
  const importes = importesDelCarrito(renglones, combos);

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

/**
 * Un descuento a toda la venta, puesto a mano en el mostrador («te lo dejo en
 * $10.000»). No toca ningún producto: se reparte entre los ítems en
 * proporción a lo que pesa cada uno, y cada renglón se parte si hace falta
 * para que la suma dé EXACTO lo que se cobró (la venta guarda precio por
 * unidad). Un descuento mayor o igual al total no se aplica.
 */
export function descontar(items: RenglonCarrito[], descuento: number): RenglonCarrito[] {
  const importes = items.map((r) => r.cantidad * r.precioUnitarioCentavos);
  const total = importes.reduce((t, x) => t + x, 0);
  if (!(descuento > 0) || descuento >= total) return items;

  let repartido = 0;
  const ultimo = importes.reduce((k, x, i) => (x > 0 ? i : k), -1);
  return items.flatMap((r, i) => {
    if (importes[i] <= 0) return [r];
    const corte = i === ultimo ? descuento - repartido : Math.floor((descuento * importes[i]) / total);
    repartido += corte;
    const neto = importes[i] - corte;
    const cada = Math.floor(neto / r.cantidad);
    const sobra = neto - cada * r.cantidad;
    if (!sobra) return [{ ...r, precioUnitarioCentavos: cada }];
    const partes = [{ ...r, cantidad: 1, precioUnitarioCentavos: cada + sobra }];
    if (r.cantidad > 1) partes.unshift({ ...r, cantidad: r.cantidad - 1, precioUnitarioCentavos: cada });
    return partes;
  });
}

/** Lo que se suma cobrando con el posnet, débito o crédito: 5% (Agus, 22/12). */
export const RECARGO_POSNET_MILESIMAS = 1050;

/** Cómo queda anotado en la venta. Es lo que después dice que se cobró con posnet. */
export const RECARGO_POSNET_TEXTO = "Recargo posnet";

/** ¿Este renglón es el recargo del posnet? (no es mercadería) */
export function esRecargoPosnet(item: { productoId: string | null; descripcion: string }): boolean {
  return item.productoId === null && item.descripcion.startsWith(RECARGO_POSNET_TEXTO);
}

/** El recargo del posnet sobre un total, redondeado a peso entero. */
export function recargoPosnet(totalCentavos: number): number {
  const extra = (totalCentavos * (RECARGO_POSNET_MILESIMAS - SIN_RECARGO)) / SIN_RECARGO;
  return Math.max(0, Math.round(extra / 100) * 100);
}

/**
 * El recargo va como un ítem aparte y no repartido entre los productos: la
 * venta dice por qué salió más y el precio de cada producto queda como es.
 * Cuesta 0 a propósito: es un recargo, no mercadería sin costo cargado.
 */
export function conRecargoPosnet(items: RenglonCarrito[], recargo: number): RenglonCarrito[] {
  if (recargo <= 0) return items;
  return [
    ...items,
    {
      productoId: null,
      descripcion: `${RECARGO_POSNET_TEXTO} 5%`,
      cantidad: 1,
      precioUnitarioCentavos: recargo,
      costoUnitarioCentavos: 0,
    },
  ];
}
