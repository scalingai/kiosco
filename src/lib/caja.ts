import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { jornadaDe, limitesDeJornada } from "@/lib/periodo";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { getDb, type DB } from "@/db/client";
import {
  clientes,
  cobrosMp,
  compras,
  comprasItems,
  comprasPagos,
  consignacionMovimientos,
  gastos,
  movimientos,
  pasesDeCaja,
  productos,
  proveedores,
  socios,
  sucursales,
  ventas,
  ventasItems,
  ventasPagos,
} from "@/db/schema";
import { totalDelCarrito } from "@/lib/carrito";
import { consultarOrden, estaPagada } from "@/lib/mercadopago";
import { buscarOCrearClienteConTelefono } from "@/lib/consultas";
import {
  costoDeReferencia,
  esGastoOperativo,
  repartirPago,
  restarPorMedio,
  sumarPorMedio,
  sumarRenglones,
  type CategoriaGasto,
  type CompraAGuardar,
  type GastoAGuardar,
  type MedioPago,
  type RepartoPorMedio,
  type PorMedio,
  type Unidad,
  type VentaAGuardar,
} from "@/lib/negocio";
import { normalizarNombre } from "@/lib/nombres";
import { buscarOCrearProductoCon, costosPorTanda } from "@/lib/stock";

/** Mismo motivo que en consultas.ts: un id que no es UUID es "no existe", no un 500. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Una fecha que Postgres no entienda tiene que frenar acá, no en la base. */
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function validarFecha(fecha: string, campo = "La fecha"): string {
  if (!FECHA.test(fecha)) throw new Error(`${campo} no es válida.`);
  return fecha;
}

type Ejecutor = Pick<DB, "select" | "insert" | "update">;

/* ── Proveedores ──────────────────────────────────────────────────────────── */

/**
 * Igual que con los clientes: se busca por nombre normalizado y se crea si no
 * está. El índice único evita que dos cargas al mismo tiempo lo dupliquen.
 */
async function buscarOCrearProveedorCon(db: Ejecutor, nombre: string) {
  const limpio = nombre.trim();
  if (!limpio) throw new Error("El nombre del proveedor no puede estar vacío");
  const normalizado = normalizarNombre(limpio);

  const [existente] = await db
    .select()
    .from(proveedores)
    .where(eq(proveedores.nombreNormalizado, normalizado))
    .limit(1);
  if (existente) return existente;

  const [creado] = await db
    .insert(proveedores)
    .values({ nombre: limpio, nombreNormalizado: normalizado })
    .onConflictDoNothing({ target: proveedores.nombreNormalizado })
    .returning();
  if (creado) return creado;

  const [ganadorDeLaCarrera] = await db
    .select()
    .from(proveedores)
    .where(eq(proveedores.nombreNormalizado, normalizado))
    .limit(1);
  return ganadorDeLaCarrera;
}

export async function buscarOCrearProveedor(nombre: string) {
  const db = await getDb();
  return buscarOCrearProveedorCon(db, nombre);
}

export async function listarProveedores() {
  const db = await getDb();
  return db
    .select({ id: proveedores.id, nombre: proveedores.nombre })
    .from(proveedores)
    .where(isNull(proveedores.archivadoEn))
    .orderBy(asc(proveedores.nombre));
}

/* ── Escrituras ───────────────────────────────────────────────────────────── */

/**
 * La venta y su carrito entran juntos o no entra ninguno: media venta cargada
 * es un total que después nadie puede explicar. Misma regla que en compras.
 */
export async function registrarVenta(entrada: VentaAGuardar) {
  const db = await getDb();

  /*
   * El costo que se congela es el de la TANDA de donde sale lo vendido
   * (`src/lib/tandas.ts`), no el de la última compra que manda el mostrador:
   * si quedaban latas de la compra vieja, se venden a ese costo. Se lee antes
   * de abrir la transacción, con el stock que todavía no descuenta esta venta.
   * Donde la cuenta no sabe (nunca se contó ni se compró), queda el del
   * mostrador.
   */
  const pedidos = (entrada.items ?? []).filter((i) => i.cantidad > 0);
  const porTanda = await costosPorTanda(
    pedidos.map((i) => ({ productoId: i.productoId, cantidad: Math.max(1, Math.round(i.cantidad)) })),
  );

  return db.transaction(async (tx) => {
    const carrito = pedidos.map((i, n) => ({
      ...i,
      costoUnitarioCentavos: porTanda[n] ?? i.costoUnitarioCentavos,
    }));

    /*
     * El total lo declara quien lo teclea; si no, lo dice el carrito. La
     * distinción se guarda porque cambia qué significa el número: un total
     * declarado es un dato, uno calculado es una consecuencia de los renglones.
     */
    const totalDeclarado = entrada.montoCentavos != null;
    const montoCentavos = totalDeclarado
      ? entrada.montoCentavos!
      : totalDelCarrito(carrito);

    if (montoCentavos <= 0) {
      throw new Error("La venta tiene que tener un monto mayor a cero");
    }

    /*
     * A nombre de quién. Si se eligió uno que ya existe viene el id; si es
     * alguien nuevo, se crea con su teléfono. Es opcional: la enorme mayoría
     * de las ventas del mostrador no tienen nombre y así tiene que seguir.
     */
    let clienteId = entrada.clienteId ?? null;
    if (clienteId && !UUID.test(clienteId)) throw new Error("Cliente inválido");
    if (!clienteId && entrada.nombreCliente?.trim()) {
      const cliente = await buscarOCrearClienteConTelefono(
        tx,
        entrada.nombreCliente,
        entrada.telefonoCliente,
      );
      clienteId = cliente?.id ?? null;
    }

    const [fila] = await tx
      .insert(ventas)
      .values({
        montoCentavos,
        totalDeclarado,
        clienteId,
        sucursalId: entrada.sucursalId ?? null,
        // Esperando el QR: la venta queda anotada pero NO toca la caja hasta
        // que Mercado Pago avise que pagaron. Misma regla que una compra
        // impaga — la plata todavía no se movió.
        pendienteEn: entrada.pendiente ? new Date() : null,
        nota: entrada.nota?.trim() || null,
        fecha: validarFecha(entrada.fecha),
        medio: entrada.medio,
      })
      .returning();

    if (carrito.length) {
      await tx.insert(ventasItems).values(
        carrito.map((renglon, posicion) => ({
          ventaId: fila.id,
          productoId: renglon.productoId,
          descripcion: renglon.descripcion.trim() || null,
          cantidad: Math.max(1, Math.round(renglon.cantidad)),
          precioUnitarioCentavos: renglon.precioUnitarioCentavos,
          costoUnitarioCentavos: renglon.costoUnitarioCentavos,
          posicion,
        })),
      );
    }

    // Igual que en las compras: la suma del reparto tiene que dar el total, o
    // la caja del día dice que entró por un lado plata que entró por otro.
    if (entrada.pagos?.length) {
      const reparto = repartirPago(entrada.pagos, montoCentavos);
      if (reparto) {
        await tx.insert(ventasPagos).values(
          reparto.map((pago) => ({
            ventaId: fila.id,
            medio: pago.medio,
            importeCentavos: pago.importeCentavos,
          })),
        );
      }
    }

    return fila;
  });
}

