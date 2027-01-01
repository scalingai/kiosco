/**
 * Los LOTES DE GENTE (01/01, pedido de Agus): bloques de día y horario en los que
 * viene un tipo de gente por algo de afuera del kiosco (sale del trabajo, arma la
 * previa, está todo cerrado). Cada lote tiene su cobrado, su ganancia y lo que se
 * espera que venda. Funciones puras, con test.
 *
 * Se predice con el promedio de los mismos días de la semana: nada más fino se
 * sostiene con un mes de historia. Y los días raros no cuentan para el promedio:
 * la Nochebuena no dice cómo es un jueves.
 */

import { diaDeSemana, sumarDias } from "./tablero-cuentas.ts";

/** Posición en la jornada: 0 = las 6 de la mañana, 23 = las 5. */
const pos = (hora: number) => (hora + 18) % 24;

export type Lote = {
  id: string;
  nombre: string;
  /** por qué viene esa gente */
  motivo: string;
  /** 0 = lunes … 6 = domingo; es el día de la JORNADA: la madrugada del viernes es ya sábado en el reloj */
  dias: number[];
  /** horas de reloj; `hasta` no entra. De 20 a 6 cruza la medianoche. */
  desde: number;
  hasta: number;
};

const SEMANA = [0, 1, 2, 3];

/** La lista entera. Entre todos cubren las 24 horas de los 7 días, sin pisarse (hay test). */
export const LOTES: Lote[] = [
  { id: "semana-mediodia", nombre: "Mediodía de semana", motivo: "el almuerzo de los que trabajan", dias: SEMANA, desde: 6, hasta: 14 },
  { id: "semana-tarde", nombre: "Tarde de semana", motivo: "el barrio, entre el almuerzo y la salida", dias: SEMANA, desde: 14, hasta: 18 },
  { id: "semana-salida", nombre: "Salida del trabajo", motivo: "vuelven a casa y pasan", dias: SEMANA, desde: 18, hasta: 20 },
  { id: "semana-noche", nombre: "Noche de semana", motivo: "la cena y lo último antes de dormir", dias: SEMANA, desde: 20, hasta: 6 },
  { id: "viernes-dia", nombre: "Viernes de día", motivo: "el último día de trabajo", dias: [4], desde: 6, hasta: 20 },
  { id: "viernes-previa", nombre: "Previa del viernes", motivo: "compran antes de salir", dias: [4], desde: 20, hasta: 0 },
  { id: "viernes-madrugada", nombre: "Madrugada del viernes", motivo: "la noche sigue y lo demás cerró", dias: [4], desde: 0, hasta: 6 },
  { id: "sabado-dia", nombre: "Sábado de día", motivo: "el barrio en casa", dias: [5], desde: 6, hasta: 20 },
  { id: "sabado-previa", nombre: "Previa del sábado", motivo: "juntadas y salidas", dias: [5], desde: 20, hasta: 0 },
  { id: "sabado-madrugada", nombre: "Madrugada del sábado", motivo: "la noche sigue y lo demás cerró", dias: [5], desde: 0, hasta: 6 },
  { id: "domingo-dia", nombre: "Domingo en familia", motivo: "el asado y la sobremesa", dias: [6], desde: 6, hasta: 18 },
  { id: "domingo-noche", nombre: "Domingo a la noche", motivo: "se termina el finde y nadie cocina", dias: [6], desde: 18, hasta: 6 },
];

/** Días que no sirven para saber cómo es un día normal. Se suma uno cuando pasa algo. */
export const DIAS_RAROS: Record<string, { motivo: string; cerrado?: boolean }> = {
  "2026-12-24": { motivo: "Nochebuena" },
  "2026-12-25": { motivo: "Navidad", cerrado: true },
  "2026-12-26": { motivo: "se cortó la luz" },
  "2026-12-31": { motivo: "Fin de año" },
  "2027-01-01": { motivo: "Año Nuevo", cerrado: true },
};

const fin = (l: Lote) => pos(l.hasta) || 24;
const contiene = (l: Lote, hora: number) => pos(hora) >= pos(l.desde) && pos(hora) < fin(l);

export const lotesDelDia = (fecha: string) =>
  LOTES.filter((l) => l.dias.includes(diaDeSemana(fecha))).sort((a, b) => pos(a.desde) - pos(b.desde));
export const loteDe = (fecha: string, hora: number) => lotesDelDia(fecha).find((l) => contiene(l, hora))!;
export const horarioDe = (l: Lote) => `${l.desde} a ${l.hasta === 0 ? 24 : l.hasta} h`;

/** Lo vendido en una hora de una jornada. */
export type HoraDeVenta = { fecha: string; hora: number; ventas: number; cobradoCentavos: number; gananciaCentavos: number };

