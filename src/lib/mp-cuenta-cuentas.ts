/**
 * Las cuentas de «Tu cuenta de Mercado Pago», en su parte pura (sin base ni
 * red): clasificar lo que SALIÓ de la cuenta, el avance de la reserva del
 * alquiler y los cobros de AppGenda. Se prueba con
 * `node --experimental-strip-types --test src/lib/mp-cuenta-cuentas.test.ts`.
 */

const DIA_MS = 86_400_000;

/** Una salida de la cuenta, tal como la devuelve `pagosHechos`. */
export type SalidaCruda = {
  mpId: string;
  /** ISO, con o sin huso */
  cuando: string;
  montoCentavos: number | null;
  estado: string | null;
  descripcion: string | null;
  destinatario: string | null;
  tipo: string | null;
  origen: "pagos" | "movimientos" | "aviso";
};

/** Algo que el kiosco cargó como pagado por Mercado Pago. */
export type Registro = {
  id: string;
  clase: "compra" | "gasto" | "retiro" | "consignacion";
  /** «Maxiconsumo», «alquiler», «Agustín P» */
  etiqueta: string;
  /** AAAA-MM-DD */
  fecha: string;
  montoCentavos: number;
};

export type SalidaClasificada = SalidaCruda & {
  dia: string;
  montoCentavos: number;
  clase: Registro["clase"] | "sin_explicar";
  /** el texto de la tabla: «Compra · Maxiconsumo», «Sin explicar» */
  explicacion: string;
  registroId: string | null;
};

const TITULO = { compra: "Compra", gasto: "Gasto", retiro: "Retiro", consignacion: "Consignación" } as const;

/** AAAA-MM-DD en hora argentina de un instante ISO. */
export function diaAr(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso.slice(0, 10);
  return new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
}

function diasEntre(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / DIA_MS;
}

/** Sumar días a una fecha AAAA-MM-DD. */
export function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
}

const ESTADOS_VALIDOS = new Set(["approved", "liberado"]);

/**
 * Reparte lo que salió de la cuenta en tres: lo que se explica con una compra
 * o un gasto cargado (mismo monto exacto, y fecha a menos de `margenDias`),
 * lo que no se explica, y los pases a la reserva.
 *
 * Supuesto de la reserva: del reporte de liberaciones llegan las transferencias
 * a bancos (`payout`) y también filas de otro tipo que NO están en la búsqueda
 * de pagos; esas son los pases cuenta → reserva del alquiler (el 17/12 se vio
 * que son $25–35 mil por día). No son una salida del negocio.
 *
 * Cada compra o gasto explica UNA sola salida: dos transferencias iguales no se
 * apoyan en el mismo registro.
 */
export function clasificarSalidas(
  salidas: SalidaCruda[],
  registros: Registro[],
  margenDias = 2,
): { salidas: SalidaClasificada[]; reservas: (SalidaCruda & { dia: string; montoCentavos: number })[]; avisos: string[] } {
  const avisos: string[] = [];
  const reservas: (SalidaCruda & { dia: string; montoCentavos: number })[] = [];
  const validas: (SalidaCruda & { dia: string; montoCentavos: number })[] = [];
  for (const s of salidas) {
    if (s.origen === "aviso") {
      if (s.descripcion) avisos.push(s.descripcion);
      continue;
    }
    if (s.montoCentavos === null || s.montoCentavos <= 0) continue;
    if (s.estado && !ESTADOS_VALIDOS.has(s.estado)) continue;
    const base = { ...s, montoCentavos: s.montoCentavos, dia: diaAr(s.cuando) };
    if (s.origen === "movimientos" && s.tipo !== "payout") reservas.push(base);
    else validas.push(base);
  }

  const usados = new Set<string>();
  const clasificadas: SalidaClasificada[] = [];
  for (const s of [...validas].sort((a, b) => a.cuando.localeCompare(b.cuando))) {
    let mejor: Registro | null = null;
    let distancia = Infinity;
    for (const r of registros) {
      if (usados.has(r.id) || r.montoCentavos !== s.montoCentavos) continue;
      const d = diasEntre(r.fecha, s.dia);
      if (d <= margenDias && d < distancia) {
        mejor = r;
        distancia = d;
      }
    }
    if (mejor) {
      usados.add(mejor.id);
      clasificadas.push({
        ...s,
        clase: mejor.clase,
        explicacion: `${TITULO[mejor.clase]} · ${mejor.etiqueta}`,
        registroId: mejor.id,
      });
    } else {
      clasificadas.push({ ...s, clase: "sin_explicar", explicacion: "Sin explicar", registroId: null });
    }
  }
  clasificadas.sort((a, b) => b.cuando.localeCompare(a.cuando));
  return { salidas: clasificadas, reservas, avisos };
}