/** Guarda en la venta la orden de Mercado Pago que está esperando cobrar. */
export async function anotarOrdenDeQr(ventaId: string, ordenId: string) {
  if (!UUID.test(ventaId)) return;
  const db = await getDb();
  await db
    .update(ventas)
    .set({ mpOrderId: ordenId })
    .where(eq(ventas.id, ventaId));
}

/**
 * Da por cobrada la venta que estaba esperando ese QR.
 *
 * NO alcanza con que nos avisen: antes de tocar nada se le pregunta a Mercado
 * Pago, con el token de esa sucursal, cómo quedó la orden. El aviso sólo dice
 * "andá a mirar"; lo que se cree es lo que contesta la API. Marcar una venta
 * como cobrada es decir que entró plata, y eso no se hace por un mensaje que
 * llegó de afuera.
 *
 * Es idempotente a propósito: Mercado Pago reintenta los avisos, y confirmar
 * dos veces la misma venta tiene que ser igual que confirmarla una.
 */
export async function confirmarCobroQr(ordenId: string): Promise<boolean> {
  const db = await getDb();

  const [venta] = await db
    .select({
      id: ventas.id,
      pendienteEn: ventas.pendienteEn,
      sucursalId: ventas.sucursalId,
    })
    .from(ventas)
    .where(and(eq(ventas.mpOrderId, ordenId), isNull(ventas.anuladoEn)))
    .limit(1);

  if (!venta) return false;
  // Ya estaba cobrada: el reintento no tiene nada que hacer.
  if (!venta.pendienteEn) return true;
  if (!venta.sucursalId) return false;

  const [sucursal] = await db
    .select()
    .from(sucursales)
    .where(eq(sucursales.id, venta.sucursalId))
    .limit(1);
  if (!sucursal) return false;

  const estado = await consultarOrden(sucursal, ordenId);
  if (!estado || !estaPagada(estado.estado, estado.detalle)) return false;

  await db
    .update(ventas)
    .set({ pendienteEn: null })
    .where(eq(ventas.id, venta.id));
  return true;
}

export async function registrarGasto(entrada: GastoAGuardar) {
  if (entrada.montoCentavos <= 0) {
    throw new Error("El gasto tiene que tener un monto mayor a cero");
  }
  const db = await getDb();
  const [fila] = await db
    .insert(gastos)
    .values({
      categoria: entrada.categoria,
      montoCentavos: entrada.montoCentavos,
      descripcion: entrada.descripcion?.trim() || null,
      fecha: validarFecha(entrada.fecha),
      medio: entrada.medio,
      socioId: entrada.socioId || null,
    })
    .returning();
  return fila;
}

/**
 * La compra y sus renglones entran juntas o no entra ninguna: media compra
 * cargada es un número que después nadie puede explicar.
 */
export async function registrarCompra(entrada: CompraAGuardar) {
  if (entrada.socioId && !UUID.test(entrada.socioId)) throw new Error("Ese socio no existe");
  const db = await getDb();

  return db.transaction(async (tx) => {
    // Misma regla que en el fiado: cuenta el renglón con nombre o con importe.
    const lista = (entrada.items ?? []).filter(
      (i) => i.descripcion?.trim() || i.importeCentavos != null,
    );

    /*
     * El descuento de toda la factura se resta del total: `monto_centavos` es
     * lo que salió de la caja, no lo que decía la lista de precios. Si el total
     * lo declaró la factura ya viene neto y no se le resta nada.
     */
    const descuentoPedido = Math.max(0, entrada.descuentoCentavos ?? 0);
    const totalDeclarado = entrada.montoCentavos != null;
    const montoCentavos = totalDeclarado
      ? entrada.montoCentavos!
      : Math.max(0, sumarRenglones(lista) - descuentoPedido);

    if (montoCentavos < 0) throw new Error("El monto no puede ser negativo");
    if (montoCentavos === 0 && !lista.length) {
      throw new Error("La compra no tiene ni monto ni renglones");
    }

    let proveedorId = entrada.proveedorId;
    if (proveedorId && !UUID.test(proveedorId)) {
      throw new Error("Proveedor inválido");
    }
    if (!proveedorId) {
      if (!entrada.nombreProveedor) throw new Error("Falta el proveedor");
      const proveedor = await buscarOCrearProveedorCon(
        tx,
        entrada.nombreProveedor,
      );
      proveedorId = proveedor.id;
    }

    const [fila] = await tx
      .insert(compras)
      .values({
        proveedorId,
        montoCentavos,
        totalDeclarado,
        fecha: validarFecha(entrada.fecha),
        pagadoEn: entrada.pagadoEn
          ? validarFecha(entrada.pagadoEn, "La fecha de pago")
          : null,
        // El medio va atado al pago: una compra a cuenta todavía no se pagó
        // con nada, y guardarle un medio seria inventar por dónde salió.
        medio: entrada.pagadoEn ? (entrada.medio ?? "efectivo") : null,
        comprobante: entrada.comprobante?.trim() || null,
        nota: entrada.nota?.trim() || null,
        descuentoCentavos: descuentoPedido || null,
        descuentoNota: entrada.descuentoNota?.trim() || null,
        enBlanco: entrada.enBlanco,
        // La pagó un socio de su bolsillo: es mercadería del negocio, pero
        // no salió de ninguna caja (cuenta como su aporte en Inversión).
        socioId: entrada.pagadoEn && entrada.socioId ? entrada.socioId : null,
      })
      .returning();

    /*
     * El reparto entre medios. Se valida contra el total REAL de la compra
     * (el declarado o la suma de renglones), no contra lo que diga el
     * formulario: si no dan lo mismo, la caja del día deja de cerrar.
     */
    if (entrada.pagadoEn && entrada.pagos?.length && !entrada.socioId) {
      const reparto = repartirPago(entrada.pagos, montoCentavos);
      if (reparto) {
        await tx.insert(comprasPagos).values(
          reparto.map((pago) => ({
            compraId: fila.id,
            medio: pago.medio,
            importeCentavos: pago.importeCentavos,
          })),
        );
      }
    }

    if (lista.length) {
      // Cada renglón con nombre engancha con su producto del catálogo, y lo
      // crea si es la primera vez. Así la lista de reposición se llena sola con
      // lo que de verdad se compra, en vez de depender de que alguien se siente
      // a cargarla.
      const enganchados = [];
      for (const renglon of lista) {
        const nombre = renglon.descripcion?.trim();
        const producto = nombre
          ? await buscarOCrearProductoCon(tx, nombre)
          : null;

        // El proveedor del producto es siempre el de la última compra: si
        // cambiaste de distribuidor, la lista tiene que decir el nuevo.
        //
        // El precio y el multiplicador sólo se escriben si el renglón los
        // trae. Vacío significa "no lo toqué", y pisar con null borraría el
        // precio que alguien puso a mano en la ficha.
        if (producto) {
          const cambios: {
            proveedorId: string;
            precioVentaCentavos?: number;
            multiplicadorMilesimas?: number;
          } = { proveedorId };

          if (renglon.precioVentaCentavos != null) {
            cambios.precioVentaCentavos = renglon.precioVentaCentavos;
          }
          if (renglon.multiplicadorMilesimas != null) {
            cambios.multiplicadorMilesimas = renglon.multiplicadorMilesimas;
          }

          await tx
            .update(productos)
            .set(cambios)
            .where(eq(productos.id, producto.id));
        }

        enganchados.push({ renglon, productoId: producto?.id ?? null });
      }

      await tx.insert(comprasItems).values(
        enganchados.map(({ renglon, productoId }, posicion) => ({
          compraId: fila.id,
          productoId,
          descripcion: renglon.descripcion?.trim() || null,
          cantidad: Math.max(1, Math.round(renglon.cantidad || 1)),
          unidadesPorBulto: Math.max(
            1,
            Math.round(renglon.unidadesPorBulto || 1),
          ),
          unidad: renglon.unidad,
          importeCentavos: renglon.importeCentavos,
          descuentoCentavos: renglon.descuentoCentavos,
          descuentoNota: renglon.descuentoNota,
          posicion,
        })),
      );
    }

    return fila;
  });
}

