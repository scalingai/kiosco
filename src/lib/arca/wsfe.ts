import "server-only";

/**
 * WSFEv1 — el servicio de factura electrónica de ARCA. Copiado de AppGenda (naviacloud
 * `src/lib/arca/wsfe.ts`), que ya factura en producción. Trae:
 *   · `CondicionIVAReceptorId`, OBLIGATORIO desde el 01/12/2026 (RG 5616,
 *     manual v4.8: sin él, rechazo 10246).
 *   · `CbtesAsoc`, para las notas de crédito.
 *   · `FECompConsultar`, para saber qué pasó con un pedido que quedó sin
 *     respuesta (allá un timeout podía terminar en factura duplicada).
 *   · `FEParamGetCondicionIvaReceptor` y `FEDummy`.
 *
 * El orden de los tags importa (el servicio es .asmx): es el del ejemplo de
 * FECAESolicitar del manual v4.8.
 *
 * `Auth.Cuit` es la CUIT que factura. En el kiosco es la misma del
 * certificado (Agus factura con su propio certificado, sin delegación).
 */

import https from "node:https";
import { ARCA_ENDPOINTS, type AmbienteArca } from "./endpoints";

const NS = "http://ar.gov.afip.dif.FEV1/";

export interface AuthWsfe {
  token: string;
  sign: string;
  /** CUIT del negocio que factura, 11 dígitos. */
  cuit: string;
}

export interface AlicuotaIva {
  /** Id ARCA: 3=0%, 9=2,5%, 8=5%, 4=10,5%, 5=21%, 6=27%. */
  id: number;
  baseImp: number;
  importe: number;
}

export interface ComprobanteAsociado {
  tipo: number;
  ptoVta: number;
  nro: number;
  cuit?: string;
  /** AAAAMMDD */
  cbteFch?: string;
}

export interface DetalleComprobante {
  /** 1 productos, 2 servicios, 3 productos y servicios. */
  concepto: 1 | 2 | 3;
  /** 80 CUIT, 86 CUIL, 96 DNI, 99 sin identificar. */
  docTipo: number;
  docNro: string;
  cbteDesde: number;
  cbteHasta: number;
  /** AAAAMMDD */
  cbteFch: string;
  impTotal: number;
  impTotConc: number;
  impNeto: number;
  impOpEx: number;
  impTrib: number;
  impIva: number;
  /** AAAAMMDD; obligatorias con concepto 2 o 3. */
  fchServDesde?: string;
  fchServHasta?: string;
  fchVtoPago?: string;
  condicionIvaReceptorId: number;
  cbtesAsoc?: ComprobanteAsociado[];
  /** Vacío en la clase C. */
  iva?: AlicuotaIva[];
}

export interface PedidoCae {
  auth: AuthWsfe;
  ptoVta: number;
  cbteTipo: number;
  detalle: DetalleComprobante;
}

export interface MensajeArca {
  code: number;
  msg: string;
}

export interface RespuestaCae {
  resultado: "A" | "R" | "P";
  cae?: string;
  /** AAAAMMDD */
  caeVto?: string;
  numero?: number;
  observaciones: MensajeArca[];
  errores: MensajeArca[];
  raw: string;
}

/**
 * El pedido salió y no hubo respuesta clara (timeout, red, 5xx): ARCA puede
 * haberlo autorizado o no. Quien llama NO reintenta a ciegas: consulta con
 * `fecompConsultar` el número que pidió.
 */
export class ArcaSinRespuestaError extends Error {
  readonly incierto = true;
  constructor(detalle: string) {
    super(`ARCA no respondió: ${detalle}`);
    this.name = "ArcaSinRespuestaError";
  }
}