const DIAS_DE_HISTORIA = 35;
const MINIMO_DE_DIAS = 2;

/**
 * Los días que se parecen a `fecha`, de los últimos 35 y siempre ANTERIORES: el
 * mismo día de la semana. Si todavía no hay dos, de lunes a jueves se miran entre
 * ellos. Ni así: lista vacía, que es «no sé».
 */
export function diasParecidos(fecha: string, abiertos: string[]): string[] {
  const desde = sumarDias(fecha, -DIAS_DE_HISTORIA);
  const dia = diaDeSemana(fecha);
  const sirven = abiertos.filter((f) => f >= desde && f < fecha && !DIAS_RAROS[f]);
  const iguales = sirven.filter((f) => diaDeSemana(f) === dia);
  if (iguales.length >= MINIMO_DE_DIAS) return iguales;
  const semana = SEMANA.includes(dia) ? sirven.filter((f) => SEMANA.includes(diaDeSemana(f))) : [];
  return semana.length >= MINIMO_DE_DIAS ? semana : [];
}

const abiertosDe = (horas: HoraDeVenta[]) => [...new Set(horas.filter((h) => h.cobradoCentavos > 0).map((h) => h.fecha))].sort();

export type Estado = "paso" | "ahora" | "falta";
export type LoteDeHoy = {
  lote: Lote;
  estado: Estado;
  ventas: number;
  cobradoCentavos: number;
  gananciaCentavos: number;
  /** lo que promedia ese lote; null si no hay con qué */
  esperadoCentavos: number | null;
};

/** Los lotes del día: lo que hizo cada uno y lo que se esperaba. */
export function lotesDeHoy(horas: HoraDeVenta[], hoy: string, indice: number): LoteDeHoy[] {
  const base = DIAS_RAROS[hoy] ? [] : diasParecidos(hoy, abiertosDe(horas));
  return lotesDelDia(hoy).map((lote) => {
    const suyas = horas.filter((h) => h.fecha === hoy && contiene(lote, h.hora));
    const antes = horas.filter((h) => base.includes(h.fecha) && contiene(lote, h.hora));
    return {
      lote,
      estado: indice >= fin(lote) ? "paso" : indice >= pos(lote.desde) ? "ahora" : "falta",
      ventas: suyas.reduce((t, h) => t + h.ventas, 0),
      cobradoCentavos: suyas.reduce((t, h) => t + h.cobradoCentavos, 0),
      gananciaCentavos: suyas.reduce((t, h) => t + h.gananciaCentavos, 0),
      esperadoCentavos: base.length ? Math.round(antes.reduce((t, h) => t + h.cobradoCentavos, 0) / base.length) : null,
    };
  });
}

export type Prediccion = { centavos: number; dias: number; minimoCentavos: number; maximoCentavos: number };

/** Cuánto vendería un día entero. null si no hay días parecidos, si es raro o si se cierra. */
export function predecirDia(horas: HoraDeVenta[], fecha: string): Prediccion | null {
  if (DIAS_RAROS[fecha]) return null;
  const base = diasParecidos(fecha, abiertosDe(horas));
  if (!base.length) return null;
  const totales = base.map((f) => horas.filter((h) => h.fecha === f).reduce((t, h) => t + h.cobradoCentavos, 0));
  return {
    centavos: Math.round(totales.reduce((a, b) => a + b, 0) / base.length),
    dias: base.length,
    minimoCentavos: Math.min(...totales),
    maximoCentavos: Math.max(...totales),
  };
}

/** En cuánto cierra hoy: lo que ya entró más lo que suele entrar en las horas que quedan. */
export function predecirCierre(horas: HoraDeVenta[], hoy: string, cobradoCentavos: number, indice: number, avance: number): number | null {
  if (DIAS_RAROS[hoy]) return null;
  const base = diasParecidos(hoy, abiertosDe(horas));
  if (!base.length) return null;
  let resto = 0;
  for (const h of horas) {
    if (!base.includes(h.fecha)) continue;
    const p = pos(h.hora);
    if (p > indice) resto += h.cobradoCentavos;
    else if (p === indice) resto += h.cobradoCentavos * (1 - avance);
  }
  return cobradoCentavos + Math.round(resto / base.length);
}

/**
 * Por cuánto le viene errando: predice cada uno de los últimos días normales con
 * lo que se sabía ANTES de ese día y lo compara con lo que pasó. En %, promedio.
 */