/**
 * Marcar una compra como pagada mueve plata: la salida cae en `fecha`, que es
 * el día en que de verdad saliste el billete, no el día en que llegó el pedido.
 */
export async function marcarCompraPagada(
  id: string,
  fecha: string,
  medio: MedioPago,
  pagos?: RepartoPorMedio[],
  socioId?: string | null,
) {
  if (!UUID.test(id)) return null;
  if (socioId && !UUID.test(socioId)) throw new Error("Ese socio no existe");
  const db = await getDb();

  return db.transaction(async (tx) => {
    const [fila] = await tx
      .update(compras)
      .set({
        pagadoEn: validarFecha(fecha, "La fecha de pago"),
        medio,
        socioId: socioId || null,
      })
      .where(and(eq(compras.id, id), isNull(compras.anuladoEn)))
      .returning();
    if (!fila) return null;

    // Se rehace el reparto entero: pagar de nuevo con otros medios tiene que
    // pisar lo anterior, no sumarse.
    await tx.delete(comprasPagos).where(eq(comprasPagos.compraId, id));

    // Si la pagó un socio no salió de ninguna caja: no hay reparto.
    const reparto = pagos?.length && !socioId
      ? repartirPago(pagos, fila.montoCentavos)
      : null;
    if (reparto) {
      await tx.insert(comprasPagos).values(
        reparto.map((pago) => ({
          compraId: id,
          medio: pago.medio,
          importeCentavos: pago.importeCentavos,
        })),
      );
    }

    return fila;
  });
}

/**
 * Lo que se cargó mal de una compra y no toca la plata ni la mercadería: de
 * quién es, de qué día, el papel, la nota y si fue en blanco. Antes había que
 * anularla y cargarla de nuevo, y la anulada quedaba en el historial como un
 * error. El pago se corrige con `marcarCompraPagada`; los renglones, anulando.
 *
 * Ojo con `enBlanco`: cambia el costo con IVA de todos sus renglones.
 */
export async function corregirCompra(
  id: string,
  cambios: {
    nombreProveedor?: string;
    fecha?: string;
    comprobante?: string | null;
    nota?: string | null;
    enBlanco?: boolean;
  },
) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  return db.transaction(async (tx) => {
    const valores: Partial<typeof compras.$inferInsert> = {};
    if (cambios.nombreProveedor !== undefined) {
      const proveedor = await buscarOCrearProveedorCon(tx, cambios.nombreProveedor);
      valores.proveedorId = proveedor.id;
    }
    if (cambios.fecha !== undefined) valores.fecha = validarFecha(cambios.fecha);
    if (cambios.comprobante !== undefined) valores.comprobante = cambios.comprobante?.trim() || null;
    if (cambios.nota !== undefined) valores.nota = cambios.nota?.trim() || null;
    if (cambios.enBlanco !== undefined) valores.enBlanco = cambios.enBlanco === true;
    if (Object.keys(valores).length === 0) throw new Error("No hay nada que corregir");
    const [fila] = await tx
      .update(compras)
      .set(valores)
      .where(and(eq(compras.id, id), isNull(compras.anuladoEn)))
      .returning();
    return fila ?? null;
  });
}

/** Por si se marcó pagada por error: vuelve a quedar a cuenta del proveedor. */
export async function marcarCompraImpaga(id: string) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [fila] = await tx
      .update(compras)
      .set({ pagadoEn: null, medio: null, socioId: null })
      .where(and(eq(compras.id, id), isNull(compras.anuladoEn)))
      .returning();
    if (!fila) return null;
    // Sin pago no hay reparto: dejarlo colgado haría que la caja siguiera
    // contando plata que volvió a deberse.
    await tx.delete(comprasPagos).where(eq(comprasPagos.compraId, id));
    return fila;
  });
}

/** Nada se borra, acá tampoco: se le pone fecha de baja y deja de sumar. */
async function anularEn(
  tabla: typeof ventas | typeof gastos | typeof compras,
  id: string,
) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(tabla)
    .set({ anuladoEn: new Date() })
    .where(and(eq(tabla.id, id), isNull(tabla.anuladoEn)))
    .returning();
  return fila ?? null;
}

