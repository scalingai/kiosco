/**
 * El pulso de un día de ventas: hora por hora, por turno y contra el mismo día
 * de la semana pasada. Función pura (sin base) para poder probarla.
 *
 * Todo va en orden de JORNADA (de 6 a 6): lo vendido a las 2 de la mañana es
 * del día que se abrió, igual que en el resto de la app.
 */

export type HoraVendida = { hora: number; ventas: number; centavos: number };

export type Turno = {
  nombre: string;
  /** hora de reloj en que empieza y termina (fin exclusivo) */
  desde: number;
  hasta: number;
  ventas: number;
  centavos: number;
};

/** Las franjas del kiosco: abre a las 10, el segundo entra a las 14, de noche hasta el cierre. */
export const TURNOS: { nombre: string; desde: number; hasta: number }[] = [
  { nombre: "Mañana", desde: 6, hasta: 14 },
  { nombre: "Tarde", desde: 14, hasta: 19 },
  { nombre: "Noche", desde: 19, hasta: 24 },
  { nombre: "Madrugada", desde: 0, hasta: 6 },
];

const CORTE = 6;
/** posición de una hora de reloj en la jornada (6 h → 0, 5 h → 23) */
export const enJornada = (hora: number) => (hora - CORTE + 24) % 24;
/** al revés: la hora de reloj de una posición de la jornada */
export const deJornada = (i: number) => (i + CORTE) % 24;

export type PulsoDelDia = {
  /** 24 posiciones en orden de jornada */
  hoy: { ventas: number; centavos: number }[];
  antes: { ventas: number; centavos: number }[];
  turnos: Turno[];
  /** lo de la semana pasada hasta la misma hora (o el día entero si no es hoy) */
  antesHastaAhora: number;
  /** cuánto más (o menos) que la semana pasada, en %; null si no hay con qué comparar */
  variacion: number | null;
};

function aJornada(horas: HoraVendida[]) {
  const serie = Array.from({ length: 24 }, () => ({ ventas: 0, centavos: 0 }));
  for (const h of horas) {
    const i = enJornada(h.hora);
    serie[i].ventas += h.ventas;
    serie[i].centavos += h.centavos;
  }
  return serie;
}

/**
 * @param horaActual hora de reloj de AHORA si el día que se mira es hoy; null si es un día cerrado.
 *   Con hoy en curso la comparación corta la semana pasada a la misma hora: comparar medio
 *   día contra un día entero siempre da «vamos peor».
 */
export function calcularPulso(
  hoy: HoraVendida[],
  antes: HoraVendida[],
  horaActual: number | null,
): PulsoDelDia {
  const sHoy = aJornada(hoy);
  const sAntes = aJornada(antes);
  const hasta = horaActual === null ? 23 : enJornada(horaActual);

  const turnos = TURNOS.map((t) => {
    let ventas = 0;
    let centavos = 0;
    for (let h = t.desde; h < t.hasta; h++) {
      ventas += sHoy[enJornada(h)].ventas;
      centavos += sHoy[enJornada(h)].centavos;
    }
    return { ...t, ventas, centavos };
  });

  const sumar = (s: { centavos: number }[], tope: number) =>
    s.slice(0, tope + 1).reduce((t, x) => t + x.centavos, 0);
  const antesHastaAhora = sumar(sAntes, hasta);
  const hoyHastaAhora = sumar(sHoy, hasta);
  const variacion =
    antesHastaAhora > 0 ? Math.round(((hoyHastaAhora - antesHastaAhora) / antesHastaAhora) * 100) : null;

  return { hoy: sHoy, antes: sAntes, turnos, antesHastaAhora, variacion };
}
