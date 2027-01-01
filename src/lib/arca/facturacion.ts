import "server-only";

import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, desc } from "drizzle-orm";
import forge from "node-forge";
import { getDb } from "@/db/client";
import { arcaConfig, cobrosMp, facturas, ventas, type Factura } from "@/db/schema";
import type { AmbienteArca } from "./endpoints";
import { estadoDelTope, INICIO_ACTIVIDAD } from "@/lib/monotributo";
import { ArcaYaAutenticadoError, pedirTicketDeAcceso } from "./wsaa";
import {
  ArcaSinRespuestaError,
  fecaeSolicitar,
  fecompConsultar,
  fecompUltimoAutorizado,
  feDummy,
  feParamGetPtosVenta,
  type AuthWsfe,
} from "./wsfe";

/**
 * Factura electrónica del kiosco (Agus, 09/12).
 *
 * Cada cobro de Mercado Pago que quedó con su venta lleva una Factura C a
 * Consumidor Final por lo que entró. La hace el vigía cada minuto
 * (`facturarPendientes`), desde que se prende (`facturar_desde`): lo de antes
 * no se factura solo.
 *
 * Qué se manda y por qué:
 * - Clase C (tipo 11): la CUIT es monotributo. Sin IVA discriminado: neto =
 *   total, IVA 0.
 * - Concepto 1 (productos), receptor «Consumidor Final» sin identificar (doc
 *   99, número 0, condición IVA 5). Es lo que es un cliente de kiosco.
 * - La fecha es la de HOY (Argentina), no la del cobro: ARCA exige que cada
 *   factura tenga fecha igual o posterior a la anterior del mismo punto de
 *   venta, y un cobro asociado tarde rompería el orden.
 *
 * Para no facturar dos veces la misma plata: la fila se guarda «incierta» con
 * su número ANTES de pedir el CAE. Si ARCA no contesta, la próxima vuelta
 * consulta ese número (`FECompConsultar`) antes de pedir otro.
 */

export const FACTURA_C = 11;
const CONSUMIDOR_FINAL = 5;
const ALIAS_CERTIFICADO = "elosito";