export const anularVenta = (id: string) => anularEn(ventas, id);
export const anularGasto = (id: string) => anularEn(gastos, id);
export const anularCompra = (id: string) => anularEn(compras, id);

/**
 * Corregir una venta ya cobrada: la nota y, si se cobró con un solo medio, ese
 * medio («era Mercado Pago, no efectivo»). No toca los ítems ni el total: eso
 * cambia stock y ganancia, y se corrige anulando y cargando de nuevo, que deja
 * rastro de las dos cosas. Una venta repartida en varios medios tampoco se
 * re-reparte acá: adivinar cómo partirla sería inventar plata.
 */
export async function corregirVenta(
  id: string,
  cambios: { nota: string | null; medio?: MedioPago },
) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [venta] = await tx
      .select()
      .from(ventas)
      .where(and(eq(ventas.id, id), isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)));
    if (!venta) return null;

    const nota = cambios.nota?.trim() || null;
    const set: Partial<typeof ventas.$inferInsert> = { nota };

    if (cambios.medio && cambios.medio !== venta.medio) {
      const pagos = await tx
        .select({ medio: ventasPagos.medio })
        .from(ventasPagos)
        .where(eq(ventasPagos.ventaId, id));
      if (pagos.length > 1) {
        throw new Error("Esa venta se cobró con más de un medio: anulala y cargala de nuevo");
      }
      set.medio = cambios.medio;
      await tx.delete(ventasPagos).where(eq(ventasPagos.ventaId, id));
      await tx.insert(ventasPagos).values({
        ventaId: id,
        medio: cambios.medio,
        importeCentavos: venta.montoCentavos,
      });
    }

    const [fila] = await tx.update(ventas).set(set).where(eq(ventas.id, id)).returning();
    return fila ?? null;
  });
}

/**
 * Las ventas de madrugada cargadas con la fecha del calendario pasan a su
 * jornada (la que corta a las 6). Para lo cargado antes de que existiera la
 * jornada: una venta del 12 a la 1:00 es del 11. Sólo cambia `fecha`; la hora
 * de carga queda como estaba. Devuelve cuántas movió.
 */
export async function acomodarVentasDeMadrugada(dia: string): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("Fecha inválida");
  const { desde } = limitesDeJornada(dia);
  const db = await getDb();
  const filas = await db
    .select({ id: ventas.id, creadoEn: ventas.creadoEn })
    .from(ventas)
    .where(and(eq(ventas.fecha, dia), isNull(ventas.anuladoEn), lt(ventas.creadoEn, desde)));
  let movidas = 0;
  for (const f of filas) {
    const jornada = jornadaDe(f.creadoEn);
    if (jornada === dia) continue;
    await db.update(ventas).set({ fecha: jornada }).where(eq(ventas.id, f.id));
    movidas++;
  }
  return movidas;
}

/** Un renglón de la venta modificada, como se guarda: precio por unidad. */
export type RenglonModificado = {
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  precioUnitarioCentavos: number;
  costoUnitarioCentavos: number | null;
};

export type VentaModificada = {
  id: string;
  antesCentavos: number;
  ahoraCentavos: number;
  /** tenía un cobro de Mercado Pago asociado: ahora es de la venta nueva */
  conCobroMp: boolean;
};

/**
 * Modificar lo que se llevó una venta ya cobrada: sumar, sacar o cambiar
 * cantidades.
 *
 * NO se reescribe la venta. Se anula y se carga la corregida, en una sola
 * transacción: es lo mismo que se hacía a mano («anulala y cargala de nuevo»)
 * pero sin la ventana en la que la venta no existe o existe dos veces. Así
 * queda rastro de qué se cobró primero, y el stock y la ganancia se acomodan
 * solos porque salen de los ítems de las ventas vigentes.
 *
 * La nueva hereda la fecha, el medio, el cliente, el local y la HORA de la
 * vieja (`creado_en`): el stock cuenta las ventas posteriores a un conteo por
 * esa hora, y una modificación hecha a la noche no tiene que descontar de un
 * conteo de la tarde lo que se vendió a la mañana.
 *
 * Los renglones que ya estaban llegan con su precio y su costo congelados; los
 * nuevos, con los de hoy (los pone la pantalla). Si la vieja tenía un descuento
 * —cobrado menos que lo que sumaban los ítems— se mantiene en pesos. Una venta
 * repartida en varios medios no se toca: no hay cómo saber de qué medio sale
 * la diferencia.
 */
export async function modificarVenta(
  id: string,
  entrada: { items: RenglonModificado[]; nota?: string | null },
): Promise<VentaModificada | null> {
  if (!UUID.test(id)) return null;
  const items = entrada.items
    .map((i) => ({
      ...i,
      cantidad: Math.round(i.cantidad),
      precioUnitarioCentavos: Math.round(i.precioUnitarioCentavos),
    }))
    .filter((i) => i.cantidad > 0);
  if (!items.length) {
    throw new Error("La venta quedó sin productos: si no se llevó nada, anulala");
  }
  for (const i of items) {
    if (i.productoId && !UUID.test(i.productoId)) throw new Error("Producto inválido");
    if (!(i.precioUnitarioCentavos > 0)) {
      throw new Error(`Falta el precio de «${i.descripcion}»`);
    }
  }

  const db = await getDb();
  return db.transaction(async (tx) => {
    const [vieja] = await tx
      .select()
      .from(ventas)
      .where(and(eq(ventas.id, id), isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)))
      .for("update");
    if (!vieja) return null;

    const pagos = await tx
      .select({ medio: ventasPagos.medio })
      .from(ventasPagos)
      .where(eq(ventasPagos.ventaId, id));
    if (new Set(pagos.map((p) => p.medio)).size > 1) {
      throw new Error("Esa venta se cobró con más de un medio: anulala y cargala de nuevo");
    }

    const itemsViejos = await tx
      .select({
        cantidad: ventasItems.cantidad,
        precio: ventasItems.precioUnitarioCentavos,
      })
      .from(ventasItems)
      .where(eq(ventasItems.ventaId, id));
    const sumaVieja = itemsViejos.reduce(
      (s, i) => s + i.cantidad * Number(i.precio ?? 0),
      0,
    );
    const descuento =
      itemsViejos.length > 0 ? Math.max(0, sumaVieja - Number(vieja.montoCentavos)) : 0;

    const suma = items.reduce((s, i) => s + i.cantidad * i.precioUnitarioCentavos, 0);
    const monto = suma - descuento;
    if (monto <= 0) throw new Error("La venta tiene que tener un monto mayor a cero");

    const nota =
      entrada.nota === undefined ? vieja.nota : entrada.nota?.trim() || null;

    const [nueva] = await tx
      .insert(ventas)
      .values({
        montoCentavos: monto,
        // Con descuento el total es un dato que alguien decidió; sin él, sale
        // de los renglones.
        totalDeclarado: descuento > 0,
        clienteId: vieja.clienteId,
        sucursalId: vieja.sucursalId,
        nota,
        fecha: vieja.fecha,
        medio: vieja.medio,
        creadoEn: vieja.creadoEn,
      })
      .returning();

    await tx.insert(ventasItems).values(
      items.map((i, posicion) => ({
        ventaId: nueva.id,
        productoId: i.productoId,
        descripcion: i.descripcion.trim() || null,
        cantidad: i.cantidad,
        precioUnitarioCentavos: i.precioUnitarioCentavos,
        costoUnitarioCentavos: i.costoUnitarioCentavos,
        posicion,
      })),
    );

    if (pagos.length) {
      await tx.insert(ventasPagos).values({
        ventaId: nueva.id,
        medio: pagos[0].medio,
        importeCentavos: monto,
      });
    }

    // El cobro de Mercado Pago es de la venta, no de la versión: se muda.
    const movidos = await tx
      .update(cobrosMp)
      .set({ ventaId: nueva.id })
      .where(eq(cobrosMp.ventaId, id))
      .returning({ id: cobrosMp.id });

    await tx
      .update(ventas)
      .set({
        anuladoEn: new Date(),
        nota: [vieja.nota, "Modificada: reemplazada por la corregida"]
          .filter(Boolean)
          .join(" · "),
      })
      .where(eq(ventas.id, id));

    return {
      id: nueva.id,
      antesCentavos: Number(vieja.montoCentavos),
      ahoraCentavos: monto,
      conCobroMp: movidos.length > 0,
    };
  });
}

