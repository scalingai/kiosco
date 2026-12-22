import "server-only";

import {
  and,
  desc,
  eq,
  gte,
  inArray,
  or,
  isNull,
  isNotNull,
  lt,
  sql,
  TransactionRollbackError,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import { clientes, cobrosMp, sucursales, ventas, ventasPagos } from "@/db/schema";
import {
  elegirTransferencia,
  leerPagoMp,
  nombreParaCliente,
  pesosDeMpACentavos,
  TOLERANCIA_ANTES_MS,
  comisionDelCobro,
  type CobroLeido,
} from "@/lib/conciliacion";
import {
  buscarPagosRecientes,
  buscarSalidasEntre,
  obtenerPago,
  reporteDeLiberaciones,
} from "@/lib/mercadopago";
import { salidasDelReporte } from "@/lib/reporte-liberaciones";
import { normalizarNombre } from "@/lib/nombres";
import { jornadaDe, limitesDeJornada } from "@/lib/periodo";
import { viaDelCobro, type ViaMp } from "@/lib/ventas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Una venta que espera una transferencia: pendiente y SIN orden de QR. */
export async function ventaQueEspera(ventaId: string) {
  if (!UUID.test(ventaId)) return null;
  const db = await getDb();
  const [fila] = await db
    .select({
      id: ventas.id,
      sucursalId: ventas.sucursalId,
      montoCentavos: ventas.montoCentavos,
      creadoEn: ventas.creadoEn,
      clienteId: ventas.clienteId,
      pendienteEn: ventas.pendienteEn,
      anuladoEn: ventas.anuladoEn,
      mpOrderId: ventas.mpOrderId,
    })
    .from(ventas)
    .where(eq(ventas.id, ventaId))
    .limit(1);
  return fila ?? null;
}

/**
 * Cuántas ventas esperan una transferencia del mismo monto desde ANTES que
 * ésta. Es su lugar en la fila: ver `elegirTransferencia()`.
 */
export async function lugarEnLaFila(venta: {
  id: string;
  montoCentavos: number;
  creadoEn: Date;
}): Promise<number> {
  const db = await getDb();
  const [fila] = await db
    .select({ cuantas: sql<string>`count(*)` })
    .from(ventas)
    .where(
      and(
        isNotNull(ventas.pendienteEn),
        isNull(ventas.anuladoEn),
        isNull(ventas.mpOrderId),
        eq(ventas.montoCentavos, venta.montoCentavos),
        lt(ventas.creadoEn, venta.creadoEn),
      ),
    );
  return Number(fila?.cuantas ?? 0);
}

/** De esos ids de Mercado Pago, cuáles ya tienen su venta. */
export async function cobrosYaUsados(mpIds: string[]): Promise<Set<string>> {
  if (!mpIds.length) return new Set();
  const db = await getDb();
  const filas = await db
    .select({ mpId: cobrosMp.mpId })
    .from(cobrosMp)
    .where(inArray(cobrosMp.mpId, mpIds));
  return new Set(filas.map((f) => f.mpId));
}

export type Confirmacion =
  | { cobrada: false }
  | {
      cobrada: true;
      cliente: { id: string; nombre: string; nuevo: boolean } | null;
    };

/**
 * Da por cobrada la venta con ese cobro, y la deja a nombre de quien pagó.
 *
 * Todo en una transacción: el cobro queda guardado (y no lo puede usar otra
 * venta: `mp_id` es único), la venta deja de estar pendiente, y el cliente
 * queda asociado. Si la venta ya no estaba esperando —la cancelaron mientras
 * llegaba la plata— no se toca nada.
 *
 * El cliente sale del DOCUMENTO que manda Mercado Pago, no del nombre:
 * - si ese documento ya es de un cliente, es él;
 * - si la venta ya tenía cliente elegido a mano y ese cliente no tenía
 *   documento, se le guarda (la próxima vez se lo reconoce solo);
 * - si no, se crea el perfil con el nombre que manda Mercado Pago.
 * Sin documento no se asocia a nadie: un nombre solo no identifica.
 */
export async function confirmarTransferencia(
  venta: { id: string; sucursalId: string | null; clienteId: string | null },
  cobro: CobroLeido,
): Promise<Confirmacion> {
  const db = await getDb();
  try {
    return await confirmarEn(db, venta, cobro);
  } catch (error) {
    // `tx.rollback()` se expresa tirando este error: no es una falla, es
    // "la venta ya no estaba esperando".
    if (error instanceof TransactionRollbackError) return { cobrada: false };
    throw error;
  }
}

async function confirmarEn(
  db: Awaited<ReturnType<typeof getDb>>,
  venta: { id: string; sucursalId: string | null; clienteId: string | null },
  cobro: CobroLeido,
): Promise<Confirmacion> {
  return db.transaction(async (tx) => {
    const [guardado] = await tx
      .insert(cobrosMp)
      .values({
        mpId: cobro.mpId,
        sucursalId: venta.sucursalId,
        fechaEn: cobro.fechaEn,
        montoCentavos: cobro.montoCentavos,
        netoCentavos: cobro.netoCentavos,
        tipo: cobro.tipo,
        medio: cobro.medio,
        estado: cobro.estado,
        pagadorNombre: cobro.pagadorNombre,
        pagadorDocumento: cobro.pagadorDocumento,
        descripcion: cobro.descripcion,
        referenciaExterna: cobro.referenciaExterna,
        ventaId: venta.id,
        conciliadoEn: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: cobrosMp.id });
    if (!guardado) return { cobrada: false } as const;

    const [cobrada] = await tx
      .update(ventas)
      .set({ pendienteEn: null })
      .where(
        and(
          eq(ventas.id, venta.id),
          isNotNull(ventas.pendienteEn),
          isNull(ventas.anuladoEn),
        ),
      )
      .returning({ id: ventas.id });
    if (!cobrada) {
      // Se deshace el insert del cobro: queda libre para otra venta.
      tx.rollback();
    }

    const documento = cobro.pagadorDocumento;
    if (!documento) return { cobrada: true, cliente: null } as const;

    let cliente: { id: string; nombre: string; nuevo: boolean } | null = null;
    const [conEseDocumento] = await tx
      .select({ id: clientes.id, nombre: clientes.nombre })
      .from(clientes)
      .where(eq(clientes.documento, documento))
      .limit(1);

    if (conEseDocumento) {
      cliente = { ...conEseDocumento, nuevo: false };
    } else if (venta.clienteId) {
      const [elegido] = await tx
        .update(clientes)
        .set({ documento })
        .where(and(eq(clientes.id, venta.clienteId), isNull(clientes.documento)))
        .returning({ id: clientes.id, nombre: clientes.nombre });
      cliente = elegido ? { ...elegido, nuevo: false } : null;
    } else {
      const libre = nombreParaCliente(cobro.pagadorNombre, documento, false);
      const [ocupado] = await tx
        .select({ id: clientes.id })
        .from(clientes)
        .where(eq(clientes.nombreNormalizado, normalizarNombre(libre)))
        .limit(1);
      const nombre = nombreParaCliente(cobro.pagadorNombre, documento, !!ocupado);
      const [creado] = await tx
        .insert(clientes)
        .values({
          nombre,
          nombreNormalizado: normalizarNombre(nombre),
          documento,
        })
        .onConflictDoNothing()
        .returning({ id: clientes.id, nombre: clientes.nombre });
      cliente = creado ? { ...creado, nuevo: true } : null;
    }

    // La venta queda a su nombre, salvo que ya tuviera otro elegido a mano:
    // lo que eligió una persona no lo pisa un dato de afuera.
    if (cliente && !venta.clienteId) {
      await tx
        .update(ventas)
        .set({ clienteId: cliente.id })
        .where(eq(ventas.id, venta.id));
    }
    return { cobrada: true, cliente } as const;
  });
}

/** La jornada del kiosco (corta a las 6) de un momento, sin depender del TZ del server. */
const diaArgentino = jornadaDe;

/**
 * Carga como venta un cobro de Mercado Pago que nadie anotó (el mostrador en
 * hora pico). Es una venta por total suelto: no dice qué se llevó, así que no
 * descuenta stock ni suma ganancia —como cualquier venta sin ítems—.
 *
 * No se confía en lo que manda la pantalla: el monto y la hora se le vuelven a
 * pedir a Mercado Pago con el id. Y `cobros_mp.mp_id` es único, así que el
 * mismo cobro no se puede cargar dos veces.
 */
export async function cargarVentaDeCobro(mpId: string): Promise<{ id: string }> {
  const { cobro, sucursalId } = await traerCobroAprobado(mpId);
  const db = await getDb();

  return db.transaction(async (tx) => {
    const [ya] = await tx
      .select({ id: cobrosMp.id, ventaId: cobrosMp.ventaId, ignoradoEn: cobrosMp.ignoradoEn })
      .from(cobrosMp)
      .where(eq(cobrosMp.mpId, mpId))
      .limit(1);
    if (ya?.ventaId) throw new Error("Ese cobro ya tiene su venta");
    if (ya?.ignoradoEn) throw new Error("Ese cobro está marcado «no era venta»: deshacelo primero");
    // Una fila sin venta ni marca (se marcó «no era venta» y se deshizo) se
    // reemplaza: no guarda nada que no esté en Mercado Pago.
    if (ya) await tx.delete(cobrosMp).where(eq(cobrosMp.id, ya.id));

    const [venta] = await tx
      .insert(ventas)
      .values({
        montoCentavos: cobro.montoCentavos,
        totalDeclarado: true,
        medio: "mercadopago",
        fecha: diaArgentino(cobro.fechaEn),
        creadoEn: cobro.fechaEn,
        sucursalId,
        nota: "Cargada desde Mercado Pago (no se anotó en el mostrador)",
      })
      .returning({ id: ventas.id });

    await tx.insert(ventasPagos).values({
      ventaId: venta.id,
      medio: "mercadopago",
      importeCentavos: cobro.montoCentavos,
    });

    await tx.insert(cobrosMp).values({
      mpId: cobro.mpId,
      sucursalId,
      fechaEn: cobro.fechaEn,
      montoCentavos: cobro.montoCentavos,
      netoCentavos: cobro.netoCentavos,
      tipo: cobro.tipo,
      medio: cobro.medio,
      estado: cobro.estado,
      pagadorNombre: cobro.pagadorNombre,
      pagadorDocumento: cobro.pagadorDocumento,
      descripcion: cobro.descripcion,
      referenciaExterna: cobro.referenciaExterna,
      ventaId: venta.id,
      conciliadoEn: new Date(),
    });

    return { id: venta.id };
  });
}

/**
 * «Ese cobro no era una venta»: plata de un socio, un pase de caja, un
 * reintegro. Queda guardado en `cobros_mp` sin venta y con `ignorado_en` y el
 * motivo: la conciliación deja de preguntarlo y la factura no lo toma. No se
 * borra nada; si fue un error, `volverACobroSinVenta` lo saca.
 */
export async function marcarCobroNoVenta(mpId: string, motivo: string): Promise<void> {
  const porque = motivo.trim();
  if (!porque) throw new Error("Decí qué era, así queda anotado");
  const { cobro, sucursalId } = await traerCobroAprobado(mpId);
  const db = await getDb();
  const [ya] = await db
    .select({ ventaId: cobrosMp.ventaId, ignoradoEn: cobrosMp.ignoradoEn })
    .from(cobrosMp)
    .where(eq(cobrosMp.mpId, mpId))
    .limit(1);
  if (ya?.ventaId) throw new Error("Ese cobro ya tiene su venta");
  if (ya) {
    await db.update(cobrosMp).set({ ignoradoEn: new Date(), motivo: porque }).where(eq(cobrosMp.mpId, mpId));
    return;
  }
  await db.insert(cobrosMp).values({
    mpId: cobro.mpId,
    sucursalId,
    fechaEn: cobro.fechaEn,
    montoCentavos: cobro.montoCentavos,
    netoCentavos: cobro.netoCentavos,
    tipo: cobro.tipo,
    medio: cobro.medio,
    estado: cobro.estado,
    pagadorNombre: cobro.pagadorNombre,
    pagadorDocumento: cobro.pagadorDocumento,
    descripcion: cobro.descripcion,
    referenciaExterna: cobro.referenciaExterna,
    ignoradoEn: new Date(),
    motivo: porque,
  });
}

/** Deshace `marcarCobroNoVenta`: el cobro vuelve a quedar sin venta. */
export async function volverACobroSinVenta(mpId: string): Promise<boolean> {
  const db = await getDb();
  const filas = await db
    .update(cobrosMp)
    .set({ ignoradoEn: null, motivo: null })
    .where(and(eq(cobrosMp.mpId, mpId), isNull(cobrosMp.ventaId)))
    .returning({ id: cobrosMp.id });
  return filas.length > 0;
}

/**
 * Un cobro pedido de nuevo a Mercado Pago por su id, en la cuenta que lo
 * tenga. No se confía en lo que diga quien llama: monto, hora y estado salen
 * de Mercado Pago. Tira si no existe o no está aprobado.
 */
export async function traerCobroAprobado(
  mpId: string,
): Promise<{ cobro: CobroLeido; sucursalId: string }> {
  if (!/^\d{1,20}$/.test(mpId)) throw new Error("Ese cobro no existe");
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));

  for (const s of conectadas) {
    let cobro: CobroLeido | null = null;
    try {
      cobro = leerPagoMp(await obtenerPago(s.id, mpId));
    } catch {
      cobro = null;
    }
    if (!cobro) continue;
    if (cobro.estado !== "approved" || cobro.montoCentavos <= 0) {
      throw new Error("Ese cobro no está aprobado");
    }
    return { cobro, sucursalId: s.id };
  }
  throw new Error("Mercado Pago no encuentra ese cobro");
}

