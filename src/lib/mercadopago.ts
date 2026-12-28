import "server-only";

import { eq } from "drizzle-orm";
import { elegirReporte } from "@/lib/reporte-liberaciones";
import { getDb } from "@/db/client";
import { sucursales, type Sucursal } from "@/db/schema";

/**
 * Cobrar con el QR impreso del mostrador.
 *
 * El modelo es el "QR estático" de la Orders API de Mercado Pago: hay UN papel
 * pegado en la pared por sucursal, y cada venta crea una orden asociada a esa
 * caja. El cliente escanea el mismo QR de siempre y en su celular le aparece el
 * monto de ESTA venta.
 *
 * No es el modelo dinámico (un QR nuevo en pantalla por venta): ese obliga a
 * tener una pantalla dada vuelta hacia el cliente, y acá el kiosquero atiende
 * con el teléfono en la mano. Tampoco es el QR "sin monto", donde el cliente
 * tipea cuánto paga — eso no se puede conciliar con la venta.
 *
 * La API vieja (`/instore/orders/qr/...`) quedó como legacy; esto usa
 * `/v1/orders`, que es la vigente.
 */

/*
 * `MP_API_BASE` existe para probar contra un Mercado Pago simulado en local
 * (la conciliación no se puede probar con plata de verdad). En producción no
 * se define y es la API real.
 */
const MP = process.env.MP_API_BASE?.trim() || "https://api.mercadopago.com";

/** Margen para renovar antes de que venza. Un día, igual que en AppGenda. */
const MARGEN_RENOVACION_MS = 24 * 60 * 60 * 1000;

export class MercadoPagoError extends Error {}

/**
 * El token de esa sucursal, renovado si está por vencer.
 *
 * Devuelve `null` cuando la sucursal no está conectada, que no es un error:
 * es el estado normal hasta que alguien aprieta "conectar". Quien llame tiene
 * que poder seguir cobrando en efectivo.
 */
export async function tokenDeSucursal(
  sucursalId: string,
): Promise<string | null> {
  const db = await getDb();
  const [fila] = await db
    .select()
    .from(sucursales)
    .where(eq(sucursales.id, sucursalId))
    .limit(1);

  if (!fila?.mpAccessToken) return null;
  if (!fila.mpRefreshToken) return fila.mpAccessToken;

  const vence = fila.mpTokenVenceEn?.getTime() ?? 0;
  if (vence - Date.now() > MARGEN_RENOVACION_MS) return fila.mpAccessToken;

  return renovarToken(fila.id, fila.mpRefreshToken);
}

/**
 * Pide un token nuevo con el refresh.
 *
 * Si Mercado Pago contesta 400 o 401, el permiso se revocó del otro lado —el
 * dueño desconectó la app desde su cuenta— y el refresh no va a volver a
 * andar. En ese caso se BORRAN las credenciales: dejarlas puestas haría que
 * cada venta intente renovar y falle, y la pantalla seguiría diciendo
 * "conectado" cuando no lo está.
 */