/* ── Lecturas ─────────────────────────────────────────────────────────────── */

export type FilaVenta = {
  id: string;
  montoCentavos: number;
  nota: string | null;
  medio: MedioPago;
};

export type FilaGasto = {
  id: string;
  categoria: CategoriaGasto;
  montoCentavos: number;
  descripcion: string | null;
  medio: MedioPago;
  /** el nombre del socio que la puso, si la puso un socio */
  socio: string | null;
};

export type RenglonCompra = {
  id: string;
  descripcion: string | null;
  cantidad: number;
  unidadesPorBulto: number;
  unidad: Unidad;
  importeCentavos: number | null;
  /** derivado: lo que costó la unidad, el kilo o el litro, según se mida */
  costoCentavos: number | null;
  /** cómo se lee ese costo: "cada una", "el kilo", "el litro" */
  porCada: string | null;
};

export type FilaCompra = {
  id: string;
  proveedorId: string;
  proveedor: string;
  montoCentavos: number;
  totalDeclarado: boolean;
  fecha: string;
  pagadoEn: string | null;
  medio: MedioPago | null;
  /** el socio que la pagó de su bolsillo; null = la caja */
  socioId: string | null;
  /**
   * Con qué se pagó de verdad. Uno solo en el caso normal, varios cuando se
   * repartió. Vacío si todavía no se pagó.
   */
  medios: MedioPago[];
  enBlanco: boolean;
  comprobante: string | null;
  nota: string | null;
  /** hay renglones sin importe y el total no lo declaró la factura */
  faltanPrecios: boolean;
  renglones: RenglonCompra[];
};

export type FilaCobro = {
  id: string;
  clienteId: string;
  cliente: string;
  montoCentavos: number;
  medio: MedioPago;
};

export type BalanceDia = {
  fecha: string;
  ventas: FilaVenta[];
  gastos: FilaGasto[];
  /** Las que llegaron ese día y/o se pagaron ese día. */
  compras: FilaCompra[];
  cobros: FilaCobro[];
  ventasCentavos: number;
  cobrosCentavos: number;
  gastosCentavos: number;
  /**
   * La inversión inicial cargada ese día. Va aparte de `gastosCentavos` y NO
   * entra en el resultado: es plata del bolsillo de un socio, no de la caja.
   */
  inversionCentavos: number;
  /** Sólo lo que se pagó ESE día, sin importar cuándo llegó la mercadería. */
  pagosProveedoresCentavos: number;
  entroCentavos: number;
  salioCentavos: number;
  resultadoCentavos: number;
  /**
   * El mismo día repartido en las tres cajas. "Quedó $300.000" no alcanza para
   * saber si mañana se le puede pagar en efectivo al proveedor.
   */
  entroPorMedio: PorMedio;
  salioPorMedio: PorMedio;
  resultadoPorMedio: PorMedio;
  /**
   * Lo que se fio ese día. No es plata que se movió, por eso va aparte: es lo
   * que explica un día de mucha venta con poca caja.
   */
  fiadoOtorgadoCentavos: number;
  /**
   * La plata que pasó de una caja a otra ese día. Mueve el reparto por medio
   * (sale de una, entra en la otra) pero no el total: no es venta ni gasto.
   */
  pases: FilaPase[];
};

export type FilaPase = {
  id: string;
  de: MedioPago;
  a: MedioPago;
  montoCentavos: number;
  nota: string | null;
};

function sumar<T>(filas: T[], valor: (fila: T) => number): number {
  return filas.reduce((total, fila) => total + valor(fila), 0);
}