/* ── Cobrar una transferencia que espera (mostrador y reloj del servidor) ── */

export type IntentoDeCobro =
  | { estado: "esperando" }
  | { estado: "cancelada" }
  | {
      estado: "cobrada";
      cobro: CobroLeido | null;
      cliente: { id: string; nombre: string; nuevo: boolean } | null;
    };

/**
 * ¿Llegó la transferencia de esta venta? Si aparece el cobro (monto exacto y
 * hora, `elegirTransferencia`), se confirma. La usa el mostrador mientras
 * espera y el reloj del servidor para las que quedaron esperando con la
 * pantalla cerrada: el criterio es UNO solo.
 */
export async function intentarCobrarTransferencia(ventaId: string): Promise<IntentoDeCobro> {
  const venta = await ventaQueEspera(ventaId);
  if (!venta || venta.anuladoEn) return { estado: "cancelada" };
  // Ya la cobró otra revisión (dos pestañas, un doble toque, el reloj).
  if (!venta.pendienteEn) return { estado: "cobrada", cobro: null, cliente: null };
  if (venta.mpOrderId) return { estado: "esperando" };
  if (!venta.sucursalId) {
    throw new Error("La venta no tiene sucursal: no sé en qué cuenta mirar.");
  }

  const crudos = await buscarPagosRecientes(
    venta.sucursalId,
    new Date(venta.creadoEn.getTime() - TOLERANCIA_ANTES_MS),
  );
  const pagos = crudos.map(leerPagoMp).filter((p): p is CobroLeido => p != null);
  const [usados, fila] = await Promise.all([
    cobrosYaUsados(pagos.map((p) => p.mpId)),
    lugarEnLaFila(venta),
  ]);
  const cobro = elegirTransferencia(venta, pagos, usados, fila);
  if (!cobro) return { estado: "esperando" };

  const confirmacion = await confirmarTransferencia(venta, cobro);
  if (!confirmacion.cobrada) return { estado: "esperando" };
  return { estado: "cobrada", cobro, cliente: confirmacion.cliente };
}

