/**
 * La conciliación con Mercado Pago, en su parte pura: leer lo que devuelve la
 * API y elegir qué cobro es de qué venta. Sin base y sin red, para que se
 * pueda probar con un JSON de ejemplo.
 */

/** Un pago de MP ya leído, con la plata en centavos. */
export type CobroLeido = {
  mpId: string;
  fechaEn: Date;
  montoCentavos: number;
  netoCentavos: number | null;
  tipo: string;
  medio: string | null;
  estado: string;
  pagadorNombre: string | null;
  pagadorDocumento: string | null;
  descripcion: string | null;
  referenciaExterna: string | null;
};

type Json = Record<string, unknown>;
const objeto = (v: unknown): Json | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
const texto = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null;

/**
 * De pesos con decimales (como los manda MP: 1234.5) a centavos enteros.
 * Pasa por texto y no multiplicando el float: 1234.56 × 100 en JS da
 * 123455.99999999999.
 */
export function pesosDeMpACentavos(valor: unknown): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return null;
  const [entero, decimales = ""] = valor.toFixed(2).split(".");
  const signo = entero.startsWith("-") ? -1 : 1;
  return signo * (Math.abs(Number(entero)) * 100 + Number(decimales.padEnd(2, "0")));
}

/**
 * Lee un pago de `/v1/payments` o `/v1/payments/search`.
 *
 * MP no garantiza los mismos campos en todos los tipos de cobro: una
 * transferencia al alias puede venir sin nombre de pagador, un QR sin
 * documento. Lo que no viene queda en null y la pantalla lo muestra como
 * «—», nunca se rellena con algo parecido.
 */
export function leerPagoMp(crudo: unknown): CobroLeido | null {
  const p = objeto(crudo);
  if (!p) return null;
  const mpId = texto(p.id);
  const monto = pesosDeMpACentavos(p.transaction_amount);
  const fecha = texto(p.date_approved) ?? texto(p.date_created);
  if (!mpId || monto == null || !fecha) return null;

  const detalles = objeto(p.transaction_details);
  const pagador = objeto(p.payer);
  const identificacion = objeto(pagador?.identification);
  const nombre = [texto(pagador?.first_name), texto(pagador?.last_name)]
    .filter(Boolean)
    .join(" ");
  const documento = texto(identificacion?.number)?.replace(/\D/g, "") || null;

  return {
    mpId,
    fechaEn: new Date(fecha),
    montoCentavos: monto,
    netoCentavos: pesosDeMpACentavos(detalles?.net_received_amount),
    tipo: texto(p.operation_type) ?? "desconocido",
    medio: texto(p.payment_method_id) ?? texto(p.payment_type_id),
    estado: texto(p.status) ?? "desconocido",
    pagadorNombre: nombre || null,
    pagadorDocumento: documento,
    descripcion: texto(p.description),
    referenciaExterna: texto(p.external_reference),
  };
}

/* ── Qué transferencia es de qué venta ──────────────────────────────────── */

/**
 * Cuánto antes de anotar la venta se acepta que haya llegado la plata. El
 * cliente a veces transfiere mientras el que atiende todavía está cobrando
 * otra cosa.
 */
export const TOLERANCIA_ANTES_MS = 5 * 60_000;

/**
 * El cobro que le corresponde a una venta que espera una transferencia.
 *
 * Se cruza por MONTO EXACTO y por tiempo, nada más: el nombre de quien
 * transfiere no se carga en el mostrador, y adivinarlo sería peor que no
 * tenerlo. Lo que se exige:
 *
 * - aprobado, del mismo monto, y no antes de 5 minutos de anotada la venta;
 * - que no sea el cobro de un QR (esos ya tienen su venta por la orden). El
 *   posnet (`pos_payment`) también trae referencia externa y NO es un QR de la
 *   app: un débito del posnet sí puede ser el pago de la venta que espera;
 * - que no lo haya usado otra venta.
 *
 * Si hay varias ventas esperando el MISMO monto, van en orden de llegada: la
 * más vieja se lleva el primer cobro, la siguiente el segundo (`enFila` es
 * cuántas esperan ese monto desde antes que ésta). Para la caja da igual cuál
 * es cuál —son dos transferencias de la misma plata—, y así ninguna se queda
 * con un cobro que le tocaba a otra.
 */
export function elegirTransferencia(
  venta: { montoCentavos: number; creadoEn: Date },
  pagos: CobroLeido[],
  usados: Set<string>,
  enFila: number,
): CobroLeido | null {
  const desde = venta.creadoEn.getTime() - TOLERANCIA_ANTES_MS;
  const candidatos = pagos
    .filter(
      (p) =>
        p.estado === "approved" &&
        p.montoCentavos === venta.montoCentavos &&
        (!p.referenciaExterna || p.tipo === "pos_payment") &&
        !usados.has(p.mpId) &&
        p.fechaEn.getTime() >= desde,
    )
    .sort((a, b) => a.fechaEn.getTime() - b.fechaEn.getTime());
  return candidatos[enFila] ?? null;
}

