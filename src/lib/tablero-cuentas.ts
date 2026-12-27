/**
 * Las cuentas del Inicio (26/12, pedido de Agus: «una página de análisis
 * profundo con mucha data»). Puras: entran los números ya sumados y salen
 * promedios, proyecciones y las conclusiones en palabras.
 *
 * La regla de siempre: lo que no se sabe se dice. Con pocos días de historia
 * no hay promedio ni proyección, y una conclusión sin datos no se escribe.
 */

import { ordenDeJornada } from "./analisis-cuentas.ts";

export type DiaVendido = { fecha: string; ventas: number; cobradoCentavos: number };

export const DIA_LARGO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const MS_DIA = 86_400_000;
const aFecha = (iso: string) => new Date(`${iso}T12:00:00Z`);
/** 0 = lunes … 6 = domingo */
export const diaDeSemana = (iso: string) => (aFecha(iso).getUTCDay() + 6) % 7;
export const sumarDias = (iso: string, n: number) =>
  new Date(aFecha(iso).getTime() + n * MS_DIA).toISOString().slice(0, 10);

/** De lo cobrado en cada hora a lo que iba acumulado, en orden de jornada (6 … 5). */
export function acumularJornada(porHora: number[]): number[] {
  let va = 0;
  return ordenDeJornada().map((h) => (va += porHora[h] ?? 0));
}

/** Todos los días entre `desde` y `hasta`; los que no abrieron quedan en cero. */
export function rellenarDias<T extends DiaVendido>(dias: T[], desde: string, hasta: string, vacio: Omit<T, "fecha">): T[] {
  const de = new Map(dias.map((d) => [d.fecha, d]));
  const out: T[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) out.push(de.get(f) ?? ({ ...vacio, fecha: f } as T));
  return out;
}

export type PromedioDelDia = { dia: number; dias: number; promedioCentavos: number };

/**
 * Cuánto se vende en promedio cada día de la semana. Cuenta sólo los días que
 * se abrió (un feriado cerrado no baja el promedio) y nunca el de hoy, que
 * está a medio hacer.
 */
export function promedioPorDiaDeSemana(dias: DiaVendido[], hoy: string): PromedioDelDia[] {
  return Array.from({ length: 7 }, (_, dia) => {
    const suyos = dias.filter((d) => d.fecha < hoy && d.cobradoCentavos > 0 && diaDeSemana(d.fecha) === dia);
    return {
      dia,
      dias: suyos.length,
      promedioCentavos: suyos.length ? Math.round(suyos.reduce((t, d) => t + d.cobradoCentavos, 0) / suyos.length) : 0,
    };
  });
}

/**
 * A cuánto cierra el mes si cada día que falta vende lo que promedia ese día de
 * la semana. Hoy cuenta por lo que lleve o por su promedio, lo que sea más.
 * Con menos de siete días de historia no se proyecta: null.
 */
export function proyectarMes(dias: DiaVendido[], hoy: string): { llevamosCentavos: number; proyectadoCentavos: number; faltan: number } | null {
  const conVentas = dias.filter((d) => d.fecha < hoy && d.cobradoCentavos > 0);
  if (conVentas.length < 7) return null;
  const general = conVentas.reduce((t, d) => t + d.cobradoCentavos, 0) / conVentas.length;
  const porDia = promedioPorDiaDeSemana(dias, hoy);
  const esperado = (f: string) => {
    const p = porDia[diaDeSemana(f)];
    return p.dias ? p.promedioCentavos : general;
  };
  const mes = hoy.slice(0, 7);
  const deHoy = dias.find((d) => d.fecha === hoy)?.cobradoCentavos ?? 0;
  const llevamos = dias.filter((d) => d.fecha.startsWith(mes) && d.fecha <= hoy).reduce((t, d) => t + d.cobradoCentavos, 0);
  let proyectado = llevamos - deHoy + Math.max(deHoy, esperado(hoy));
  let faltan = 0;
  for (let f = sumarDias(hoy, 1); f.startsWith(mes); f = sumarDias(f, 1)) {
    proyectado += esperado(f);
    faltan++;
  }
  return { llevamosCentavos: llevamos, proyectadoCentavos: Math.round(proyectado), faltan };
}