/**
 * Da por cobrada una venta que esperaba una transferencia, sin el cobro de
 * Mercado Pago a la vista. Es para el débito del posnet, que aparece en la
 * búsqueda de Mercado Pago hasta una hora después: el que atiende vio el
 * «aprobado» en la maquinita y no tiene sentido tener al cliente esperando.
 *
 * El cobro se pega después solo: la venta queda como Mercado Pago sin cobro
 * vinculado y el vigía la cruza por monto y hora cuando aparece.
 */
export async function darPorCobradaAMano(ventaId: string): Promise<boolean> {
  const venta = await ventaQueEspera(ventaId);
  if (!venta || venta.anuladoEn || !venta.pendienteEn || venta.mpOrderId) return false;
  const db = await getDb();
  const [hecha] = await db
    .update(ventas)
    .set({ pendienteEn: null })
    .where(and(eq(ventas.id, ventaId), isNotNull(ventas.pendienteEn), isNull(ventas.anuladoEn)))
    .returning({ id: ventas.id });
  return !!hecha;
}

/** Las ventas que esperan una transferencia (sin orden de QR) desde `desde`. */
export async function ventasEsperandoTransferencia(desde: Date) {
  const db = await getDb();
  return db
    .select({ id: ventas.id, montoCentavos: ventas.montoCentavos, creadoEn: ventas.creadoEn })
    .from(ventas)
    .where(
      and(
        isNotNull(ventas.pendienteEn),
        isNull(ventas.anuladoEn),
        isNull(ventas.mpOrderId),
        gte(ventas.creadoEn, desde),
      ),
    )
    .orderBy(ventas.creadoEn);
}