async function renovarToken(
  sucursalId: string,
  refresh: string,
): Promise<string | null> {
  const appId = process.env.MP_APP_ID;
  const secreto = process.env.MP_CLIENT_SECRET;
  if (!appId || !secreto) {
    console.error("[mp] faltan MP_APP_ID o MP_CLIENT_SECRET");
    return null;
  }

  const db = await getDb();

  try {
    const respuesta = await fetch(`${MP}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: secreto,
        grant_type: "refresh_token",
        refresh_token: refresh,
      }),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => "");
      console.error("[mp] no se pudo renovar:", respuesta.status, detalle);

      if (respuesta.status === 400 || respuesta.status === 401) {
        await db
          .update(sucursales)
          .set({
            mpAccessToken: null,
            mpRefreshToken: null,
            mpTokenVenceEn: null,
          })
          .where(eq(sucursales.id, sucursalId));
      }
      return null;
    }

    const datos = await respuesta.json();
    await db
      .update(sucursales)
      .set({
        mpAccessToken: datos.access_token,
        mpRefreshToken: datos.refresh_token ?? refresh,
        mpTokenVenceEn: new Date(Date.now() + datos.expires_in * 1000),
      })
      .where(eq(sucursales.id, sucursalId));

    return datos.access_token as string;
  } catch (error) {
    console.error("[mp] falló la renovación:", error);
    return null;
  }
}

/** Una llamada a la API, con el error de Mercado Pago a la vista en el log. */
async function pedir(
  token: string,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown; idempotencia?: string } = {},
): Promise<Record<string, unknown>> {
  const cabeceras: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };
  // Obligatoria al crear, cancelar y reembolsar: es lo que evita cobrar dos
  // veces si la petición se reintenta.
  if (opciones.idempotencia) {
    cabeceras["X-Idempotency-Key"] = opciones.idempotencia;
  }

  const respuesta = await fetch(`${MP}${ruta}`, {
    method: opciones.metodo ?? "POST",
    headers: cabeceras,
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
    // Un mostrador no puede quedarse esperando: si Mercado Pago no contesta,
    // hay que poder cobrar en efectivo y seguir atendiendo.
    signal: AbortSignal.timeout(12_000),
  });

  const texto = await respuesta.text();
  const datos = texto ? JSON.parse(texto) : {};

  if (!respuesta.ok) {
    console.error(`[mp] ${opciones.metodo ?? "POST"} ${ruta}`, respuesta.status, texto);
    throw new MercadoPagoError(
      typeof datos.message === "string"
        ? datos.message
        : `Mercado Pago contestó ${respuesta.status}`,
    );
  }
  return datos;
}

/**
 * Los montos viajan como texto con dos decimales ("50.00"), no como número.
 * Acá la plata vive en centavos enteros, así que la conversión pasa por un solo
 * lugar: redondear mal un peso en una API de cobros es cobrar mal.
 */
function aMonto(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

export type CajaCreada = {
  storeId: string;
  posId: string;
  externalPosId: string;
  /** la imagen del QR para imprimir y pegar en el mostrador */
  qrImagen: string | null;
};

/**
 * Crea del lado de Mercado Pago la sucursal y la caja, y devuelve el QR.
 *
 * Se hace UNA vez por sucursal. El QR que sale de acá es el papel que se pega
 * en la pared: mientras la caja exista, ese mismo papel sirve para todas las
 * ventas.
 */
export async function crearCaja(
  sucursal: Sucursal,
  ubicacion: {
    calle: string;
    numero: string;
    ciudad: string;
    provincia: string;
    latitud: number;
    longitud: number;
  },
): Promise<CajaCreada> {
  const token = await tokenDeSucursal(sucursal.id);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada.");
  if (!sucursal.mpUserId) {
    throw new MercadoPagoError("Falta el usuario de Mercado Pago.");
  }

  // Los ids externos los elegimos nosotros y son la llave con la que Mercado
  // Pago encuentra la caja. Salen del id de la sucursal para que no haya dos
  // iguales ni haga falta inventarlos a mano.
  const externalStoreId = `osito-${sucursal.id.slice(0, 8)}`;
  const externalPosId = `${externalStoreId}-caja1`;

  /*
   * La dirección NO es decorativa: Mercado Pago la usa para los impuestos de
   * la venta, así que las coordenadas tienen que ser las del local de verdad.
   */
  const tienda = await pedir(token, `/users/${sucursal.mpUserId}/stores`, {
    cuerpo: {
      name: sucursal.nombre,
      external_id: externalStoreId,
      location: {
        street_name: ubicacion.calle,
        street_number: ubicacion.numero,
        city_name: ubicacion.ciudad,
        state_name: ubicacion.provincia,
        latitude: ubicacion.latitud,
        longitude: ubicacion.longitud,
      },
    },
  });

  const caja = await pedir(token, "/v2/pos", {
    idempotencia: externalPosId,
    cuerpo: {
      name: `${sucursal.nombre} — mostrador`,
      store_id: String(tienda.id),
      external_id: externalPosId,
      // "pdv" es el modo atendido: hay alguien del otro lado del mostrador.
      config: { qr: { operating_mode: "pdv" } },
    },
  });

  const qr = caja.qr_response as { image?: string } | undefined;

  return {
    storeId: String(tienda.id),
    posId: String(caja.id),
    externalPosId,
    qrImagen: qr?.image ?? null,
  };
}

export type OrdenCreada = { ordenId: string; vence: string | null };

/**
 * Pone un monto en el QR de esa caja.
 *
 * A partir de acá y hasta que venza, quien escanee el papel ve ESTE importe.
 * Por eso quien llame tiene que cancelar la orden anterior antes de crear otra:
 * la documentación no dice qué pasa con dos órdenes abiertas a la vez en la
 * misma caja, y no es algo para averiguar con la plata de un cliente.
 */
export async function crearOrden(
  sucursal: Sucursal,
  entrada: {
    totalCentavos: number;
    referencia: string;
    /** cuántos minutos espera antes de vencer sola */
    minutos?: number;
  },
): Promise<OrdenCreada> {
  const token = await tokenDeSucursal(sucursal.id);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada.");
  if (!sucursal.mpExternalPosId) {
    throw new MercadoPagoError("Esa sucursal todavía no tiene el QR creado.");
  }

  const monto = aMonto(entrada.totalCentavos);
  const vence = new Date(
    Date.now() + (entrada.minutos ?? 10) * 60 * 1000,
  ).toISOString();

  const orden = await pedir(token, "/v1/orders", {
    // La referencia es única por venta, así que sirve de llave de
    // idempotencia: si la petición se reintenta, no se crean dos órdenes.
    idempotencia: entrada.referencia,
    cuerpo: {
      type: "qr",
      external_reference: entrada.referencia,
      total_amount: monto,
      expiration_time: vence,
      config: { qr: { external_pos_id: sucursal.mpExternalPosId, mode: "static" } },
      transactions: { payments: [{ amount: monto }] },
    },
  });

  return { ordenId: String(orden.id), vence };
}

/** Saca el monto del QR. Sólo anda si todavía no la pagaron. */
export async function cancelarOrden(
  sucursal: Sucursal,
  ordenId: string,
): Promise<void> {
  const token = await tokenDeSucursal(sucursal.id);
  if (!token) return;
  try {
    await pedir(token, `/v1/orders/${ordenId}/cancel`, {
      idempotencia: `cancelar-${ordenId}`,
    });
  } catch (error) {
    // Cancelar una orden ya pagada da error, y está bien que lo dé: significa
    // que el cliente pagó entre medio. No es motivo para romper lo que sigue.
    console.warn("[mp] no se pudo cancelar", ordenId, error);
  }
}

/** Cómo quedó una orden, preguntándoselo a Mercado Pago. */
export async function consultarOrden(
  sucursal: Sucursal,
  ordenId: string,
): Promise<{ estado: string; detalle: string | null } | null> {
  const token = await tokenDeSucursal(sucursal.id);
  if (!token) return null;
  try {
    const orden = await pedir(token, `/v1/orders/${ordenId}`, { metodo: "GET" });
    return {
      estado: String(orden.status ?? ""),
      detalle: orden.status_detail ? String(orden.status_detail) : null,
    };
  } catch {
    return null;
  }
}

/** Una orden pagada y acreditada de verdad. */
export function estaPagada(estado: string, detalle: string | null): boolean {
  return estado === "processed" && detalle === "accredited";
}

/**
 * Saca de una búsqueda los pagos que HIZO la cuenta (Agus, 08/12: una
 * transferencia de $448.577 a un proveedor aparecía como cobro). La búsqueda
 * de Mercado Pago trae los dos lados; lo que nos importa es lo que entró: el
 * pago cuyo cobrador es la cuenta.
 * Sin `mp_user_id` guardado no se puede saber, y se deja todo como estaba.
 */
async function soloEntrantes(sucursalId: string, crudos: unknown[]): Promise<unknown[]> {
  return separarPorLado(sucursalId, crudos, true);
}

/** Lo que SALIÓ de la cuenta: pagos y transferencias que hizo el kiosco. */
async function soloSalientes(sucursalId: string, crudos: unknown[]): Promise<unknown[]> {
  return separarPorLado(sucursalId, crudos, false);
}

async function separarPorLado(
  sucursalId: string,
  crudos: unknown[],
  entrantes: boolean,
): Promise<unknown[]> {
  const db = await getDb();
  const [fila] = await db
    .select({ cuenta: sucursales.mpUserId })
    .from(sucursales)
    .where(eq(sucursales.id, sucursalId))
    .limit(1);
  const cuenta = fila?.cuenta ? String(fila.cuenta) : null;
  // Sin saber cuál es la cuenta no se puede separar: todo cuenta como cobro.
  if (!cuenta) return entrantes ? crudos : [];
  return crudos.filter(
    (c) => !esMovimientoInterno(c, cuenta) && esEntrante(c, cuenta) === entrantes,
  );
}

/**
 * Plata que la cuenta se pasa a sí misma: ir y volver de una reserva de
 * Mercado Pago (Agus, 17/12: separa $25.000 por día para el alquiler). Llega
 * como `partition_transfer` con la cuenta de pagador y de cobrador, y Mercado
 * Pago lo pinta como un QR pagado: el vigía lo avisaba como cobro y la
 * conciliación lo ponía para facturar. No entró ni salió nada del negocio, así
 * que no va ni de un lado ni del otro.
 * Sólo `partition_transfer`: la transferencia desde un banco al CVU
 * (`account_fund`) también trae la cuenta como pagador, y ésa SÍ es un cobro.
 */
export function esMovimientoInterno(c: unknown, cuenta: string): boolean {
  const p = c as {
    operation_type?: unknown;
    payer?: { id?: unknown } | null;
    collector_id?: unknown;
    collector?: { id?: unknown } | null;
  };
  if (p.operation_type !== "partition_transfer") return false;
  const cobrador = p.collector_id ?? p.collector?.id;
  return (
    p.payer?.id != null &&
    String(p.payer.id) === cuenta &&
    cobrador != null &&
    String(cobrador) === cuenta
  );
}

function esEntrante(c: unknown, cuenta: string): boolean {
  const p = c as { collector_id?: unknown; collector?: { id?: unknown } | null };
  // Lo que entra trae `collector_id` = la cuenta. Lo que sale no trae
  // `collector_id` y su `collector.id` es el de quien lo recibió (visto el
  // 08/12 con un cobro de $1.900 y la salida de $448.577). Ojo: NO se mira
  // el pagador: las transferencias desde un banco al CVU vienen con la
  // propia cuenta como pagador, y son cobros.
  if (p.collector_id != null) return String(p.collector_id) === cuenta;
  if (p.collector?.id != null) return String(p.collector.id) === cuenta;
  return true;
}

/**
 * Los cobros que entraron a la cuenta de esa sucursal desde `desde`, los más
 * nuevos primero: QR, posnet y transferencias al alias.
 *
 * Mercado Pago no tiene aviso (webhook) para las transferencias que recibe una
 * cuenta: por eso esto se consulta mientras una venta espera, en vez de
 * esperar que nos avisen. Devuelve los pagos tal cual vienen; leerlos es de
 * `leerPagoMp()` en `conciliacion.ts`.
 */
export async function buscarPagosRecientes(
  sucursalId: string,
  desde: Date,
): Promise<unknown[]> {
  const token = await tokenDeSucursal(sucursalId);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada a Mercado Pago.");
  const parametros = new URLSearchParams({
    sort: "date_created",
    criteria: "desc",
    range: "date_created",
    begin_date: desde.toISOString(),
    end_date: new Date(Date.now() + 60_000).toISOString(),
    limit: "50",
  });
  const datos = await pedir(token, `/v1/payments/search?${parametros}`, {
    metodo: "GET",
  });
  return soloEntrantes(sucursalId, Array.isArray(datos.results) ? datos.results : []);
}

/**
 * Todos los cobros de la cuenta entre dos momentos, paginando: un día con
 * movimiento pasa de los 50 que trae una página. Tope de 1000 por las dudas.
 */
export async function buscarPagosEntre(
  sucursalId: string,
  desde: Date,
  hasta: Date,
): Promise<unknown[]> {
  return soloEntrantes(sucursalId, await traerPagosEntre(sucursalId, desde, hasta));
}

/**
 * Lo que la cuenta PAGÓ entre dos momentos (a proveedores, a la familia, lo
 * que sea): el reverso de `buscarPagosEntre`. Sirve para cargar una compra
 * pagada por Mercado Pago sin que alguien tenga que dictar el monto.
 */
export async function buscarSalidasEntre(
  sucursalId: string,
  desde: Date,
  hasta: Date,
): Promise<unknown[]> {
  // Por tandas de 2 días: la búsqueda pagina hasta 1000 pagos (los más nuevos
  // primero) y un mes de cobros pasa de eso, así que de un solo saque las
  // salidas de los primeros días del mes no aparecían.
  const TANDA_MS = 2 * 86_400_000;
  const tandas: [Date, Date][] = [];
  for (let t = desde.getTime(); t < hasta.getTime(); t += TANDA_MS) {
    tandas.push([new Date(t), new Date(Math.min(t + TANDA_MS, hasta.getTime()))]);
  }
  const todos: unknown[] = [];
  const vistos = new Set<string>();
  // De a 4 en paralelo: no es plata ni escritura, pero tampoco hay que pegarle
  // 30 pedidos juntos a Mercado Pago.
  for (let i = 0; i < tandas.length; i += 4) {
    const lote = await Promise.all(tandas.slice(i, i + 4).map(([d, h]) => traerPagosEntre(sucursalId, d, h)));
    for (const pagos of lote) {
      for (const p of pagos) {
        const id = String((p as { id?: unknown }).id ?? "");
        if (id && vistos.has(id)) continue;
        if (id) vistos.add(id);
        todos.push(p);
      }
    }
  }
  return soloSalientes(sucursalId, todos);
}

async function traerPagosEntre(
  sucursalId: string,
  desde: Date,
  hasta: Date,
): Promise<unknown[]> {
  const token = await tokenDeSucursal(sucursalId);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada a Mercado Pago.");
  const todos: unknown[] = [];
  for (let offset = 0; offset < 1000; offset += 50) {
    const parametros = new URLSearchParams({
      sort: "date_created",
      criteria: "desc",
      range: "date_created",
      begin_date: desde.toISOString(),
      end_date: hasta.toISOString(),
      limit: "50",
      offset: String(offset),
    });
    const datos = await pedir(token, `/v1/payments/search?${parametros}`, { metodo: "GET" });
    const pagina = Array.isArray(datos.results) ? datos.results : [];
    todos.push(...pagina);
    if (pagina.length < 50) break;
  }
  return todos;
}

/** Un pago puntual, para verificarlo antes de cargarlo como venta. */
export async function obtenerPago(sucursalId: string, mpId: string): Promise<unknown> {
  const token = await tokenDeSucursal(sucursalId);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada a Mercado Pago.");
  const pago = await pedir(token, `/v1/payments/${encodeURIComponent(mpId)}`, { metodo: "GET" });
  const [entrante] = await soloEntrantes(sucursalId, [pago]);
  if (!entrante) {
    const interno = (pago as { operation_type?: unknown }).operation_type === "partition_transfer";
    throw new MercadoPagoError(
      interno
        ? "Ese movimiento es de la cuenta a su reserva (o al revés): no es un cobro."
        : "Ese pago salió de la cuenta: no es un cobro.",
    );
  }
  return entrante;
}

/**
 * Reporte de liberación de dinero (`release_report`), asíncrono.
 *
 * Por qué: `/v1/payments/search` NO lista las transferencias a una cuenta de
 * banco (CBU). Esas salen en el reporte de liberaciones como filas `payout`.
 * No encontré un endpoint síncrono de movimientos en la documentación pública
 * (`/v1/account/movements` etc. no figuran), por eso se usa el reporte:
 *   POST /v1/account/release_report         → pide generarlo (202)
 *   GET  /v1/account/release_report/list    → reportes hechos (file_name, status)
 *   GET  /v1/account/release_report/{file}  → baja el CSV
 * Limitaciones: tarda minutos en generarse (la primera consulta de un rango
 * sólo lo pide), el CSV sólo trae lo liberado hasta que se generó, y el nombre
 * de las columnas no está del todo documentado (el parser es tolerante).
 */
export type ReporteDeLiberaciones =
  | { estado: "listo"; csv: string }
  | { estado: "pedido" | "generando"; aviso: string };

export async function reporteDeLiberaciones(
  sucursalId: string,
  desde: Date,
  hasta: Date,
): Promise<ReporteDeLiberaciones> {
  const token = await tokenDeSucursal(sucursalId);
  if (!token) throw new MercadoPagoError("Esa sucursal no está conectada a Mercado Pago.");
  // Un reporte sirve si cubre el rango y se generó después de lo que buscamos
  // (con 15 min de margen para lo de hoy).
  const corte = Math.min(hasta.getTime(), Date.now() - 15 * 60_000);
  // Mercado Pago no genera reportes hacia el futuro: para el día de hoy, el
  // rango termina AHORA. Comparar contra la medianoche haría que ningún reporte
  // de hoy «cubra» el rango y se pediría uno nuevo en cada consulta.
  const finReal = new Date(Math.min(hasta.getTime(), Date.now()));
  const lista = await pedirLista(token, "/v1/account/release_report/list");
  const { listo, generando, resumen } = elegirReporte(
    lista,
    desde.getTime(),
    Math.min(finReal.getTime(), corte),
    corte,
  );
  if (listo) {
    const respuesta = await fetch(
      `${MP}/v1/account/release_report/${encodeURIComponent(listo)}`,
      { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) },
    );
    if (!respuesta.ok) {
      throw new MercadoPagoError(`No pude bajar el reporte (Mercado Pago contestó ${respuesta.status}).`);
    }
    return { estado: "listo", csv: await respuesta.text() };
  }
  if (generando) {
    return { estado: "generando", aviso: `El reporte de transferencias a bancos se está generando: probá de nuevo en unos minutos. (${resumen})` };
  }
  await pedir(token, "/v1/account/release_report", {
    // Un día de más para atrás, por si Mercado Pago acomoda las fechas: lo que
    // sobra lo descarta `salidasDelReporte`.
    // Sin milisegundos: con «.000Z» Mercado Pago contesta «Must specify
    // begin_date parameter».
    cuerpo: { begin_date: sinMilisegundos(new Date(desde.getTime() - 86_400_000)), end_date: sinMilisegundos(finReal) },
  });
  return { estado: "pedido", aviso: `Pedí el reporte de transferencias a bancos a Mercado Pago: tarda unos minutos, probá de nuevo. (${resumen})` };
}

async function pedirLista(token: string, ruta: string): Promise<unknown[]> {
  const respuesta = await fetch(`${MP}${ruta}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!respuesta.ok) {
    throw new MercadoPagoError(`Mercado Pago contestó ${respuesta.status} al listar reportes.`);
  }
  const datos = await respuesta.json();
  return Array.isArray(datos) ? datos : Array.isArray(datos?.results) ? datos.results : [];
}

function sinMilisegundos(fecha: Date): string {
  return fecha.toISOString().replace(/\.\d{3}Z$/, "Z");
}