/**
 * El nombre del perfil que se crea para quien pagó por primera vez.
 *
 * Es el que manda Mercado Pago. Si ya hay otro cliente con ese nombre —y como
 * llegamos acá, ese otro tiene OTRO documento o ninguno— no se lo pisa ni se
 * los junta: se agregan los últimos cuatro dígitos del documento, que es lo
 * que distingue a dos Juan Pérez. Sin nombre, el documento solo.
 */
export function nombreParaCliente(
  pagadorNombre: string | null,
  documento: string,
  nombreOcupado: boolean,
): string {
  const base = pagadorNombre?.trim() || `Cliente ${documento}`;
  return nombreOcupado && pagadorNombre?.trim()
    ? `${base} · ${documento.slice(-4)}`
    : base;
}

/* ── La conciliación del día: todo lo que entró contra todo lo cargado ───── */

/** Cuánto se aceptan separados el cobro y la venta para cruzarlos. */
export const TOLERANCIA_DIA_MS = 30 * 60_000;

export type VentaACruzar = {
  id: string;
  cuando: Date;
  /** lo cobrado por Mercado Pago o banco: lo que tendría que haber entrado */
  montoCentavos: number;
};

export type Conciliacion<V extends VentaACruzar> = {
  pareadas: { venta: V; cobro: CobroLeido; porVinculo: boolean }[];
  /** entró plata y no hay venta: no se cargó, o se cargó como efectivo */
  cobrosSinVenta: CobroLeido[];
  /** se cargó como MP o banco y no se ve la plata */
  ventasSinCobro: V[];
};

/**
 * Cruza las ventas del día cobradas por MP/banco con los cobros aprobados de
 * la cuenta. Primero valen los vínculos que ya existen (el QR y la
 * transferencia que se confirmaron solas guardaron su `mp_id`); después, el
 * mismo criterio que en el mostrador: MONTO EXACTO y el cobro más cercano en
 * el tiempo, dentro de media hora. Nunca por nombre.
 *
 * Lo que no cruza no se "arregla": se muestra, y lo decide una persona.
 */
export function conciliarDia<V extends VentaACruzar>(
  ventas: V[],
  cobros: CobroLeido[],
  vinculos: Map<string, string>,
): Conciliacion<V> {
  const aprobados = cobros.filter((c) => c.estado === "approved" && c.montoCentavos > 0);
  const usados = new Set<string>();
  const pareadas: Conciliacion<V>["pareadas"] = [];
  const libres: V[] = [];

  for (const venta of ventas) {
    const mpId = vinculos.get(venta.id);
    const cobro = mpId ? aprobados.find((c) => c.mpId === mpId) : undefined;
    if (cobro) {
      usados.add(cobro.mpId);
      pareadas.push({ venta, cobro, porVinculo: true });
    } else libres.push(venta);
  }

  const ventasSinCobro: V[] = [];
  for (const venta of [...libres].sort((a, b) => a.cuando.getTime() - b.cuando.getTime())) {
    let mejor: CobroLeido | null = null;
    let distancia = Infinity;
    for (const c of aprobados) {
      if (usados.has(c.mpId) || c.montoCentavos !== venta.montoCentavos) continue;
      const d = Math.abs(c.fechaEn.getTime() - venta.cuando.getTime());
      if (d <= TOLERANCIA_DIA_MS && d < distancia) {
        mejor = c;
        distancia = d;
      }
    }
    if (mejor) {
      usados.add(mejor.mpId);
      pareadas.push({ venta, cobro: mejor, porVinculo: false });
    } else ventasSinCobro.push(venta);
  }

  return {
    pareadas: pareadas.sort((a, b) => b.venta.cuando.getTime() - a.venta.cuando.getTime()),
    cobrosSinVenta: aprobados
      .filter((c) => !usados.has(c.mpId))
      .sort((a, b) => b.fechaEn.getTime() - a.fechaEn.getTime()),
    ventasSinCobro: ventasSinCobro.reverse(),
  };
}

/**
 * Lo que se quedó Mercado Pago de un cobro (comisión y retenciones): lo que
 * pagó el cliente menos lo que se acreditó. Se calcula, no se guarda. Sin neto
 * es null —no se sabe—, nunca cero.
 */
export function comisionDelCobro(c: {
  montoCentavos: number;
  netoCentavos: number | null;
}): number | null {
  if (c.netoCentavos === null) return null;
  return Math.max(0, c.montoCentavos - c.netoCentavos);
}