/* ── Asociar a mano (el asistente, después de validar) ───────────────────── */

/**
 * Une un cobro de Mercado Pago con una venta que ya existe y no tiene cobro:
 * la que quedó esperando, o la que se cargó como Mercado Pago/banco sin que
 * el cobro se cruzara solo. Lo usa el asistente después de mirar la
 * conciliación del día y validarlo.
 *
 * Qué se exige, para que no sea adivinar:
 * - el cobro se le vuelve a pedir a Mercado Pago y tiene que estar aprobado;
 * - no puede estar ya usado por otra venta (`cobros_mp.mp_id` es único);
 * - el monto tiene que ser EXACTO: el total, si la venta espera, o lo cobrado
 *   por Mercado Pago + banco, si ya está cargada;
 * - una venta en efectivo NO se pasa por acá: cambiarle el medio es corregir
 *   la venta (cargar la buena y anular la vieja), y eso lo decide una persona.
 */
export async function asociarCobroConVenta(
  mpId: string,
  ventaId: string,
): Promise<{ cliente: { id: string; nombre: string; nuevo: boolean } | null }> {
  if (!UUID.test(ventaId)) throw new Error("Esa venta no existe");
  const { cobro } = await traerCobroAprobado(mpId);
  const venta = await ventaQueEspera(ventaId);
  if (!venta || venta.anuladoEn) throw new Error("Esa venta no existe o está anulada");

  const db = await getDb();
  const previas = await db
    .select({ id: cobrosMp.id, mpId: cobrosMp.mpId, ventaId: cobrosMp.ventaId, ignoradoEn: cobrosMp.ignoradoEn })
    .from(cobrosMp)
    .where(or(eq(cobrosMp.mpId, mpId), eq(cobrosMp.ventaId, ventaId)));
  for (const ya of previas) {
    if (ya.ventaId === ventaId) throw new Error("Esa venta ya tiene su cobro");
    if (ya.ventaId) throw new Error("Ese cobro ya tiene su venta");
    if (ya.ignoradoEn) throw new Error("Ese cobro está marcado «no era venta»: deshacelo primero");
  }
  // Una fila del cobro sin venta ni marca (se marcó «no era venta» y se
  // deshizo) no guarda nada que no esté en Mercado Pago: se reemplaza.
  const sueltas = previas.filter((p) => !p.ventaId && !p.ignoradoEn).map((p) => p.id);
  if (sueltas.length) await db.delete(cobrosMp).where(inArray(cobrosMp.id, sueltas));

  if (venta.pendienteEn) {
    if (venta.montoCentavos !== cobro.montoCentavos) {
      throw new Error("El monto del cobro no es el de la venta");
    }
    const r = await confirmarTransferencia(venta, cobro);
    if (!r.cobrada) throw new Error("La venta dejó de esperar mientras la asociaba");
    return { cliente: r.cliente };
  }

  const pagos = await db
    .select({ medio: ventasPagos.medio, importe: ventasPagos.importeCentavos })
    .from(ventasPagos)
    .where(eq(ventasPagos.ventaId, ventaId));
  // Una venta cobrada con UN solo medio no tiene filas en `ventas_pagos`: su
  // medio es `ventas.medio` por el total (la misma regla que `listarVentas`).
  const [cabecera] = await db
    .select({ medio: ventas.medio, monto: ventas.montoCentavos })
    .from(ventas)
    .where(eq(ventas.id, ventaId));
  const repartido = pagos.length ? pagos : [{ medio: cabecera.medio, importe: cabecera.monto }];
  const porMp = repartido
    .filter((p) => p.medio === "mercadopago" || p.medio === "banco")
    .reduce((t, p) => t + p.importe, 0);
  if (porMp === 0) {
    throw new Error(
      "Esa venta está en efectivo: para pasarla a transferencia hay que corregir la venta",
    );
  }
  if (porMp !== cobro.montoCentavos) {
    throw new Error("El monto del cobro no es lo que la venta cobró por Mercado Pago o banco");
  }

  await db.insert(cobrosMp).values({
    mpId: cobro.mpId,
    sucursalId: venta.sucursalId,
    fechaEn: cobro.fechaEn,
    montoCentavos: cobro.montoCentavos,
    netoCentavos: cobro.netoCentavos,
    tipo: cobro.tipo,
    medio: cobro.medio,
    estado: cobro.estado,
    pagadorNombre: cobro.pagadorNombre,
    pagadorDocumento: cobro.pagadorDocumento,
    descripcion: cobro.descripcion,
    referenciaExterna: cobro.referenciaExterna,
    ventaId: venta.id,
    conciliadoEn: new Date(),
  });
  return { cliente: null };
}

