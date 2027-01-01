/**
 * Lo que hay que pagar sí o sí (01/01, pedido de Agus: «el alquiler que lo pagamos
 * el 5, el contador, sueldos»). La lista vive acá: montos y días los dicta Agus.
 * Si uno ya se pagó lo dicen los GASTOS cargados, no una marca aparte.
 * Funciones puras, con test.
 */

import { diaDeSemana, sumarDias } from "./tablero-cuentas.ts";

export type GastoCargado = { fecha: string; categoria: string; descripcion: string | null; montoCentavos: number };

export type Compromiso = {
  id: string;
  nombre: string;
  montoCentavos: number;
  /** día del mes (31 = el último), o de la semana (0 = lunes) */
  cada: { mes: number } | { semana: number };
  /** el primer vencimiento que se sigue: lo de antes no se reclama */
  desde: string;
  /** `retiro` es plata para los socios: se paga, pero no es un costo del kiosco */
  tipo: "costo" | "retiro";
  /** cuántos días antes vale un pago; sin esto, media ventana */
  antes?: number;
  esEl: (g: GastoCargado) => boolean;
};

export const COMPROMISOS: Compromiso[] = [
  { id: "alquiler", nombre: "Alquiler", montoCentavos: 700_000_00, cada: { mes: 5 }, desde: "2027-01-05", tipo: "costo", esEl: (g) => g.categoria === "alquiler" },
  { id: "contador", nombre: "Contador", montoCentavos: 60_000_00, cada: { mes: 31 }, desde: "2026-12-31", tipo: "costo", esEl: (g) => /contador/i.test(g.descripcion ?? "") },
  { id: "santi", nombre: "Santi", montoCentavos: 35_000_00, cada: { semana: 6 }, desde: "2027-01-03", tipo: "costo", antes: 0, esEl: (g) => g.categoria === "sueldos" && /santi/i.test(g.descripcion ?? "") },
  { id: "socios", nombre: "Sueldo de los dos", montoCentavos: 200_000_00, cada: { semana: 0 }, desde: "2026-12-21", tipo: "retiro", esEl: (g) => g.categoria === "retiro" },
];

/** El vencimiento de ese mes; 31 en febrero es el 28. */
function enElMes(anio: number, mes: number, dia: number): string {
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(dia, ultimo), 12)).toISOString().slice(0, 10);
}

function* vencimientos(c: Compromiso): Generator<string> {
  if ("semana" in c.cada) {
    let f = c.desde;
    while (diaDeSemana(f) !== c.cada.semana) f = sumarDias(f, 1);
    for (; ; f = sumarDias(f, 7)) yield f;
  }
  const [a, m] = c.desde.split("-").map(Number);
  for (let i = 0; ; i++) {
    const f = enElMes(a, m - 1 + i, (c.cada as { mes: number }).mes);
    if (f >= c.desde) yield f;
  }
}

export type PorPagar = { id: string; nombre: string; tipo: Compromiso["tipo"]; montoCentavos: number; faltaCentavos: number; vence: string; diasHasta: number };

const entre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * El próximo vencimiento sin pagar de cada compromiso. Un pago vale para el
 * vencimiento que tiene más cerca: media ventana para cada lado (3 días si es
 * semanal, 14 si es mensual). A Santi se le paga el día que viene: lo de antes es de otro día. Lo pagado a medias deja el resto.
 */
export function loQueViene(gastos: GastoCargado[], hoy: string, compromisos = COMPROMISOS): PorPagar[] {
  return compromisos
    .map((c) => {
      const margen = "semana" in c.cada ? 3 : 14;
      for (const vence of vencimientos(c)) {
        const pagado = gastos
          .filter((g) => c.esEl(g) && g.fecha >= sumarDias(vence, -(c.antes ?? margen)) && g.fecha <= sumarDias(vence, margen))
          .reduce((t, g) => t + g.montoCentavos, 0);
        const falta = c.montoCentavos - pagado;
        // Un semanal que se pasó de largo no se arrastra para siempre: a la semana, es el siguiente.
        const viejo = "semana" in c.cada && entre(vence, hoy) >= 7;
        if (falta > 0 && !viejo) {
          return { id: c.id, nombre: c.nombre, tipo: c.tipo, montoCentavos: c.montoCentavos, faltaCentavos: falta, vence, diasHasta: entre(hoy, vence) };
        }
      }
      throw new Error("inalcanzable");
    })
    .sort((a, b) => a.vence.localeCompare(b.vence) || b.faltaCentavos - a.faltaCentavos);
}

/** Lo que cuesta por día lo que se paga una vez por mes, se venda o no. */
export const fijoPorDia = (compromisos = COMPROMISOS) =>
  Math.round(compromisos.filter((c) => c.tipo === "costo" && "mes" in c.cada).reduce((t, c) => t + c.montoCentavos, 0) / 30);

/** ¿Ese gasto ya está contado en lo fijo de cada día? */
export const esMensual = (g: GastoCargado, compromisos = COMPROMISOS) => compromisos.some((c) => "mes" in c.cada && c.esEl(g));

export type GananciaLimpia = {
  brutaCentavos: number;
  fijoCentavos: number;
  gastosCentavos: number;
  limpiaCentavos: number;
  /** cuánto hay que vender para empatar, al margen que se viene teniendo; null si no se sabe */
  empateCentavos: number | null;
};

/** De lo que dejaron las ventas a lo que de verdad queda. */
export function gananciaLimpia(d: { conCostoCentavos: number; costoCentavos: number; gastosCentavos: number; fijoCentavos: number }): GananciaLimpia {
  const bruta = d.conCostoCentavos - d.costoCentavos;
  const margen = d.conCostoCentavos > 0 ? bruta / d.conCostoCentavos : 0;
  const costo = d.fijoCentavos + d.gastosCentavos;
  return {
    brutaCentavos: bruta,
    fijoCentavos: d.fijoCentavos,
    gastosCentavos: d.gastosCentavos,
    limpiaCentavos: bruta - costo,
    empateCentavos: margen > 0 ? Math.round(costo / margen) : null,
  };
}