// ── XML ─────────────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Importes con 2 decimales, como los pide el servicio. */
function m(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function todos(xml: string, nombre: string): string[] {
  const re = new RegExp(`<${nombre}>([\\s\\S]*?)<\\/${nombre}>`, "g");
  return [...xml.matchAll(re)].map((x) => x[1]);
}

function primero(xml: string, nombre: string): string | null {
  const r = xml.match(new RegExp(`<${nombre}>([\\s\\S]*?)<\\/${nombre}>`));
  return r ? r[1] : null;
}

function mensajes(bloque: string | null, envoltorio: "Err" | "Obs" | "Evt"): MensajeArca[] {
  if (!bloque) return [];
  return todos(bloque, envoltorio).map((x) => ({
    code: parseInt(primero(x, "Code") ?? "0", 10),
    msg: primero(x, "Msg") ?? "",
  }));
}

function sobre(operacion: string, cuerpo: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}">
  <soapenv:Header/>
  <soapenv:Body>
  <ar:${operacion}>${cuerpo}
  </ar:${operacion}>
  </soapenv:Body>
</soapenv:Envelope>`;
}

function xmlAuth(a: AuthWsfe): string {
  return `
    <ar:Auth>
    <ar:Token>${a.token}</ar:Token>
    <ar:Sign>${a.sign}</ar:Sign>
    <ar:Cuit>${a.cuit}</ar:Cuit>
    </ar:Auth>`;
}

export function xmlFecaeSolicitar(p: PedidoCae): string {
  const d = p.detalle;
  const servicio = d.concepto === 2 || d.concepto === 3
    ? `
      <ar:FchServDesde>${d.fchServDesde ?? d.cbteFch}</ar:FchServDesde>
      <ar:FchServHasta>${d.fchServHasta ?? d.cbteFch}</ar:FchServHasta>
      <ar:FchVtoPago>${d.fchVtoPago ?? d.cbteFch}</ar:FchVtoPago>`
    : "";
  const asociados = d.cbtesAsoc?.length
    ? `
      <ar:CbtesAsoc>${d.cbtesAsoc.map((c) => `
        <ar:CbteAsoc>
        <ar:Tipo>${c.tipo}</ar:Tipo>
        <ar:PtoVta>${c.ptoVta}</ar:PtoVta>
        <ar:Nro>${c.nro}</ar:Nro>${c.cuit ? `
        <ar:Cuit>${c.cuit}</ar:Cuit>` : ""}${c.cbteFch ? `
        <ar:CbteFch>${c.cbteFch}</ar:CbteFch>` : ""}
        </ar:CbteAsoc>`).join("")}
      </ar:CbtesAsoc>`
    : "";
  const iva = d.iva?.length
    ? `
      <ar:Iva>${d.iva.map((i) => `
        <ar:AlicIva>
        <ar:Id>${i.id}</ar:Id>
        <ar:BaseImp>${m(i.baseImp)}</ar:BaseImp>
        <ar:Importe>${m(i.importe)}</ar:Importe>
        </ar:AlicIva>`).join("")}
      </ar:Iva>`
    : "";

  return sobre("FECAESolicitar", `${xmlAuth(p.auth)}
    <ar:FeCAEReq>
    <ar:FeCabReq>
      <ar:CantReg>1</ar:CantReg>
      <ar:PtoVta>${p.ptoVta}</ar:PtoVta>
      <ar:CbteTipo>${p.cbteTipo}</ar:CbteTipo>
    </ar:FeCabReq>
    <ar:FeDetReq>
      <ar:FECAEDetRequest>
      <ar:Concepto>${d.concepto}</ar:Concepto>
      <ar:DocTipo>${d.docTipo}</ar:DocTipo>
      <ar:DocNro>${esc(d.docNro)}</ar:DocNro>
      <ar:CbteDesde>${d.cbteDesde}</ar:CbteDesde>
      <ar:CbteHasta>${d.cbteHasta}</ar:CbteHasta>
      <ar:CbteFch>${d.cbteFch}</ar:CbteFch>
      <ar:ImpTotal>${m(d.impTotal)}</ar:ImpTotal>
      <ar:ImpTotConc>${m(d.impTotConc)}</ar:ImpTotConc>
      <ar:ImpNeto>${m(d.impNeto)}</ar:ImpNeto>
      <ar:ImpOpEx>${m(d.impOpEx)}</ar:ImpOpEx>
      <ar:ImpTrib>${m(d.impTrib)}</ar:ImpTrib>
      <ar:ImpIVA>${m(d.impIva)}</ar:ImpIVA>${servicio}
      <ar:MonId>PES</ar:MonId>
      <ar:MonCotiz>1</ar:MonCotiz>
      <ar:CondicionIVAReceptorId>${d.condicionIvaReceptorId}</ar:CondicionIVAReceptorId>${asociados}${iva}
      </ar:FECAEDetRequest>
    </ar:FeDetReq>
    </ar:FeCAEReq>`);
}

export function leerFecaeSolicitar(xml: string): RespuestaCae {
  const errores = mensajes(primero(xml, "Errors"), "Err");
  const det = todos(xml, "FECAEDetResponse")[0] ?? "";
  const r = primero(det, "Resultado") ?? primero(xml, "Resultado") ?? "";
  const cae = primero(det, "CAE") || undefined;
  const caeVto = primero(det, "CAEFchVto") || undefined;
  const nro = primero(det, "CbteDesde");
  return {
    resultado: r === "A" || r === "P" ? r : "R",
    cae,
    caeVto,
    numero: nro ? parseInt(nro, 10) : undefined,
    observaciones: mensajes(primero(det, "Observaciones"), "Obs"),
    errores,
    raw: xml,
  };
}

// ── Llamadas ────────────────────────────────────────────────────────────────

/**
 * Por `https` y no por `fetch`: el WSFE de PRODUCCIÓN (servicios1.afip.gov.ar)
 * negocia con una clave Diffie-Hellman de 1024 bits, y el OpenSSL 3 de Node la
 * rechaza («dh key too small»: fetch failed al instante). Homologación y WSAA no
 * tienen el problema, por eso no apareció hasta el primer pedido real
 * (2026-10-29). `SECLEVEL=1` lo acepta, sólo para estos pedidos.
 */
function llamar(ambiente: AmbienteArca, operacion: string, cuerpo: string): Promise<{ ok: boolean; status: number; xml: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(ARCA_ENDPOINTS[ambiente].wsfe, {
      method: "POST",
      ciphers: "DEFAULT@SECLEVEL=1",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `${NS}${operacion}`,
        "Content-Length": Buffer.byteLength(cuerpo),
      },
      timeout: 25_000,
    }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (c: Buffer) => partes.push(c));
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        resolve({ ok: status >= 200 && status < 300, status, xml: Buffer.concat(partes).toString("utf8") });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`timeout de ARCA en ${operacion}`)));
    req.on("error", reject);
    req.end(cuerpo);
  });
}

function fallaSiHayError(xml: string, operacion: string): void {
  const err = mensajes(primero(xml, "Errors"), "Err")[0];
  if (err) throw new Error(`ARCA ${operacion} ${err.code}: ${err.msg}`);
}

export async function fecaeSolicitar(ambiente: AmbienteArca, p: PedidoCae): Promise<RespuestaCae> {
  let r: Awaited<ReturnType<typeof llamar>>;
  try {
    r = await llamar(ambiente, "FECAESolicitar", xmlFecaeSolicitar(p));
  } catch (e) {
    throw new ArcaSinRespuestaError(e instanceof Error ? e.message : String(e));
  }
  if (r.status >= 500 && !r.xml.includes("FECAESolicitarResult")) {
    throw new ArcaSinRespuestaError(`HTTP ${r.status}`);
  }
  if (!r.ok) throw new Error(`ARCA FECAESolicitar HTTP ${r.status}: ${r.xml.slice(0, 300)}`);
  return leerFecaeSolicitar(r.xml);
}

export async function fecompUltimoAutorizado(
  ambiente: AmbienteArca, auth: AuthWsfe, ptoVta: number, cbteTipo: number,
): Promise<number> {
  const { ok, status, xml } = await llamar(ambiente, "FECompUltimoAutorizado", sobre("FECompUltimoAutorizado", `${xmlAuth(auth)}
    <ar:PtoVta>${ptoVta}</ar:PtoVta>
    <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>`));
  if (!ok) throw new Error(`ARCA FECompUltimoAutorizado HTTP ${status}: ${xml.slice(0, 300)}`);
  fallaSiHayError(xml, "FECompUltimoAutorizado");
  return parseInt(primero(xml, "CbteNro") ?? "0", 10);
}

export interface ComprobanteConsultado {
  existe: boolean;
  resultado?: string;
  cae?: string;
  /** AAAAMMDD */
  caeVto?: string;
  impTotal?: number;
  /** AAAAMMDD */
  cbteFch?: string;
  docTipo?: number;
  docNro?: string;
}

/**
 * Errores generales del manual v4.8: 600 validación del token, 601 CUIT
 * representada no incluida, 602 sin resultados (en FECompConsultar: el número
 * no se usó).
 *
 * «ValidacionDeToken: No aparecio CUIT en lista de relaciones» (600) = la CUIT
 * del negocio no está en el TA. El TA trae adentro la lista de representados
 * (`<relations>`). Causas: la delegación no está hecha o aceptada, o se hizo
 * después de pedir el TA. Esto último todavía NO está confirmado: el 2026-10-28
 * pareció que sí, pero el 29/10 un TA nuevo tampoco incluía la CUIT de prueba,
 * y lo más probable es que su autorización en WSASS haya quedado mal cargada.
 */
export function esCuitFueraDelTicket(mensaje: string): boolean {
  return /lista de relaciones|CUIT representada no incluida/i.test(mensaje);
}
const SIN_RESULTADOS = 602;

export function leerFecompConsultar(xml: string): ComprobanteConsultado {
  const err = mensajes(primero(xml, "Errors"), "Err")[0];
  const res = primero(xml, "ResultGet");
  if (!res) {
    if (!err || err.code === SIN_RESULTADOS) return { existe: false };
    throw new Error(`ARCA FECompConsultar ${err.code}: ${err.msg}`);
  }
  const total = primero(res, "ImpTotal");
  const doc = primero(res, "DocTipo");
  return {
    existe: true,
    resultado: primero(res, "Resultado") ?? undefined,
    cae: primero(res, "CodAutorizacion") || undefined,
    caeVto: primero(res, "FchVto") || undefined,
    impTotal: total ? parseFloat(total) : undefined,
    cbteFch: primero(res, "CbteFch") ?? undefined,
    docTipo: doc ? parseInt(doc, 10) : undefined,
    docNro: primero(res, "DocNro") ?? undefined,
  };
}

export async function fecompConsultar(
  ambiente: AmbienteArca, auth: AuthWsfe, cbteTipo: number, ptoVta: number, nro: number,
): Promise<ComprobanteConsultado> {
  const { ok, status, xml } = await llamar(ambiente, "FECompConsultar", sobre("FECompConsultar", `${xmlAuth(auth)}
    <ar:FeCompConsReq>
    <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>
    <ar:CbteNro>${nro}</ar:CbteNro>
    <ar:PtoVta>${ptoVta}</ar:PtoVta>
    </ar:FeCompConsReq>`));
  if (!ok) throw new Error(`ARCA FECompConsultar HTTP ${status}: ${xml.slice(0, 300)}`);
  return leerFecompConsultar(xml);
}

export interface CondicionIvaArca {
  id: number;
  desc: string;
  clase: string;
}

export async function feParamGetCondicionIvaReceptor(
  ambiente: AmbienteArca, auth: AuthWsfe, clase?: "A" | "B" | "C",
): Promise<CondicionIvaArca[]> {
  const { ok, status, xml } = await llamar(ambiente, "FEParamGetCondicionIvaReceptor", sobre("FEParamGetCondicionIvaReceptor", `${xmlAuth(auth)}${clase ? `
    <ar:ClaseCmp>${clase}</ar:ClaseCmp>` : ""}`));
  if (!ok) throw new Error(`ARCA FEParamGetCondicionIvaReceptor HTTP ${status}: ${xml.slice(0, 300)}`);
  fallaSiHayError(xml, "FEParamGetCondicionIvaReceptor");
  return todos(xml, "CondicionIvaReceptor").map((x) => ({
    id: parseInt(primero(x, "Id") ?? "0", 10),
    desc: primero(x, "Desc") ?? "",
    clase: primero(x, "Cmp_Clase") ?? "",
  }));
}

export interface PuntoDeVentaArca {
  nro: number;
  bloqueado: boolean;
  /** Dado de baja (FchBaja distinto de "NULL"). */
  deBaja: boolean;
}

/**
 * Los puntos de venta de la CUIT habilitados para web services. Sin ninguno ARCA
 * contesta 602; homologación casi siempre contesta eso (ahí vale cualquier número).
 */
export function leerFeParamGetPtosVenta(xml: string): PuntoDeVentaArca[] {
  const err = mensajes(primero(xml, "Errors"), "Err")[0];
  if (err && err.code !== SIN_RESULTADOS) throw new Error(`ARCA FEParamGetPtosVenta ${err.code}: ${err.msg}`);
  return todos(xml, "PtoVenta").map((x) => {
    const baja = (primero(x, "FchBaja") ?? "NULL").trim();
    return {
      nro: parseInt(primero(x, "Nro") ?? "0", 10),
      bloqueado: (primero(x, "Bloqueado") ?? "N").trim() === "S",
      deBaja: baja !== "" && baja.toUpperCase() !== "NULL",
    };
  });
}

export async function feParamGetPtosVenta(ambiente: AmbienteArca, auth: AuthWsfe): Promise<PuntoDeVentaArca[]> {
  const { ok, status, xml } = await llamar(ambiente, "FEParamGetPtosVenta", sobre("FEParamGetPtosVenta", xmlAuth(auth)));
  if (!ok) throw new Error(`ARCA FEParamGetPtosVenta HTTP ${status}: ${xml.slice(0, 300)}`);
  return leerFeParamGetPtosVenta(xml);
}

/** Estado de los servidores de ARCA. No pide autenticación. */
export async function feDummy(ambiente: AmbienteArca): Promise<{ app: string; db: string; auth: string }> {
  const { xml } = await llamar(ambiente, "FEDummy", sobre("FEDummy", ""));
  return {
    app: primero(xml, "AppServer") ?? "?",
    db: primero(xml, "DbServer") ?? "?",
    auth: primero(xml, "AuthServer") ?? "?",
  };
}