export async function balanceDelDia(fecha: string): Promise<BalanceDia> {
  validarFecha(fecha);
  const db = await getDb();

  const [filasVentas, filasGastos, filasCompras, filasMovimientos, sinPrecio] =
    await Promise.all([
      db
        .select({
          id: ventas.id,
          montoCentavos: ventas.montoCentavos,
          nota: ventas.nota,
          medio: ventas.medio,
        })
        .from(ventas)
        // Las que esperan el QR no son plata todavía: cuentan recién
        // cuando Mercado Pago confirma. Misma regla que una compra impaga.
        .where(
          and(
            eq(ventas.fecha, fecha),
            isNull(ventas.anuladoEn),
            isNull(ventas.pendienteEn),
          ),
        )
        .orderBy(asc(ventas.creadoEn)),

      db
        .select({
          id: gastos.id,
          categoria: gastos.categoria,
          montoCentavos: gastos.montoCentavos,
          descripcion: gastos.descripcion,
          medio: gastos.medio,
          socio: socios.nombre,
        })
        .from(gastos)
        .leftJoin(socios, eq(socios.id, gastos.socioId))
        .where(and(eq(gastos.fecha, fecha), isNull(gastos.anuladoEn)))
        .orderBy(asc(gastos.creadoEn)),

      // La compra que llegó hoy y la que se pagó hoy son cosas distintas y las
      // dos tienen que verse en el día: una explica la mercadería, la otra la
      // plata. Por eso el OR.
      db
        .select({
          id: compras.id,
          proveedorId: compras.proveedorId,
          proveedor: proveedores.nombre,
          montoCentavos: compras.montoCentavos,
          totalDeclarado: compras.totalDeclarado,
          fecha: compras.fecha,
          pagadoEn: compras.pagadoEn,
          medio: compras.medio,
          socioId: compras.socioId,
          enBlanco: compras.enBlanco,
          comprobante: compras.comprobante,
          nota: compras.nota,
        })
        .from(compras)
        .innerJoin(proveedores, eq(proveedores.id, compras.proveedorId))
        .where(
          and(
            isNull(compras.anuladoEn),
            or(eq(compras.fecha, fecha), eq(compras.pagadoEn, fecha)),
          ),
        )
        .orderBy(asc(compras.creadoEn)),

      db
        .select({
          id: movimientos.id,
          clienteId: movimientos.clienteId,
          cliente: clientes.nombre,
          tipo: movimientos.tipo,
          montoCentavos: movimientos.montoCentavos,
          medio: movimientos.medio,
        })
        .from(movimientos)
        .innerJoin(clientes, eq(clientes.id, movimientos.clienteId))
        .where(and(eq(movimientos.fecha, fecha), isNull(movimientos.anuladoEn)))
        .orderBy(asc(movimientos.creadoEn)),

      comprasConPreciosPendientes(),
    ]);

  const pases: FilaPase[] = await db
    .select({
      id: pasesDeCaja.id,
      de: pasesDeCaja.de,
      a: pasesDeCaja.a,
      montoCentavos: pasesDeCaja.montoCentavos,
      nota: pasesDeCaja.nota,
    })
    .from(pasesDeCaja)
    .where(and(eq(pasesDeCaja.fecha, fecha), isNull(pasesDeCaja.anuladoEn)))
    .orderBy(asc(pasesDeCaja.creadoEn));

  // Los renglones de todas las compras del día en una sola consulta, no una
  // por compra.
  const porCompra = new Map<string, RenglonCompra[]>();
  if (filasCompras.length) {
    const sueltos = await db
      .select()
      .from(comprasItems)
      .where(
        inArray(
          comprasItems.compraId,
          filasCompras.map((c) => c.id),
        ),
      )
      .orderBy(asc(comprasItems.posicion));

    for (const r of sueltos) {
      const lista = porCompra.get(r.compraId) ?? [];
      const costo = costoDeReferencia(r);
      lista.push({
        id: r.id,
        descripcion: r.descripcion,
        cantidad: r.cantidad,
        unidadesPorBulto: r.unidadesPorBulto,
        unidad: r.unidad,
        importeCentavos: r.importeCentavos,
        costoCentavos: costo?.centavos ?? null,
        porCada: costo?.porCada ?? null,
      });
      porCompra.set(r.compraId, lista);
    }
  }

  const listaCompras = filasCompras.map((c) => ({
    ...c,
    faltanPrecios: sinPrecio.has(c.id),
    renglones: porCompra.get(c.id) ?? [],
  }));

  const cobros = filasMovimientos
    .filter((m) => m.tipo === "pago")
    .map(({ id, clienteId, cliente, montoCentavos, medio }) => ({
      id,
      clienteId,
      cliente,
      montoCentavos,
      medio,
    }));

  const ventasCentavos = sumar(filasVentas, (v) => v.montoCentavos);
  const cobrosCentavos = sumar(cobros, (c) => c.montoCentavos);
  /*
   * La inversión inicial se anota como gasto pero NO es plata de la caja del
   * kiosco: la puso un socio de su bolsillo y fue derecho al que cobró. Si
   * entrara acá, el día que se carga el cartel o la reserva se leería como un
   * día catastrófico y taparía lo único que el balance tiene que contestar:
   * cómo le fue al negocio. Va aparte, en `inversionCentavos`, y se ve entera
   * en /inversion.
   */
  const operativos = filasGastos.filter((g) => esGastoOperativo(g.categoria));
  const deInversion = filasGastos.filter((g) => !esGastoOperativo(g.categoria));
  const gastosCentavos = sumar(operativos, (g) => g.montoCentavos);
  const inversionCentavos = sumar(deInversion, (g) => g.montoCentavos);
  // Sólo las pagadas ESE día mueven plata. Las que llegaron y siguen impagas
  // aparecen en la lista pero no tocan el resultado.
  // La que pagó un socio de su bolsillo no salió de la caja.
  // Lo que se le pagó a quien dejó mercadería en consignación ese día también
  // salió de la caja (la deuda nace con la venta, la plata sale con el pago).
  const pagosConsignacion = await db
    .select({ montoCentavos: consignacionMovimientos.montoCentavos, medio: consignacionMovimientos.medio })
    .from(consignacionMovimientos)
    .where(
      and(
        eq(consignacionMovimientos.tipo, "pago"),
        eq(consignacionMovimientos.fecha, fecha),
        isNull(consignacionMovimientos.anuladoEn),
      ),
    );
  const pagosProveedoresCentavos =
    sumar(
      listaCompras.filter((c) => c.pagadoEn === fecha && !c.socioId),
      (c) => c.montoCentavos,
    ) + sumar(pagosConsignacion, (p) => p.montoCentavos ?? 0);

  const entroCentavos = ventasCentavos + cobrosCentavos;
  const salioCentavos = gastosCentavos + pagosProveedoresCentavos;

  const pagadasHoy = listaCompras.filter(
    (c) => c.pagadoEn === fecha && !c.socioId,
  );

  /*
   * Cómo se repartió cada compra entre los medios. Una compra que se pagó con
   * uno solo no tiene filas acá, y tampoco las tienen las cargadas antes de
   * que esto existiera: para esas se usa el `medio` único de la compra.
   */
  const repartos = listaCompras.length
    ? await db
        .select({
          compraId: comprasPagos.compraId,
          medio: comprasPagos.medio,
          importeCentavos: comprasPagos.importeCentavos,
        })
        .from(comprasPagos)
        .where(
          inArray(
            comprasPagos.compraId,
            listaCompras.map((c) => c.id),
          ),
        )
    : [];

  const repartoDe = new Map<string, { medio: MedioPago; monto: number }[]>();
  for (const fila of repartos) {
    const lista = repartoDe.get(fila.compraId) ?? [];
    lista.push({ medio: fila.medio, monto: fila.importeCentavos });
    repartoDe.set(fila.compraId, lista);
  }

  /*
   * El reparto pegado a cada compra, para que la fila de la pantalla pueda
   * decir "efvo + banco" en vez de nombrar un solo medio. Mostrar uno cuando
   * fueron dos no es un detalle: dice que salió de una caja plata que salió de
   * otra, que es justo lo que este cambio vino a arreglar.
   */
  const comprasConReparto: FilaCompra[] = listaCompras.map((c) => ({
    ...c,
    medios: repartoDe.get(c.id)?.map((r) => r.medio) ?? (c.medio ? [c.medio] : []),
  }));

  const salidasDeCompras = pagadasHoy.flatMap(
    (c) =>
      repartoDe.get(c.id) ?? [
        // Una compra pagada siempre tiene medio; el `?? "efectivo"` cubre las
        // que quedaron cargadas antes de que existieran los medios.
        { medio: c.medio ?? ("efectivo" as MedioPago), monto: c.montoCentavos },
      ],
  );
  /*
   * Cómo se repartió cada venta entre las cajas. Una venta cobrada con un solo
   * medio no tiene filas acá, y tampoco las tienen las cargadas antes de que
   * esto existiera: para esas vale el `medio` único de la venta.
   *
   * Mismo tratamiento que las compras, y por la misma razón: sin esto, una
   * venta mitad efectivo y mitad transferencia entra entera por una sola caja
   * y el arqueo del día no cierra contra lo que hay en el cajón.
   */
  const repartosVenta = filasVentas.length
    ? await db
        .select({
          ventaId: ventasPagos.ventaId,
          medio: ventasPagos.medio,
          importeCentavos: ventasPagos.importeCentavos,
        })
        .from(ventasPagos)
        .where(
          inArray(
            ventasPagos.ventaId,
            filasVentas.map((v) => v.id),
          ),
        )
    : [];

  const repartoDeVenta = new Map<
    string,
    { medio: MedioPago; monto: number }[]
  >();
  for (const fila of repartosVenta) {
    const lista = repartoDeVenta.get(fila.ventaId) ?? [];
    lista.push({ medio: fila.medio, monto: fila.importeCentavos });
    repartoDeVenta.set(fila.ventaId, lista);
  }

  const entradasDeVentas = filasVentas.flatMap(
    (v) =>
      repartoDeVenta.get(v.id) ?? [{ medio: v.medio, monto: v.montoCentavos }],
  );

  const entroPorMedio = sumarPorMedio(
    [
      ...entradasDeVentas,
      ...cobros.map((c) => ({ medio: c.medio, monto: c.montoCentavos })),
      ...pases.map((p) => ({ medio: p.a, monto: p.montoCentavos })),
    ],
    (f) => f.medio,
    (f) => f.monto,
  );
  const salioPorMedio = sumarPorMedio(
    [
      ...operativos.map((g) => ({ medio: g.medio, monto: g.montoCentavos })),
      ...salidasDeCompras,
      ...pagosConsignacion.map((p) => ({ medio: p.medio ?? ("efectivo" as MedioPago), monto: p.montoCentavos ?? 0 })),
      ...pases.map((p) => ({ medio: p.de, monto: p.montoCentavos })),
    ],
    (f) => f.medio,
    (f) => f.monto,
  );

  return {
    fecha,
    ventas: filasVentas,
    gastos: filasGastos,
    compras: comprasConReparto,
    cobros,
    ventasCentavos,
    cobrosCentavos,
    gastosCentavos,
    inversionCentavos,
    pagosProveedoresCentavos,
    entroCentavos,
    salioCentavos,
    resultadoCentavos: entroCentavos - salioCentavos,
    entroPorMedio,
    salioPorMedio,
    resultadoPorMedio: restarPorMedio(entroPorMedio, salioPorMedio),
    fiadoOtorgadoCentavos: sumar(
      filasMovimientos.filter((m) => m.tipo === "fiado"),
      (m) => m.montoCentavos,
    ),
    pases,
  };
}

