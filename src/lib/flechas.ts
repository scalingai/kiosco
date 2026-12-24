/**
 * A dónde lleva una flecha del teclado, mirando dónde está cada cosa en la
 * pantalla. Pura (rectángulos adentro, índice afuera) para poder probarla.
 *
 * Se decide por posición y no por orden de la lista porque los resultados se
 * dibujan distinto según lo buscado: una lista, columnas por formato o la
 * grilla de fotos. Con la posición anda igual en todas.
 */
export type Direccion = "arriba" | "abajo" | "izquierda" | "derecha";

export type Lugar = {
  izq: number;
  der: number;
  arr: number;
  aba: number;
  /** la columna de la pantalla: «buscar» o «cobro» */
  zona: string;
};

/** Cuánto se separan dos tramos; 0 si se pisan aunque sea un poco. */
function hueco(a1: number, a2: number, b1: number, b2: number): number {
  return Math.max(0, b1 - a2, a1 - b2);
}

/**
 * El índice del lugar siguiente, o -1 si para ese lado no hay nada.
 *
 * Arriba y abajo no salen de la zona: bajando por los productos nadie espera
 * terminar en Cobrar. Los costados sí cruzan, pero sólo cuando en la propia
 * zona ya no queda nada para ese lado.
 */
export function lugarSiguiente(lugares: Lugar[], desde: number, dir: Direccion): number {
  const a = lugares[desde];
  if (!a) return -1;
  const vertical = dir === "arriba" || dir === "abajo";

  function mejor(filtro: (l: Lugar) => boolean): number {
    let elegido = -1;
    let menor = Infinity;
    lugares.forEach((l, i) => {
      if (i === desde || !filtro(l)) return;
      // Medio píxel de margen: dos vecinos comparten el borde.
      const avance =
        dir === "abajo" ? l.arr - a.aba
        : dir === "arriba" ? a.arr - l.aba
        : dir === "derecha" ? l.izq - a.der
        : a.izq - l.der;
      if (avance < -1) return;
      const costado = vertical
        ? hueco(a.izq, a.der, l.izq, l.der)
        : hueco(a.arr, a.aba, l.arr, l.aba);
      const centro = vertical
        ? Math.abs((l.izq + l.der) / 2 - (a.izq + a.der) / 2)
        : Math.abs((l.arr + l.aba) / 2 - (a.arr + a.aba) / 2);
      // Primero lo que está enfrente; entre ésos, lo más cerca; y el centro
      // desempata.
      const puntaje = Math.max(0, avance) + costado * 4 + centro * 0.05;
      if (puntaje < menor) {
        menor = puntaje;
        elegido = i;
      }
    });
    return elegido;
  }

  const propio = mejor((l) =>
    l.zona === a.zona &&
    // De costado, sólo lo que está en la misma fila: si no, el último de una
    // fila corta saltaría a otra fila en vez de pasar al carrito.
    (vertical || hueco(a.arr, a.aba, l.arr, l.aba) === 0),
  );
  if (propio >= 0 || vertical) return propio;
  return mejor((l) => l.zona !== a.zona);
}