/**
 * Los campos de un pago de Mercado Pago que dicen de qué lado está la cuenta,
 * para que el asistente distinga un cobro de una salida (08/12: una
 * transferencia a un proveedor aparecía como cobro). Sin datos de la
 * persona: sólo tipos y si cada id es o no el de la cuenta.
 */
export async function verPagoMp(mpId: string) {
  if (!/^\d{1,20}$/.test(mpId)) throw new Error("Ese pago no existe");
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id, cuenta: sucursales.mpUserId })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));
  for (const s of conectadas) {
    let p: Record<string, unknown>;
    try {
      p = (await obtenerPago(s.id, mpId)) as Record<string, unknown>;
    } catch {
      continue;
    }
    const cuenta = s.cuenta ? String(s.cuenta) : null;
    const payer = (p.payer ?? {}) as Record<string, unknown>;
    const collector = (p.collector ?? {}) as Record<string, unknown>;
    const poi = (p.point_of_interaction ?? {}) as Record<string, unknown>;
    const es = (v: unknown) => (v == null || !cuenta ? null : String(v) === cuenta);
    return {
      operation_type: p.operation_type ?? null,
      payment_type_id: p.payment_type_id ?? null,
      payment_method_id: p.payment_method_id ?? null,
      status: p.status ?? null,
      monto: p.transaction_amount ?? null,
      descripcion: p.description ?? null,
      poi_type: poi.type ?? null,
      poi_sub_type: poi.sub_type ?? null,
      payer_type: payer.type ?? null,
      payer_es_la_cuenta: es(payer.id),
      collector_id_es_la_cuenta: es(p.collector_id),
      collector_es_la_cuenta: es(collector.id),
      hay_collector_id: p.collector_id != null,
      hay_payer_id: payer.id != null,
    };
  }
  throw new Error("Mercado Pago no encuentra ese pago");
}