/**
 * Anotar que pasó plata de una caja a otra (ver `pasesDeCaja` en el schema).
 * Con `mpId`, el cobro de Mercado Pago que lo reflejó queda como «no es
 * venta»: la conciliación deja de preguntarlo y no se factura.
 */
export async function registrarPase(entrada: {
  fecha: string;
  de: MedioPago;
  a: MedioPago;
  montoCentavos: number;
  nota?: string | null;
  mpId?: string | null;
}) {
  const medios: MedioPago[] = ["efectivo", "mercadopago", "banco"];
  if (!medios.includes(entrada.de) || !medios.includes(entrada.a)) throw new Error("Ese medio no existe");
  if (entrada.de === entrada.a) throw new Error("Tiene que pasar de una caja a OTRA");
  if (!Number.isSafeInteger(entrada.montoCentavos) || entrada.montoCentavos <= 0) {
    throw new Error("El monto tiene que ser mayor a cero");
  }
  const fecha = validarFecha(entrada.fecha);
  const db = await getDb();
  const [fila] = await db
    .insert(pasesDeCaja)
    .values({
      fecha,
      de: entrada.de,
      a: entrada.a,
      montoCentavos: entrada.montoCentavos,
      nota: entrada.nota?.trim() || null,
      mpId: entrada.mpId || null,
    })
    .returning();
  return fila;
}

export async function anularPase(id: string) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(pasesDeCaja)
    .set({ anuladoEn: new Date() })
    .where(and(eq(pasesDeCaja.id, id), isNull(pasesDeCaja.anuladoEn)))
    .returning();
  return fila ?? null;
}

/**
 * Compras con renglones sin precio cuyo total no lo declaró la factura. Ese
 * total todavía no es el total, igual que en el fiado: no lo tapamos con un
 * número redondo que nadie dijo.
 */
async function comprasConPreciosPendientes(): Promise<Set<string>> {
  const db = await getDb();
  const filas = await db
    .selectDistinct({ compraId: comprasItems.compraId })
    .from(comprasItems)
    .innerJoin(compras, eq(comprasItems.compraId, compras.id))
    .where(
      and(
        isNull(compras.anuladoEn),
        eq(compras.totalDeclarado, false),
        isNull(comprasItems.importeCentavos),
      ),
    );
  return new Set(filas.map((f) => f.compraId));
}

export type DeudaProveedor = {
  proveedorId: string;
  proveedor: string;
  totalCentavos: number;
  compras: number;
  masVieja: string;
  /**
   * Alguna de esas compras tiene renglones sin importe. Igual que en el fiado,
   * eso NO vale cero: vale "todavía no sabemos cuánto", y hay que decirlo o el
   * proveedor queda con una deuda más chica de la que es.
   */
  faltanPrecios: boolean;
};