/* ── Alquiler ─────────────────────────────────────────────────────────────── */

export const ALQUILER_DIA = 5;
export const ALQUILER_META_CENTAVOS = 700_000_00;

/**
 * El ciclo del alquiler que está corriendo: desde el último día 5 (incluido)
 * hasta el próximo 5, que es cuando vence. Si hoy es 5, el ciclo nuevo empieza
 * hoy (el alquiler ya se pagó) y vence el 5 del mes que viene.
 */
export function cicloAlquiler(hoy: string): { desde: string; vence: string; diasHasta: number } {
  const [a, m, d] = hoy.split("-").map(Number);
  const en = (anio: number, mes: number) => {
    const f = new Date(Date.UTC(anio, mes - 1, ALQUILER_DIA, 12));
    return f.toISOString().slice(0, 10);
  };
  const desde = d >= ALQUILER_DIA ? en(a, m) : en(a, m - 1);
  const vence = d >= ALQUILER_DIA ? en(a, m + 1) : en(a, m);
  return { desde, vence, diasHasta: Math.round(diasEntre(vence, hoy)) };
}

export type ProgresoAlquiler = {
  separadoCentavos: number;
  metaCentavos: number;
  faltaCentavos: number;
  /** 0 a 100 */
  porcentaje: number;
  diasHasta: number;
  vence: string;
  desde: string;
  /** lo que habría que separar por día desde hoy hasta el vencimiento; 0 si ya está */
  porDiaNecesarioCentavos: number;
  /** lo que se separó por día en lo que va del ciclo */
  porDiaRealCentavos: number;
  /** lo que llegaría al vencimiento si sigue al ritmo de lo que va del ciclo */
  proyectadoCentavos: number;
  llega: boolean;
};

/**
 * Avance de la reserva contra la meta. El ritmo es el promedio por día de los
 * días que lleva el ciclo (contando hoy). `diasHasta` cuenta hoy y no el
 * vencimiento: el 5 ya hay que tener la plata.
 */
export function progresoAlquiler(entrada: {
  separadoCentavos: number;
  hoy: string;
  metaCentavos?: number;
}): ProgresoAlquiler {
  const meta = entrada.metaCentavos ?? ALQUILER_META_CENTAVOS;
  const { desde, vence, diasHasta } = cicloAlquiler(entrada.hoy);
  const separado = Math.max(0, entrada.separadoCentavos);
  const falta = Math.max(0, meta - separado);
  const transcurridos = Math.max(1, Math.round(diasEntre(entrada.hoy, desde)) + 1);
  const porDiaReal = Math.round(separado / transcurridos);
  // Quedan `diasHasta` días de separar (hoy incluido, sin contar el del vencimiento).
  const diasRestantes = Math.max(1, diasHasta);
  return {
    separadoCentavos: separado,
    metaCentavos: meta,
    faltaCentavos: falta,
    porcentaje: meta > 0 ? Math.min(100, Math.round((separado / meta) * 100)) : 0,
    diasHasta,
    vence,
    desde,
    porDiaNecesarioCentavos: falta === 0 ? 0 : Math.ceil(falta / diasRestantes),
    porDiaRealCentavos: porDiaReal,
    proyectadoCentavos: separado + porDiaReal * diasRestantes,
    llega: separado >= meta || separado + porDiaReal * diasRestantes >= meta,
  };
}

/* ── AppGenda ─────────────────────────────────────────────────────────────── */

/**
 * Las suscripciones de AppGenda caen en la misma cuenta de Mercado Pago pero
 * no son ventas del kiosco: `recurring_payment` o una descripción que empieza
 * con «AppGenda».
 */
export function esDeAppGenda(c: { tipo?: string | null; descripcion?: string | null }): boolean {
  return c.tipo === "recurring_payment" || /^\s*appgenda/i.test(c.descripcion ?? "");
}

/** Suma por día (clave AAAA-MM-DD) de un montón de montos. */
export function sumarPorDia(filas: { dia: string; montoCentavos: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of filas) m.set(f.dia, (m.get(f.dia) ?? 0) + f.montoCentavos);
  return m;
}