export type ComisionPorVia = {
  via: ViaMp;
  cantidad: number;
  brutoCentavos: number;
  comisionCentavos: number;
  /** comisión sobre lo cobrado, en porcentaje; null si no hay ningún neto */
  porcentaje: number | null;
  /** cobros donde Mercado Pago no informó el neto: no entran en la cuenta */
  sinNeto: number;
};

/**
 * Cuánto se quedó Mercado Pago entre dos jornadas (`hasta` incluida), por vía:
 * transferencia, QR, débito y crédito del posnet. Sólo mira los cobros ya
 * guardados y aprobados que son ventas (los «no es venta» quedan afuera).
 */
export async function comisionesDelPeriodo(entrada: {
  desde: string;
  hasta?: string;
}): Promise<{
  porVia: ComisionPorVia[];
  brutoCentavos: number;
  comisionCentavos: number;
  ultimos: {
    mpId: string;
    cuando: Date;
    via: ViaMp;
    medio: string | null;
    montoCentavos: number;
    comisionCentavos: number;
    porcentaje: number;
  }[];
}> {
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  const hasta = entrada.hasta ?? entrada.desde;
  if (!dia.test(entrada.desde) || !dia.test(hasta)) {
    throw new Error("Las fechas van AAAA-MM-DD");
  }
  const db = await getDb();
  const filas = await db
    .select({
      mpId: cobrosMp.mpId,
      cuando: cobrosMp.fechaEn,
      tipo: cobrosMp.tipo,
      medio: cobrosMp.medio,
      referenciaExterna: cobrosMp.referenciaExterna,
      montoCentavos: cobrosMp.montoCentavos,
      netoCentavos: cobrosMp.netoCentavos,
    })
    .from(cobrosMp)
    .where(
      and(
        gte(cobrosMp.fechaEn, limitesDeJornada(entrada.desde).desde),
        lt(cobrosMp.fechaEn, limitesDeJornada(hasta).hasta),
        eq(cobrosMp.estado, "approved"),
        isNull(cobrosMp.ignoradoEn),
      ),
    )
    .orderBy(desc(cobrosMp.fechaEn));

  const porVia = new Map<ViaMp, ComisionPorVia & { conNetoCentavos: number }>();
  const ultimos = [];
  for (const f of filas) {
    const via = viaDelCobro(f);
    const comision = comisionDelCobro(f);
    const v = porVia.get(via) ?? {
      via,
      cantidad: 0,
      brutoCentavos: 0,
      comisionCentavos: 0,
      porcentaje: null,
      sinNeto: 0,
      conNetoCentavos: 0,
    };
    v.cantidad += 1;
    v.brutoCentavos += f.montoCentavos;
    if (comision === null) v.sinNeto += 1;
    else {
      v.comisionCentavos += comision;
      v.conNetoCentavos += f.montoCentavos;
    }
    porVia.set(via, v);
    if (comision && ultimos.length < 30) {
      ultimos.push({
        mpId: f.mpId,
        cuando: f.cuando,
        via,
        medio: f.medio,
        montoCentavos: f.montoCentavos,
        comisionCentavos: comision,
        porcentaje: Math.round((comision / f.montoCentavos) * 10000) / 100,
      });
    }
  }
  const vias = [...porVia.values()].map(({ conNetoCentavos, ...v }) => ({
    ...v,
    porcentaje:
      conNetoCentavos > 0
        ? Math.round((v.comisionCentavos / conNetoCentavos) * 10000) / 100
        : null,
  }));
  return {
    porVia: vias,
    brutoCentavos: vias.reduce((t, v) => t + v.brutoCentavos, 0),
    comisionCentavos: vias.reduce((t, v) => t + v.comisionCentavos, 0),
    ultimos,
  };
}