/** Lo que se le debe a cada proveedor: compras sin `pagado_en`, sin anular. */
export async function deudaProveedores(): Promise<DeudaProveedor[]> {
  const db = await getDb();

  const [impagas, sinPrecio] = await Promise.all([
    db
      .select({
        id: compras.id,
        proveedorId: compras.proveedorId,
        proveedor: proveedores.nombre,
        montoCentavos: compras.montoCentavos,
        fecha: compras.fecha,
      })
      .from(compras)
      .innerJoin(proveedores, eq(proveedores.id, compras.proveedorId))
      .where(and(isNull(compras.anuladoEn), isNull(compras.pagadoEn))),
    comprasConPreciosPendientes(),
  ]);

  const porProveedor = new Map<string, DeudaProveedor>();
  for (const compra of impagas) {
    const anterior = porProveedor.get(compra.proveedorId);
    const deuda: DeudaProveedor = anterior ?? {
      proveedorId: compra.proveedorId,
      proveedor: compra.proveedor,
      totalCentavos: 0,
      compras: 0,
      masVieja: compra.fecha,
      faltanPrecios: false,
    };
    deuda.totalCentavos += compra.montoCentavos;
    deuda.compras += 1;
    if (compra.fecha < deuda.masVieja) deuda.masVieja = compra.fecha;
    if (sinPrecio.has(compra.id)) deuda.faltanPrecios = true;
    porProveedor.set(compra.proveedorId, deuda);
  }

  return [...porProveedor.values()].sort(
    (a, b) => b.totalCentavos - a.totalCentavos,
  );
}

export type ResumenMes = {
  desde: string;
  hasta: string;
  ventasCentavos: number;
  cobrosCentavos: number;
  gastosCentavos: number;
  pagosProveedoresCentavos: number;
  resultadoCentavos: number;
  dias: number;
};

/** Suma de una columna de plata en un rango, ignorando lo anulado. */
const total = sql<string>`coalesce(sum(monto_centavos), 0)`;

/**
 * El acumulado del mes que contiene a `fecha`. Mismo criterio que el día: los
 * pagos a proveedores cuentan por `pagado_en`, no por cuándo llegó el pedido.
 */
export async function resumenDelMes(fecha: string): Promise<ResumenMes> {
  validarFecha(fecha);
  const db = await getDb();

  const [anio, mes] = fecha.split("-").map(Number);
  const desde = `${anio}-${String(mes).padStart(2, "0")}-01`;
  // El día 0 del mes siguiente es el último día de este mes, y JS ya sabe
  // cuántos son y qué pasa en diciembre.
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const hasta = `${anio}-${String(mes).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;

  const enElMes = (columna: AnyPgColumn) =>
    and(gte(columna, desde), lte(columna, hasta));

  const [[fVentas], [fGastos], [fPagos], [fCobros], [fConsignacion]] = await Promise.all([
    db
      .select({ total })
      .from(ventas)
      .where(
        and(
          enElMes(ventas.fecha),
          isNull(ventas.anuladoEn),
          isNull(ventas.pendienteEn),
        ),
      ),
    db
      .select({ total })
      .from(gastos)
      // La inversión inicial queda afuera por lo mismo que en el día: es plata
      // del bolsillo de los socios y no del mes del kiosco.
      .where(
        and(
          enElMes(gastos.fecha),
          isNull(gastos.anuladoEn),
          ne(gastos.categoria, "inversion"),
        ),
      ),
    db
      .select({ total })
      .from(compras)
      .where(
        and(
          isNotNull(compras.pagadoEn),
          enElMes(compras.pagadoEn),
          isNull(compras.anuladoEn),
          isNull(compras.socioId),
        ),
      ),
    db
      .select({ total })
      .from(movimientos)
      .where(
        and(
          enElMes(movimientos.fecha),
          eq(movimientos.tipo, "pago"),
          isNull(movimientos.anuladoEn),
        ),
      ),
    db
      .select({ total: sql<string>`coalesce(sum(${consignacionMovimientos.montoCentavos}), 0)` })
      .from(consignacionMovimientos)
      .where(
        and(
          enElMes(consignacionMovimientos.fecha),
          eq(consignacionMovimientos.tipo, "pago"),
          isNull(consignacionMovimientos.anuladoEn),
        ),
      ),
  ]);

  const ventasCentavos = Number(fVentas?.total ?? 0);
  const cobrosCentavos = Number(fCobros?.total ?? 0);
  const gastosCentavos = Number(fGastos?.total ?? 0);
  const pagosProveedoresCentavos = Number(fPagos?.total ?? 0) + Number(fConsignacion?.total ?? 0);

  return {
    desde,
    hasta,
    ventasCentavos,
    cobrosCentavos,
    gastosCentavos,
    pagosProveedoresCentavos,
    resultadoCentavos:
      ventasCentavos + cobrosCentavos - gastosCentavos - pagosProveedoresCentavos,
    dias: ultimo,
  };
}

export type DiaDeVentas = {
  fecha: string;
  totalCentavos: number;
  cargas: FilaVenta[];
};

/**
 * Las ventas agrupadas por día, lo más nuevo arriba. Se devuelven también las
 * cargas sueltas de cada día: el total de un día son varios renglones (mañana,
 * tarde) y hay que poder ver cuál anular sin adivinar.
 */
export async function ventasPorDia(dias = 60): Promise<DiaDeVentas[]> {
  const db = await getDb();
  const filas = await db
    .select({
      id: ventas.id,
      fecha: ventas.fecha,
      montoCentavos: ventas.montoCentavos,
      nota: ventas.nota,
      medio: ventas.medio,
    })
    .from(ventas)
    .where(and(isNull(ventas.anuladoEn), isNull(ventas.pendienteEn)))
    .orderBy(desc(ventas.fecha), asc(ventas.creadoEn));

  const porFecha = new Map<string, DiaDeVentas>();
  for (const fila of filas) {
    const dia = porFecha.get(fila.fecha) ?? {
      fecha: fila.fecha,
      totalCentavos: 0,
      cargas: [],
    };
    dia.totalCentavos += fila.montoCentavos;
    dia.cargas.push({
      id: fila.id,
      montoCentavos: fila.montoCentavos,
      nota: fila.nota,
      medio: fila.medio,
    });
    porFecha.set(fila.fecha, dia);
  }

  return [...porFecha.values()].slice(0, dias);
}