/** Dígito verificador de la CUIT. Exportado para los tests. */
export function cuitValida(cuit: string): boolean {
  if (!/^\d{11}$/.test(cuit)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((t, p, i) => t + p * Number(cuit[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(cuit[10]);
}

/** El día argentino como AAAA-MM-DD. */
function hoyArgentina(ahora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(ahora);
}

function aAAAAMMDD(iso: string): string {
  return iso.replaceAll("-", "");
}

function deAAAAMMDD(s: string | undefined): string | null {
  return s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
}

/** La clave privada y el pedido de certificado (CSR) que pide ARCA. */
function generarClaveYPedido(cuit: string, nombre: string): { clave: string; pedido: string } {
  const par = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = par.publicKey;
  csr.setSubject([
    { shortName: "C", value: "AR" },
    { shortName: "O", value: nombre },
    { shortName: "CN", value: ALIAS_CERTIFICADO },
    { name: "serialNumber", value: `CUIT ${cuit}` },
  ]);
  csr.sign(par.privateKey, forge.md.sha256.create());
  return {
    clave: forge.pki.privateKeyToPem(par.privateKey),
    pedido: forge.pki.certificationRequestToPem(csr),
  };
}

async function leerConfig() {
  const db = await getDb();
  const [fila] = await db.select().from(arcaConfig).where(eq(arcaConfig.id, 1));
  return fila ?? null;
}

/**
 * Lo que se puede mostrar de la configuración. La clave privada y el ticket
 * NO salen de acá.
 */
export async function estadoArca() {
  const c = await leerConfig();
  if (!c) return { configurada: false as const };
  let certificadoVence: string | null = null;
  if (c.certificado) {
    try {
      certificadoVence = forge.pki.certificateFromPem(c.certificado).validity.notAfter.toISOString();
    } catch {
      certificadoVence = null;
    }
  }
  const db = await getDb();
  const ultimas = await db
    .select()
    .from(facturas)
    .orderBy(desc(facturas.creadoEn))
    .limit(5);
  return {
    configurada: true as const,
    cuit: c.cuit,
    puntoVenta: c.puntoVenta,
    ambiente: c.ambiente,
    alias: ALIAS_CERTIFICADO,
    pedidoCertificado: c.pedidoCertificado,
    tieneCertificado: Boolean(c.certificado),
    certificadoVence,
    facturarDesde: c.facturarDesde?.toISOString() ?? null,
    ultimas: ultimas.map(resumenFactura),
  };
}

/**
 * Crea la configuración (y con ella la clave y el pedido de certificado) o
 * cambia el punto de venta. La CUIT no se cambia una vez que hay certificado:
 * el certificado es de esa CUIT.
 */
export async function configurar(datos: {
  cuit: string;
  nombre?: string;
  puntoVenta?: number | null;
  ambiente?: AmbienteArca;
}) {
  const cuit = String(datos.cuit).replace(/\D/g, "");
  if (!cuitValida(cuit)) throw new Error(`La CUIT ${datos.cuit} no es válida (no da el dígito verificador)`);
  const pv = datos.puntoVenta == null ? null : Number(datos.puntoVenta);
  if (pv != null && (!Number.isInteger(pv) || pv < 1 || pv > 99998)) {
    throw new Error("El punto de venta es un número entre 1 y 99998");
  }
  const db = await getDb();
  const hay = await leerConfig();
  if (!hay) {
    const { clave, pedido } = generarClaveYPedido(cuit, datos.nombre?.trim() || "El Osito");
    await db
      .insert(arcaConfig)
      .values({
        id: 1,
        cuit,
        puntoVenta: pv,
        ambiente: datos.ambiente ?? "produccion",
        clavePrivada: clave,
        pedidoCertificado: pedido,
      })
      .onConflictDoNothing();
    return estadoArca();
  }
  if (hay.cuit !== cuit && hay.certificado) {
    throw new Error("Ya hay un certificado cargado para otra CUIT: no se cambia la CUIT");
  }
  if (hay.cuit !== cuit) {
    // Sin certificado todavía: se rehace el pedido para la CUIT correcta.
    const { clave, pedido } = generarClaveYPedido(cuit, datos.nombre?.trim() || "El Osito");
    await db
      .update(arcaConfig)
      .set({ cuit, clavePrivada: clave, pedidoCertificado: pedido })
      .where(eq(arcaConfig.id, 1));
  }
  await db
    .update(arcaConfig)
    .set({
      ...(datos.puntoVenta !== undefined ? { puntoVenta: pv } : {}),
      ...(datos.ambiente ? { ambiente: datos.ambiente, ticketToken: null, ticketSign: null, ticketVence: null } : {}),
    })
    .where(eq(arcaConfig.id, 1));
  return estadoArca();
}

/** Guarda el certificado que devolvió ARCA, si es de NUESTRA clave. */
export async function cargarCertificado(pem: string) {
  const c = await leerConfig();
  if (!c) throw new Error("Primero hay que configurar la CUIT (configurarArca)");
  const texto = String(pem).trim();
  let cert: forge.pki.Certificate;
  try {
    cert = forge.pki.certificateFromPem(texto);
  } catch {
    throw new Error("Eso no es un certificado (tiene que empezar con -----BEGIN CERTIFICATE-----)");
  }
  const clave = forge.pki.privateKeyFromPem(c.clavePrivada) as forge.pki.rsa.PrivateKey;
  const publica = cert.publicKey as forge.pki.rsa.PublicKey;
  if (publica.n.compareTo(clave.n) !== 0) {
    throw new Error("El certificado no corresponde al pedido que generó la app: subí el pedido de certificado de El Osito");
  }
  const db = await getDb();
  await db
    .update(arcaConfig)
    .set({ certificado: texto, ticketToken: null, ticketSign: null, ticketVence: null })
    .where(eq(arcaConfig.id, 1));
  return estadoArca();
}

type ConfigLista = NonNullable<Awaited<ReturnType<typeof leerConfig>>> & {
  certificado: string;
  puntoVenta: number;
};

async function configLista(): Promise<ConfigLista> {
  const c = await leerConfig();
  if (!c) throw new Error("La facturación no está configurada");
  if (!c.certificado) throw new Error("Falta cargar el certificado de ARCA");
  if (!c.puntoVenta) throw new Error("Falta el punto de venta");
  return c as ConfigLista;
}

/** Token y sign vigentes: el guardado si le quedan más de 10 min, si no uno nuevo. */
async function autenticacion(c: ConfigLista): Promise<AuthWsfe> {
  const margen = Date.now() + 10 * 60_000;
  if (c.ticketToken && c.ticketSign && c.ticketVence && c.ticketVence.getTime() > margen) {
    return { token: c.ticketToken, sign: c.ticketSign, cuit: c.cuit };
  }
  try {
    const ta = await pedirTicketDeAcceso({
      certificadoPem: c.certificado,
      clavePem: c.clavePrivada,
      ambiente: c.ambiente as AmbienteArca,
    });
    const db = await getDb();
    await db
      .update(arcaConfig)
      .set({ ticketToken: ta.token, ticketSign: ta.sign, ticketVence: ta.expiraEn })
      .where(eq(arcaConfig.id, 1));
    return { token: ta.token, sign: ta.sign, cuit: c.cuit };
  } catch (error) {
    if (error instanceof ArcaYaAutenticadoError) {
      throw new Error(
        "ARCA dice que ya hay un ticket vigente para este certificado y no lo tenemos guardado: hay que esperar a que venza (hasta 12 h)",
      );
    }
    throw error;
  }
}

/**
 * Prueba la conexión SIN facturar: estado de ARCA, ticket, puntos de venta
 * habilitados y último número de Factura C del punto de venta.
 */
export async function probarConexion() {
  const c = await configLista();
  const ambiente = c.ambiente as AmbienteArca;
  const servidores = await feDummy(ambiente);
  const auth = await autenticacion(c);
  const puntos = await feParamGetPtosVenta(ambiente, auth);
  const ultimo = await fecompUltimoAutorizado(ambiente, auth, c.puntoVenta, FACTURA_C);
  const habilitado = puntos.find((p) => p.nro === c.puntoVenta);
  return {
    servidores,
    puntosDeVenta: puntos,
    puntoVenta: c.puntoVenta,
    puntoVentaHabilitado: Boolean(habilitado && !habilitado.bloqueado && !habilitado.deBaja),
    ultimaFacturaC: ultimo,
  };
}

/** Prende la facturación automática desde ahora (o desde la fecha dada). */
export async function prender(desde?: string | null) {
  await configLista();
  const cuando = desde ? new Date(desde) : new Date();
  if (Number.isNaN(cuando.getTime())) throw new Error("Fecha inválida");
  const db = await getDb();
  await db.update(arcaConfig).set({ facturarDesde: cuando }).where(eq(arcaConfig.id, 1));
  return estadoArca();
}

export async function apagar() {
  const db = await getDb();
  await db.update(arcaConfig).set({ facturarDesde: null }).where(eq(arcaConfig.id, 1));
  return estadoArca();
}

type CobroAFacturar = { id: string; ventaId: string | null; montoCentavos: number };

/**
 * Emite (o termina de emitir) la factura de UN cobro. Si ya está emitida,
 * la devuelve sin tocar nada.
 */
async function emitir(c: ConfigLista, cobro: CobroAFacturar): Promise<Factura> {
  const db = await getDb();
  const ambiente = c.ambiente as AmbienteArca;
  const [previa] = await db.select().from(facturas).where(eq(facturas.cobroId, cobro.id));
  if (previa?.estado === "emitida") return previa;

  const auth = await autenticacion(c);
  const importe = cobro.montoCentavos / 100;

  // Un pedido anterior que quedó sin respuesta: ¿se autorizó ese número?
  if (previa?.estado === "incierta" && previa.numero) {
    const consulta = await fecompConsultar(ambiente, auth, previa.tipo, previa.puntoVenta, previa.numero);
    if (consulta.existe && consulta.cae && Math.abs((consulta.impTotal ?? 0) - importe) < 0.005) {
      const [lista] = await db
        .update(facturas)
        .set({
          estado: "emitida",
          cae: consulta.cae,
          caeVence: deAAAAMMDD(consulta.caeVto),
          error: null,
          actualizadoEn: new Date(),
        })
        .where(eq(facturas.id, previa.id))
        .returning();
      return lista;
    }
    if (consulta.existe) {
      // Ese número lo usó otra cosa: no es nuestra factura. Se pide otro.
    }
  }

  const ultimo = await fecompUltimoAutorizado(ambiente, auth, c.puntoVenta, FACTURA_C);
  const numero = ultimo + 1;
  const fecha = hoyArgentina();

  const datos = {
    cobroId: cobro.id,
    ventaId: cobro.ventaId,
    tipo: FACTURA_C,
    puntoVenta: c.puntoVenta,
    numero,
    fecha,
    importeCentavos: cobro.montoCentavos,
    estado: "incierta",
    cae: null,
    caeVence: null,
    error: null,
    ambiente,
    actualizadoEn: new Date(),
  };
  const [fila] = previa
    ? await db.update(facturas).set(datos).where(eq(facturas.id, previa.id)).returning()
    : await db.insert(facturas).values(datos).returning();

  let respuesta;
  try {
    respuesta = await fecaeSolicitar(ambiente, {
      auth,
      ptoVta: c.puntoVenta,
      cbteTipo: FACTURA_C,
      detalle: {
        concepto: 1,
        docTipo: 99,
        docNro: "0",
        cbteDesde: numero,
        cbteHasta: numero,
        cbteFch: aAAAAMMDD(fecha),
        impTotal: importe,
        impTotConc: 0,
        impNeto: importe,
        impOpEx: 0,
        impTrib: 0,
        impIva: 0,
        condicionIvaReceptorId: CONSUMIDOR_FINAL,
      },
    });
  } catch (error) {
    if (error instanceof ArcaSinRespuestaError) {
      const [igual] = await db
        .update(facturas)
        .set({ error: error.message, actualizadoEn: new Date() })
        .where(eq(facturas.id, fila.id))
        .returning();
      return igual;
    }
    const [mal] = await db
      .update(facturas)
      .set({ estado: "rechazada", error: error instanceof Error ? error.message : String(error), actualizadoEn: new Date() })
      .where(eq(facturas.id, fila.id))
      .returning();
    return mal;
  }

  if (respuesta.resultado === "A" && respuesta.cae) {
    const [lista] = await db
      .update(facturas)
      .set({
        estado: "emitida",
        numero: respuesta.numero ?? numero,
        cae: respuesta.cae,
        caeVence: deAAAAMMDD(respuesta.caeVto),
        error: respuesta.observaciones.length
          ? respuesta.observaciones.map((o) => `${o.code}: ${o.msg}`).join(" · ")
          : null,
        actualizadoEn: new Date(),
      })
      .where(eq(facturas.id, fila.id))
      .returning();
    return lista;
  }
  const motivo = [...respuesta.errores, ...respuesta.observaciones].map((m) => `${m.code}: ${m.msg}`).join(" · ");
  const [rechazada] = await db
    .update(facturas)
    .set({ estado: "rechazada", error: motivo || "ARCA rechazó la factura sin decir por qué", actualizadoEn: new Date() })
    .where(eq(facturas.id, fila.id))
    .returning();
  return rechazada;
}

/** Factura UN cobro a mano (por su id de Mercado Pago), esté o no prendida la automática. */
export async function facturarCobro(mpId: string) {
  const c = await configLista();
  const db = await getDb();
  const [cobro] = await db
    .select({ id: cobrosMp.id, ventaId: cobrosMp.ventaId, montoCentavos: cobrosMp.montoCentavos, estado: cobrosMp.estado })
    .from(cobrosMp)
    .where(eq(cobrosMp.mpId, String(mpId)));
  if (!cobro) throw new Error(`No tengo el cobro ${mpId}`);
  if (cobro.estado !== "approved") throw new Error("Ese cobro no está aprobado");
  return resumenFactura(await conCandado(() => emitir(c, cobro)));
}

/** Las facturas se piden de a una: dos a la vez pedirían el mismo número. */
async function conCandado<T>(fn: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as { __arcaCola?: Promise<unknown> };
  const antes = g.__arcaCola ?? Promise.resolve();
  const ahora = antes.catch(() => undefined).then(fn);
  g.__arcaCola = ahora;
  return ahora;
}

/**
 * La vuelta automática (desde el vigía, cada minuto): los cobros con venta
 * desde `facturar_desde` que todavía no tienen factura, más las inciertas.
 * Las rechazadas NO se reintentan solas: un rechazo de ARCA repetido cada
 * minuto no lo arregla nadie.
 */
export async function facturarPendientes(): Promise<{ emitidas: number; fallidas: number }> {
  const c = await leerConfig();
  if (!c?.facturarDesde || !c.certificado || !c.puntoVenta) return { emitidas: 0, fallidas: 0 };
  const lista = c as ConfigLista;
  const db = await getDb();
  const pendientes = await db
    .select({ id: cobrosMp.id, ventaId: cobrosMp.ventaId, montoCentavos: cobrosMp.montoCentavos })
    .from(cobrosMp)
    .leftJoin(facturas, eq(facturas.cobroId, cobrosMp.id))
    .where(
      and(
        isNotNull(cobrosMp.ventaId),
        eq(cobrosMp.estado, "approved"),
        isNull(cobrosMp.ignoradoEn),
        gte(cobrosMp.fechaEn, c.facturarDesde),
        or(isNull(facturas.id), eq(facturas.estado, "incierta")),
      ),
    )
    .orderBy(asc(cobrosMp.fechaEn))
    .limit(20);
  let emitidas = 0;
  let fallidas = 0;
  for (const cobro of pendientes) {
    try {
      const f = await conCandado(() => emitir(lista, cobro));
      if (f.estado === "emitida") emitidas++;
      else fallidas++;
    } catch (error) {
      fallidas++;
      console.error("[arca] no pude facturar el cobro", cobro.id, error);
      // Si falla la autenticación o ARCA está caído, no tiene sentido seguir.
      break;
    }
  }
  return { emitidas, fallidas };
}

/**
 * Otra vuelta para las rechazadas, a pedido y cuando ya se arregló lo que las
 * frenaba (28 al 31/12/2026: el domicilio fiscal, 123 de un saque). De la más
 * vieja a la más nueva, sólo las que siguen siendo una venta: se saltean la
 * anulada, el cobro que ya no está aprobado y el marcado «no era venta». Al
 * primer rechazo frena: si ARCA sigue diciendo que no, no lo arregla insistir.
 * Va por tandas de menos de un minuto (lo que aguanta el pedido): `quedan` dice
 * si hay que volver a llamarla.
 */
export async function reintentarRechazadas(tope = 30) {
  const c = await configLista();
  const db = await getDb();
  const filas = await db
    .select({ id: cobrosMp.id, ventaId: cobrosMp.ventaId, montoCentavos: cobrosMp.montoCentavos })
    .from(facturas)
    .innerJoin(cobrosMp, eq(facturas.cobroId, cobrosMp.id))
    .innerJoin(ventas, eq(cobrosMp.ventaId, ventas.id))
    .where(
      and(
        eq(facturas.estado, "rechazada"),
        eq(cobrosMp.estado, "approved"),
        isNull(cobrosMp.ignoradoEn),
        isNull(ventas.anuladoEn),
      ),
    )
    .orderBy(asc(cobrosMp.fechaEn));

  const corte = Date.now() + 35_000;
  let emitidas = 0;
  let centavos = 0;
  let error: string | null = null;
  for (const cobro of filas.slice(0, Math.max(1, Math.min(200, Math.trunc(tope) || 1)))) {
    if (Date.now() > corte) break;
    const f = await conCandado(() => emitir(c, cobro));
    if (f.estado !== "emitida") {
      error = f.error ?? "ARCA no la autorizó";
      break;
    }
    emitidas++;
    centavos += f.importeCentavos;
  }
  return { emitidas, centavos, quedan: filas.length - emitidas, error };
}

/** Link del QR de ARCA (RG 4892) de una factura emitida. */
export function urlDelQr(f: Factura, cuit: string): string | null {
  if (f.estado !== "emitida" || !f.cae || !f.numero) return null;
  const json = JSON.stringify({
    ver: 1,
    fecha: f.fecha,
    cuit: Number(cuit),
    ptoVta: f.puntoVenta,
    tipoCmp: f.tipo,
    nroCmp: f.numero,
    importe: f.importeCentavos / 100,
    moneda: "PES",
    ctz: 1,
    tipoDocRec: 99,
    nroDocRec: 0,
    tipoCodAut: "E",
    codAut: Number(f.cae),
  });
  return `https://www.arca.gob.ar/fe/qr/?p=${Buffer.from(json, "utf8").toString("base64")}`;
}

function resumenFactura(f: Factura) {
  return {
    id: f.id,
    cobroId: f.cobroId,
    ventaId: f.ventaId,
    comprobante: f.numero
      ? `C ${String(f.puntoVenta).padStart(5, "0")}-${String(f.numero).padStart(8, "0")}`
      : null,
    fecha: f.fecha,
    importeCentavos: f.importeCentavos,
    estado: f.estado,
    cae: f.cae,
    caeVence: f.caeVence,
    error: f.error,
    ambiente: f.ambiente,
  };
}

/** Las facturas de un día (AAAA-MM-DD; hoy si no se dice), con su link de QR. */
export async function listarFacturas(fecha?: string | null) {
  const dia = fecha || hoyArgentina();
  const c = await leerConfig();
  const db = await getDb();
  const filas = await db.select().from(facturas).where(eq(facturas.fecha, dia)).orderBy(asc(facturas.numero));
  return filas.map((f) => ({ ...resumenFactura(f), qr: c ? urlDelQr(f, c.cuit) : null }));
}

/**
 * Las facturas entre dos días (AAAA-MM-DD, inclusive; null = sin límite), de
 * la más nueva a la más vieja, con la hora en que se hicieron.
 */
export async function facturasEntre(desde: string | null, hasta: string | null) {
  const db = await getDb();
  const filtros = [];
  if (desde) filtros.push(gte(facturas.fecha, desde));
  if (hasta) filtros.push(lte(facturas.fecha, hasta));
  const filas = await db
    .select()
    .from(facturas)
    .where(filtros.length ? and(...filtros) : undefined)
    .orderBy(desc(facturas.creadoEn));
  return filas.map((f) => ({ ...resumenFactura(f), hora: f.creadoEn }));
}

/** Las facturas EMITIDAS pedidas, en orden de número: lo que va al PDF. */
export async function facturasParaImprimir(filtro: { ids?: string[]; desde?: string | null; hasta?: string | null }) {
  const db = await getDb();
  const filtros = [eq(facturas.estado, "emitida")];
  if (filtro.ids) {
    const ids = filtro.ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!ids.length) return [];
    filtros.push(inArray(facturas.id, ids));
  }
  if (filtro.desde) filtros.push(gte(facturas.fecha, filtro.desde));
  if (filtro.hasta) filtros.push(lte(facturas.fecha, filtro.hasta));
  return db
    .select()
    .from(facturas)
    .where(and(...filtros))
    .orderBy(asc(facturas.puntoVenta), asc(facturas.numero));
}

/**
 * Cuánto se facturó entre dos días (AAAA-MM-DD, inclusive; null = sin
 * límite): las EMITIDAS suman; las rechazadas y las inciertas se cuentan
 * aparte, porque no son plata facturada (todavía). Con el desglose por día.
 * Sin QR ni filas: es para contestar «¿cuánto vamos?» sin traer todo.
 */
export async function totalFacturado(desde?: string | null, hasta?: string | null) {
  const db = await getDb();
  const filtros = [];
  if (desde) filtros.push(gte(facturas.fecha, desde));
  if (hasta) filtros.push(lte(facturas.fecha, hasta));
  const filas = await db
    .select({ fecha: facturas.fecha, estado: facturas.estado, importe: facturas.importeCentavos, numero: facturas.numero })
    .from(facturas)
    .where(filtros.length ? and(...filtros) : undefined);
  const porDia = new Map<string, { cantidad: number; centavos: number }>();
  let cantidad = 0, centavos = 0, primera: number | null = null, ultima: number | null = null;
  const otras = { rechazadas: 0, inciertas: 0 };
  for (const f of filas) {
    if (f.estado !== "emitida") {
      if (f.estado === "rechazada") otras.rechazadas++;
      else otras.inciertas++;
      continue;
    }
    cantidad++;
    centavos += Number(f.importe);
    if (f.numero !== null) {
      primera = primera === null ? f.numero : Math.min(primera, f.numero);
      ultima = ultima === null ? f.numero : Math.max(ultima, f.numero);
    }
    const d = porDia.get(f.fecha) ?? { cantidad: 0, centavos: 0 };
    d.cantidad++;
    d.centavos += Number(f.importe);
    porDia.set(f.fecha, d);
  }
  return {
    desde: desde ?? null,
    hasta: hasta ?? null,
    emitidas: { cantidad, centavos },
    numeros: { primera, ultima },
    ...otras,
    porDia: [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, v]) => ({ dia, ...v })),
  };
}

/**
 * Cuánto del tope del monotributo se lleva usado, con lo FACTURADO del último
 * año (o desde el inicio de actividad) llevado a un año.
 */
export async function topeMonotributo() {
  const hoy = hoyArgentina();
  const haceUnAno = new Date(Date.parse(`${hoy}T12:00:00Z`) - 364 * 86_400_000).toISOString().slice(0, 10);
  const desde = haceUnAno > INICIO_ACTIVIDAD ? haceUnAno : INICIO_ACTIVIDAD;
  const hace30 = new Date(Date.parse(`${hoy}T12:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  const [total, ultimos30] = await Promise.all([totalFacturado(desde, hoy), totalFacturado(hace30, hoy)]);
  const estado = estadoDelTope(total.emitidas.centavos, hoy);
  // El ritmo de los últimos 30 días llevado a un año: lo que daría si sigue
  // así. ARCA promedia desde el inicio; esto avisa antes.
  const ritmoAnualCentavos = Math.round((ultimos30.emitidas.centavos / 30) * 365);
  const ritmoMilesimas = estado.topeAnualCentavos
    ? Math.round((ritmoAnualCentavos / estado.topeAnualCentavos) * 1000)
    : null;
  return { desde, hasta: hoy, ...estado, ritmoAnualCentavos, ritmoMilesimas };
}