/** +12, −8, o null si no hay con qué comparar. */
export function cambio(ahora: number, antes: number | null | undefined): number | null {
  if (antes == null || antes <= 0) return null;
  return Math.round(((ahora - antes) / antes) * 100);
}
export const conSignoPorciento = (p: number) => `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`;

export type Ritmo = { productoId: string; nombre: string; semanas: number[]; diasConVenta: number };
export type Movimiento = { productoId: string; nombre: string; antes: number; ahora: number };

/**
 * Qué se está vendiendo más y qué menos: los últimos 7 días contra los 7
 * anteriores. Pide un mínimo de unidades (pasar de 1 a 3 es +200% y no dice nada)
 * y un cambio de al menos el 20%: 73 contra 74 no es que «baja».
 */
export function subenYBajan(ritmo: Ritmo[], cuantos = 5, minimo = 5): { suben: Movimiento[]; bajan: Movimiento[] } {
  const xs = ritmo
    .map((r) => ({ productoId: r.productoId, nombre: r.nombre, antes: r.semanas[2] ?? 0, ahora: r.semanas[3] ?? 0 }))
    .filter((x) => Math.max(x.antes, x.ahora) >= minimo && Math.abs(x.ahora - x.antes) >= Math.max(2, x.antes * 0.2));
  return {
    suben: xs.filter((x) => x.ahora > x.antes).sort((a, b) => b.ahora - b.antes - (a.ahora - a.antes)).slice(0, cuantos),
    bajan: xs.filter((x) => x.ahora < x.antes).sort((a, b) => a.ahora - a.antes - (b.ahora - b.antes)).slice(0, cuantos),
  };
}

export type PorTerminarse = { productoId: string; nombre: string; hay: number; porDia: number; dias: number };

/** Lo que se acaba en menos de `limite` días al ritmo de la última semana. Un stock negativo es falta de conteo, no va acá. */
export function porTerminarse(ritmo: Ritmo[], hayDe: Map<string, number | null>, limite = 3): PorTerminarse[] {
  return ritmo
    .flatMap((r) => {
      const hay = hayDe.get(r.productoId);
      const porDia = (r.semanas[3] ?? 0) / 7;
      if (hay == null || hay < 0 || porDia < 0.5) return [];
      return [{ productoId: r.productoId, nombre: r.nombre, hay, porDia, dias: hay / porDia }];
    })
    .filter((x) => x.dias < limite)
    .sort((a, b) => a.dias - b.dias || b.porDia - a.porDia);
}

export type Turno = { nombre: string; horas: string; ventas: number; cobradoCentavos: number };

/** Mañana, tarde y noche: los mismos cortes que el widget del celular. */
export function porTurno(celdas: { hora: number; ventas: number; cobradoCentavos: number }[]): Turno[] {
  const turnos: (Turno & { es: (h: number) => boolean })[] = [
    { nombre: "Mañana", horas: "6 a 14", ventas: 0, cobradoCentavos: 0, es: (h) => h >= 6 && h < 14 },
    { nombre: "Tarde", horas: "14 a 20", ventas: 0, cobradoCentavos: 0, es: (h) => h >= 14 && h < 20 },
    { nombre: "Noche", horas: "20 al cierre", ventas: 0, cobradoCentavos: 0, es: (h) => h >= 20 || h < 6 },
  ];
  for (const c of celdas) {
    const t = turnos.find((x) => x.es(c.hora))!;
    t.ventas += c.ventas;
    t.cobradoCentavos += c.cobradoCentavos;
  }
  return turnos.map(({ nombre, horas, ventas, cobradoCentavos }) => ({ nombre, horas, ventas, cobradoCentavos }));
}

export type Conclusion = { texto: string; tono: "bien" | "ojo" | "dato" };