export type PagoHecho = {
  mpId: string;
  cuando: string;
  montoCentavos: number | null;
  estado: string | null;
  descripcion: string | null;
  /** A quién: el titular de la cuenta destino, si Mercado Pago lo manda. */
  destinatario: string | null;
  tipo: string | null;
  medio: string | null;
  /**
   * «pagos» = `/v1/payments/search`; «movimientos» = reporte de liberaciones
   * (transferencias a bancos); «aviso» = fila sin plata que explica por qué
   * faltan los movimientos (reporte pedido, generándose o con error).
   */
  origen: "pagos" | "movimientos" | "aviso";
};

export type MovimientoDeCuenta = {
  id: string;
  cuando: string;
  montoCentavos: number | null;
  tipo: string;
  descripcion: string | null;
  destinatario: string | null;
  estado: string | null;
};

function rangoDeDias(entrada: { desde?: string; hasta?: string }) {
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  const hoy = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const desde = entrada.desde ?? hoy;
  const hasta = entrada.hasta ?? desde;
  if (!dia.test(desde) || !dia.test(hasta)) throw new Error("Las fechas van AAAA-MM-DD");
  const inicio = new Date(`${desde}T00:00:00-03:00`);
  const fin = new Date(new Date(`${hasta}T00:00:00-03:00`).getTime() + 86_400_000);
  if (fin.getTime() - inicio.getTime() > 31 * 86_400_000) {
    throw new Error("Como mucho 31 días por consulta");
  }
  return { inicio, fin };
}

