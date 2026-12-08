import "server-only";

import type { AvisoAMandar } from "@/lib/avisos";

/**
 * Los avisos del vigía (cobros y ventas) también se ven ADENTRO de la app en la
 * compu (Agus, 08/12): en el celular llega el push, pero en la computadora no
 * aparecía nada. La pantalla los pide cada unos segundos a `/api/avisos`.
 *
 * Viven en memoria y no en una tabla, por lo mismo que el vigía: no son un dato
 * del negocio, son un cartelito que dura unos segundos. Si el servidor se
 * reinicia se pierden los de ese momento y nada más.
 */
export type AvisoEnPantalla = AvisoAMandar & { id: number; en: string };

const MAXIMO = 50;

type Registro = { ultimo: number; avisos: AvisoEnPantalla[] };

function registro(): Registro {
  const g = globalThis as unknown as { __avisosEnPantalla?: Registro };
  g.__avisosEnPantalla ??= { ultimo: 0, avisos: [] };
  return g.__avisosEnPantalla;
}

export function anotarEnPantalla(aviso: AvisoAMandar): void {
  const r = registro();
  r.ultimo += 1;
  r.avisos.push({ ...aviso, id: r.ultimo, en: new Date().toISOString() });
  if (r.avisos.length > MAXIMO) r.avisos.splice(0, r.avisos.length - MAXIMO);
}

/** Los avisos posteriores a `desde`. Con `desde` < 0, sólo el último id: la
 * pantalla que recién abre no muestra lo viejo. */
export function avisosDesde(desde: number): { ultimo: number; avisos: AvisoEnPantalla[] } {
  const r = registro();
  if (desde < 0 || desde > r.ultimo) return { ultimo: r.ultimo, avisos: [] };
  return { ultimo: r.ultimo, avisos: r.avisos.filter((a) => a.id > desde) };
}