/** Lo que dicen los números, en frases. Cada una sale sólo si hay datos para sostenerla. */
export function conclusiones(d: {
  hoy: string;
  hoyCentavos: number;
  /** lo que iba el mismo día de la semana pasada, a esta hora */
  semanaPasadaAEstaHora: number | null;
  porDia: PromedioDelDia[];
  proyeccion: ReturnType<typeof proyectarMes>;
  turnos: Turno[];
  productos: { nombre: string; vendidoCentavos: number; gananciaCentavos: number | null; costoCentavos: number }[];
  movimientos: ReturnType<typeof subenYBajan>;
  terminan: PorTerminarse[];
  dormidaCentavos: number;
  mercaderiaCentavos: number;
  plata: (centavos: number) => string;
}): Conclusion[] {
  const out: Conclusion[] = [];
  const { plata } = d;

  const contra = cambio(d.hoyCentavos, d.semanaPasadaAEstaHora);
  // Más del triple no es una comparación: ese día casi no había ventas cargadas.
  if (contra != null && contra <= 300) {
    const dia = DIA_LARGO[diaDeSemana(d.hoy)];
    out.push({
      tono: contra >= 0 ? "bien" : "ojo",
      texto: `Hoy van ${plata(d.hoyCentavos)}: ${contra === 0 ? "igual que" : `${Math.abs(contra)}% ${contra > 0 ? "más" : "menos"} que`} el ${dia} pasado a esta hora (${plata(d.semanaPasadaAEstaHora!)}).`,
    });
  }
  if (d.proyeccion && d.proyeccion.faltan > 0) {
    out.push({ tono: "dato", texto: `A este ritmo el mes cierra en ${plata(d.proyeccion.proyectadoCentavos)}. Faltan ${d.proyeccion.faltan} ${d.proyeccion.faltan === 1 ? "día" : "días"}.` });
  }
  const conDatos = d.porDia.filter((x) => x.dias >= 2);
  if (conDatos.length >= 4) {
    const orden = [...conDatos].sort((a, b) => b.promedioCentavos - a.promedioCentavos);
    const [alto, bajo] = [orden[0], orden[orden.length - 1]];
    out.push({ tono: "dato", texto: `El mejor día es el ${DIA_LARGO[alto.dia]} (${plata(alto.promedioCentavos)} en promedio) y el más flojo, el ${DIA_LARGO[bajo.dia]} (${plata(bajo.promedioCentavos)}).` });
  }
  const total = d.turnos.reduce((t, x) => t + x.cobradoCentavos, 0);
  if (total > 0) {
    const fuerte = d.turnos.reduce((a, b) => (b.cobradoCentavos > a.cobradoCentavos ? b : a));
    out.push({ tono: "dato", texto: `De cada $100, $${Math.round((fuerte.cobradoCentavos / total) * 100)} entran a la ${fuerte.nombre.toLowerCase()} (${fuerte.horas}).` });
  }
  const deja = d.productos.filter((p) => p.gananciaCentavos != null).sort((a, b) => b.gananciaCentavos! - a.gananciaCentavos!)[0];
  if (deja && deja.gananciaCentavos! > 0) out.push({ tono: "bien", texto: `Lo que más plata deja es ${deja.nombre}: ${plata(deja.gananciaCentavos!)} de ganancia.` });
  const pierden = d.productos.filter((p) => p.gananciaCentavos != null && p.gananciaCentavos <= 0 && p.costoCentavos > 0);
  if (pierden.length) {
    const nombres = pierden.slice(0, 2).map((p) => p.nombre).join(" y ");
    out.push({ tono: "ojo", texto: `${pierden.length === 1 ? "Un producto se vendió" : `${pierden.length} productos se vendieron`} al costo o a pérdida: ${nombres}${pierden.length > 2 ? " y otros" : ""}.` });
  }
  const sube = d.movimientos.suben[0];
  if (sube) out.push({ tono: "bien", texto: `${sube.nombre} viene subiendo: ${sube.ahora} en los últimos 7 días contra ${sube.antes} en los anteriores.` });
  if (d.terminan.length) {
    out.push({ tono: "ojo", texto: `Se está por terminar: ${d.terminan.slice(0, 3).map((x) => x.nombre).join(", ")}${d.terminan.length > 3 ? ` y ${d.terminan.length - 3} más` : ""}.` });
  }
  if (d.dormidaCentavos > 0 && d.mercaderiaCentavos > 0) {
    const p = Math.round((d.dormidaCentavos / d.mercaderiaCentavos) * 100);
    if (p >= 5) out.push({ tono: "ojo", texto: `Hay ${plata(d.dormidaCentavos)} en mercadería que no se vendió en 14 días: el ${p}% del stock.` });
  }
  return out;
}