/**
 * Salidas de plata de la cuenta que `/v1/payments/search` no muestra, sobre
 * todo transferencias a una cuenta de BANCO (CBU), leídas del reporte de
 * liberaciones de Mercado Pago (asíncrono: ver `reporteDeLiberaciones`).
 * Si el reporte todavía no está o falla, no tira: devuelve `aviso`.
 */
export async function movimientosDeCuenta(
  entrada: { desde?: string; hasta?: string } = {},
): Promise<{ movimientos: MovimientoDeCuenta[]; aviso: string | null }> {
  const { inicio, fin } = rangoDeDias(entrada);
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));
  const movimientos: MovimientoDeCuenta[] = [];
  const avisos: string[] = [];
  for (const s of conectadas) {
    try {
      const ya = new Set<string>();
      for (const c of await buscarSalidasEntre(s.id, inicio, fin)) {
        const id = (c as { id?: unknown }).id;
        if (id !== undefined) ya.add(String(id));
      }
      const reporte = await reporteDeLiberaciones(s.id, inicio, fin);
      if (reporte.estado === "listo") {
        movimientos.push(...salidasDelReporte(reporte.csv, inicio, fin, ya));
      } else avisos.push(reporte.aviso);
    } catch (e) {
      avisos.push(`No pude leer las transferencias a bancos: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  movimientos.sort((a, b) => b.cuando.localeCompare(a.cuando));
  return { movimientos, aviso: avisos.length ? avisos.join(" · ") : null };
}

/**
 * Lo que la cuenta de Mercado Pago del kiosco PAGÓ entre dos días (hora
 * Argentina, `hasta` incluido): transferencias a proveedores, a la familia,
 * etc. El reverso de los cobros. Sólo lee: no carga ninguna compra.
 */
export async function pagosHechos(
  entrada: { desde?: string; hasta?: string } = {},
): Promise<PagoHecho[]> {
  const { inicio, fin } = rangoDeDias(entrada);
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));
  const salida: PagoHecho[] = [];
  for (const s of conectadas) {
    const crudos = await buscarSalidasEntre(s.id, inicio, fin);
    for (const c of crudos) {
      const p = c as Record<string, unknown>;
      const poi = (p.point_of_interaction ?? {}) as Record<string, unknown>;
      const datos = (poi.transaction_data ?? {}) as Record<string, unknown>;
      const banco = (datos.bank_info ?? {}) as Record<string, unknown>;
      const destino = (banco.collector ?? {}) as Record<string, unknown>;
      const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      salida.push({
        mpId: String(p.id),
        cuando: texto(p.date_approved) ?? texto(p.date_created) ?? "",
        montoCentavos: pesosDeMpACentavos(p.transaction_amount),
        estado: texto(p.status),
        descripcion: texto(p.description),
        destinatario: texto(destino.account_holder_name),
        tipo: texto(p.operation_type),
        medio: texto(p.payment_method_id),
        origen: "pagos",
      });
    }
  }
  // Transferencias a bancos (no están en /v1/payments). Si falla, lo de
  // siempre más una fila `aviso` que dice por qué faltan.
  try {
    const extra = await movimientosDeCuenta(entrada);
    for (const m of extra.movimientos) {
      salida.push({
        mpId: m.id,
        cuando: m.cuando,
        montoCentavos: m.montoCentavos,
        estado: m.estado,
        descripcion: m.descripcion,
        destinatario: m.destinatario,
        tipo: m.tipo,
        medio: null,
        origen: "movimientos",
      });
    }
    if (extra.aviso) salida.push(filaDeAviso(extra.aviso, inicio));
  } catch (e) {
    salida.push(filaDeAviso(e instanceof Error ? e.message : "error", inicio));
  }
  return salida.sort((a, b) => b.cuando.localeCompare(a.cuando));
}

function filaDeAviso(texto: string, inicio: Date): PagoHecho {
  return {
    mpId: "aviso",
    cuando: inicio.toISOString(),
    montoCentavos: null,
    estado: null,
    descripcion: texto,
    destinatario: null,
    tipo: null,
    medio: null,
    origen: "aviso",
  };
}
