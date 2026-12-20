/**
 * Qué de la conciliación del día necesita a una persona y hay que avisarle al
 * asistente. Parte pura (sin base, sin red): decide qué es NUEVO y arma el
 * texto. El vigía (`vigia-cobros.ts`) la usa cada ~5 minutos.
 */
import { formatearCentavos } from "./plata.ts";

/** Una venta de `resumenConciliacion`, en lo que hace falta acá. */
export type VentaDelResumen = {
  id: string;
  cuando: Date | string;
  totalCentavos: number;
  pendiente?: boolean;
  detalle?: string | null;
};

/** Un cobro de `resumenConciliacion`, en lo que hace falta acá. */
export type CobroDelResumen = {
  mpId: string;
  cuando: Date | string;
  montoCentavos: number;
  tipo?: string;
  esQr?: boolean;
};

export type ResumenParaAvisar = {
  cruzadasSinVinculo: { venta: VentaDelResumen; cobro: CobroDelResumen }[];
  cobrosSinVenta: (CobroDelResumen & { posibleEnEfectivo: VentaDelResumen | null })[];
  ventasSinCobro: VentaDelResumen[];
};

/** Una venta cargada como MP/banco sin cobro tiene que esperar esto antes de avisar. */
export const ESPERA_VENTA_SIN_COBRO_MS = 30 * 60_000;

/** Un cobro recién entrado se espera esto: a veces la venta se carga un rato después. */
export const ESPERA_COBRO_SIN_VENTA_MS = 10 * 60_000;

export type ItemNuevo = { clave: string; linea: string };

function hora(cuando: Date | string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(cuando));
}

/** Recorta el detalle de una venta para que la línea siga siendo corta. */
function corto(texto: string | null | undefined): string {
  const t = (texto ?? "").replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

/**
 * Lo que hay que resolver y todavía no se avisó. `avisados` guarda las claves
 * ya mandadas (`cobro:<mpId>`, `venta:<id>`, `cruzada:<mpId>`); esta función
 * NO lo modifica: quien manda el mensaje las anota recién cuando llegó.
 * Sin nombres de pagadores: sólo tipo, monto, hora y ids.
 */
export function itemsNuevosDeConciliacion(
  resumen: ResumenParaAvisar,
  avisados: ReadonlySet<string>,
  ahora: Date,
): ItemNuevo[] {
  const items: ItemNuevo[] = [];

  for (const c of resumen.cobrosSinVenta) {
    const clave = `cobro:${c.mpId}`;
    if (avisados.has(clave)) continue;
    if (ahora.getTime() - new Date(c.cuando).getTime() < ESPERA_COBRO_SIN_VENTA_MS) continue;
    let linea = `Cobro sin venta ${formatearCentavos(c.montoCentavos)} ${hora(c.cuando)} (mpId ${c.mpId}${c.esQr ? ", QR" : ""})`;
    if (c.posibleEnEfectivo) {
      const v = c.posibleEnEfectivo;
      const det = corto(v.detalle);
      linea += ` · posible venta en efectivo ${v.id} ${formatearCentavos(v.totalCentavos)} ${hora(v.cuando)}${det ? ` «${det}»` : ""}`;
    }
    items.push({ clave, linea });
  }

  for (const v of resumen.ventasSinCobro) {
    const clave = `venta:${v.id}`;
    if (avisados.has(clave) || v.pendiente) continue;
    if (ahora.getTime() - new Date(v.cuando).getTime() < ESPERA_VENTA_SIN_COBRO_MS) continue;
    const det = corto(v.detalle);
    items.push({
      clave,
      linea: `Venta MP sin cobro ${formatearCentavos(v.totalCentavos)} ${hora(v.cuando)} (ventaId ${v.id})${det ? ` «${det}»` : ""}`,
    });
  }

  for (const p of resumen.cruzadasSinVinculo) {
    const clave = `cruzada:${p.cobro.mpId}`;
    if (avisados.has(clave)) continue;
    items.push({
      clave,
      linea: `Cruzada sin vincular ${formatearCentavos(p.cobro.montoCentavos)} ${hora(p.cobro.cuando)} (mpId ${p.cobro.mpId} ↔ ventaId ${p.venta.id})`,
    });
  }

  return items;
}

/** El mensaje al asistente: una línea de encabezado y un ítem por línea. */
export function textoDeAviso(items: ItemNuevo[]): string {
  return `[Conciliación] ${items.length} para revisar:\n${items.map((i) => `- ${i.linea}`).join("\n")}`;
}
