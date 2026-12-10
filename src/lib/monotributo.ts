/**
 * El tope del monotributo, como cuenta pura (sin base): le entra lo facturado
 * y sale cuánto falta para el tope de la categoría.
 *
 * Los topes los fija ARCA y se actualizan cada seis meses (agosto y febrero).
 * Están acá escritos a mano, con la fecha desde la que valen: cuando cambien,
 * se agrega la escala nueva, no se pisa la vieja.
 *
 * Fuente: escalas vigentes desde el 01/08/2026 (publicadas por ARCA; tomadas
 * de Infobae / Blog del Contador, 2026-07). Confirmar en arca.gob.ar si algo
 * no cierra.
 */

export type Escala = {
  /** desde cuándo vale (AAAA-MM-DD) */
  desde: string;
  /** tope de ingresos brutos anuales por categoría, en centavos */
  topes: Record<string, number>;
};

export const ESCALAS: Escala[] = [
  {
    desde: "2026-08-01",
    topes: {
      C: 2_467_049_431,
    },
  },
];

/** La categoría de la CUIT que factura (P, venta de cosas muebles, inicio 01/11/2026). */
export const CATEGORIA = "C";
export const INICIO_ACTIVIDAD = "2026-11-01";

export function escalaVigente(dia: string): Escala | null {
  const vigentes = ESCALAS.filter((e) => e.desde <= dia).sort((a, b) => b.desde.localeCompare(a.desde));
  return vigentes[0] ?? null;
}

function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`);
  const b = Date.parse(`${hasta}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000) + 1;
}

export type EstadoTope = {
  categoria: string;
  topeAnualCentavos: number | null;
  escalaDesde: string | null;
  /** lo facturado en los últimos 12 meses (o desde el inicio, si es menos) */
  facturado12MesesCentavos: number;
  /** días que cubre ese período */
  diasDeActividad: number;
  /**
   * Lo facturado llevado a un año: promedio por día × 365. Es lo que mira ARCA
   * al recategorizar cuando todavía no hay un año entero de actividad.
   */
  anualizadoCentavos: number;
  /** anualizado / tope, en milésimas (800 = 80%) */
  usoMilesimas: number | null;
  aviso: "bien" | "cerca" | "pasado" | "sin_tope";
};

/**
 * Cuánto del tope se usa. `facturadoUltimoAno` es lo facturado entre
 * max(inicio, hoy − 365 días) y hoy.
 */
export function estadoDelTope(facturadoUltimoAno: number, hoy: string, inicio = INICIO_ACTIVIDAD, categoria = CATEGORIA): EstadoTope {
  const escala = escalaVigente(hoy);
  const tope = escala?.topes[categoria] ?? null;
  const dias = Math.max(1, Math.min(365, diasEntre(inicio, hoy)));
  const anualizado = Math.round((facturadoUltimoAno / dias) * 365);
  const uso = tope ? Math.round((anualizado / tope) * 1000) : null;
  return {
    categoria,
    topeAnualCentavos: tope,
    escalaDesde: escala?.desde ?? null,
    facturado12MesesCentavos: facturadoUltimoAno,
    diasDeActividad: dias,
    anualizadoCentavos: anualizado,
    usoMilesimas: uso,
    aviso: uso === null ? "sin_tope" : uso >= 1000 ? "pasado" : uso >= 800 ? "cerca" : "bien",
  };
}
