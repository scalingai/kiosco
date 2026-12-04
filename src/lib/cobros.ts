import "server-only";

import {
  and,
  eq,
  inArray,
  isNull,
  isNotNull,
  lt,
  sql,
  TransactionRollbackError,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import { clientes, cobrosMp, sucursales, ventas, ventasPagos } from "@/db/schema";
import { leerPagoMp, nombreParaCliente, type CobroLeido } from "@/lib/conciliacion";
import { obtenerPago } from "@/lib/mercadopago";
import { normalizarNombre } from "@/lib/nombres";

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

/** El día argentino (YYYY-MM-DD) de un momento, sin depender del TZ del server. */
function diaArgentino(momento: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(momento);
}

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
  if (!/^\d{1,20}$/.test(mpId)) throw new Error("Ese cobro no existe");
  const db = await getDb();
  const conectadas = await db
    .select({ id: sucursales.id })
    .from(sucursales)
    .where(isNotNull(sucursales.mpAccessToken));

  let cobro: CobroLeido | null = null;
  let sucursalId: string | null = null;
  for (const s of conectadas) {
    try {
      cobro = leerPagoMp(await obtenerPago(s.id, mpId));
    } catch {
      cobro = null;
    }
    if (cobro) {
      sucursalId = s.id;
      break;
    }
  }
  if (!cobro) throw new Error("Mercado Pago no encuentra ese cobro");
  if (cobro.estado !== "approved" || cobro.montoCentavos <= 0) {
    throw new Error("Ese cobro no está aprobado");
  }

  return db.transaction(async (tx) => {
    const [ya] = await tx
      .select({ id: cobrosMp.id })
      .from(cobrosMp)
      .where(eq(cobrosMp.mpId, mpId))
      .limit(1);
    if (ya) throw new Error("Ese cobro ya tiene su venta");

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