export function errorDeLaPrediccion(horas: HoraDeVenta[], hoy: string, cuantos = 7): { porciento: number; dias: number } | null {
  const errores: number[] = [];
  for (const f of abiertosDe(horas).filter((x) => x < hoy && !DIAS_RAROS[x]).reverse()) {
    if (errores.length === cuantos) break;
    const p = predecirDia(horas, f);
    if (!p) continue;
    const real = horas.filter((h) => h.fecha === f).reduce((t, h) => t + h.cobradoCentavos, 0);
    errores.push(Math.abs(p.centavos - real) / real);
  }
  if (errores.length < 3) return null;
  return { porciento: Math.round((errores.reduce((a, b) => a + b, 0) / errores.length) * 100), dias: errores.length };
}

export type ResumenDeLote = {
  lote: Lote;
  /** cuántos días de ese lote entraron en el promedio */
  dias: number;
  ventas: number;
  /** promedios por día */
  cobradoCentavos: number;
  gananciaCentavos: number;
  ticketCentavos: number;
  /** por hora en que hubo ventas: compara lotes de distinto largo */
  porHoraCentavos: number;
};

/** Cada lote en los últimos 35 días normales. */
export function resumenDeLotes(horas: HoraDeVenta[], hoy: string): ResumenDeLote[] {
  const desde = sumarDias(hoy, -DIAS_DE_HISTORIA);
  const abiertos = abiertosDe(horas).filter((f) => f < hoy && f >= desde && !DIAS_RAROS[f]);
  return LOTES.map((lote) => {
    const dias = abiertos.filter((f) => lote.dias.includes(diaDeSemana(f)));
    const suyas = horas.filter((h) => dias.includes(h.fecha) && contiene(lote, h.hora));
    const suma = (k: "ventas" | "cobradoCentavos" | "gananciaCentavos") => suyas.reduce((t, h) => t + h[k], 0);
    const n = Math.max(1, dias.length);
    const ventas = suma("ventas");
    return {
      lote,
      dias: dias.length,
      ventas: ventas / n,
      cobradoCentavos: Math.round(suma("cobradoCentavos") / n),
      gananciaCentavos: Math.round(suma("gananciaCentavos") / n),
      ticketCentavos: ventas ? Math.round(suma("cobradoCentavos") / ventas) : 0,
      porHoraCentavos: suyas.length ? Math.round(suma("cobradoCentavos") / new Set(suyas.map((h) => `${h.fecha} ${h.hora}`)).size) : 0,
    };
  });
}

/** Los próximos días que se abre, sin contar hoy. */
export function proximosAbiertos(hoy: string, cuantos: number): string[] {
  const out: string[] = [];
  for (let f = sumarDias(hoy, 1); out.length < cuantos; f = sumarDias(f, 1)) if (!DIAS_RAROS[f]?.cerrado) out.push(f);
  return out;
}

export type UnidadesPorHora = { fecha: string; hora: number; productoId: string; nombre: string; unidades: number };
export type DemandaEsperada = {
  productoId: string;
  nombre: string;
  /** unidades que se esperan vender en esos días */
  unidades: number;
  /** null = no se sabe cuánto hay */
  hay: number | null;
  faltan: number;
  /** el lote que más se lleva */
  lote: string;
};

/**
 * Cuántas unidades de cada producto se van a vender en `dias`, y si alcanza lo que
 * hay. Cada día, con sus días parecidos. Un stock negativo es falta de conteo: no
 * se sabe cuánto hay, así que tampoco se dice que falta.
 */
export function demandaEsperada(unidades: UnidadesPorHora[], abiertos: string[], dias: string[], hayDe: Map<string, number | null>, minimo = 2): DemandaEsperada[] {
  const de = new Map<string, { nombre: string; unidades: number; lotes: Map<string, number> }>();
  for (const dia of dias) {
    const base = DIAS_RAROS[dia] ? [] : diasParecidos(dia, abiertos);
    for (const u of unidades) {
      if (!base.includes(u.fecha)) continue;
      const x = de.get(u.productoId) ?? { nombre: u.nombre, unidades: 0, lotes: new Map<string, number>() };
      const parte = u.unidades / base.length;
      const lote = loteDe(dia, u.hora).nombre;
      x.unidades += parte;
      x.lotes.set(lote, (x.lotes.get(lote) ?? 0) + parte);
      de.set(u.productoId, x);
    }
  }
  return [...de]
    .filter(([, x]) => x.unidades >= minimo)
    .map(([productoId, x]) => {
      const stock = hayDe.get(productoId);
      const hay = stock == null || stock < 0 ? null : stock;
      const espera = Math.round(x.unidades);
      return {
        productoId,
        nombre: x.nombre,
        unidades: espera,
        hay,
        faltan: hay == null ? 0 : Math.max(0, Math.ceil(espera - hay)),
        lote: [...x.lotes].sort((a, b) => b[1] - a[1])[0][0],
      };
    })
    .sort((a, b) => Number(b.faltan > 0) - Number(a.faltan > 0) || b.faltan - a.faltan || b.unidades - a.unidades);
}
