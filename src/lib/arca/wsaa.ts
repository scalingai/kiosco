import "server-only";

/**
 * WSAA — autenticación contra ARCA. Copiado de AppGenda (naviacloud `src/lib/arca/wsaa.ts`), que ya lo usa en producción.
 *
 * Flujo: TRA (XML) → firmado como CMS/PKCS#7 con el certificado → POST SOAP →
 * TA con token + sign, que vale 12 horas.
 *
 * Ojo con el TA (FAQ del documento de delegación de ARCA): mientras uno esté
 * vigente, el mismo certificado NO puede pedir otro. Por eso se guarda en la
 * base y se reusa, y el certificado de producción lo usa sólo el servidor.
 * Si se pide de más, WSAA contesta `coe.alreadyAuthenticated`
 * (`ArcaYaAutenticadoError`).
 */

import forge from "node-forge";
import { ARCA_ENDPOINTS, type AmbienteArca } from "./endpoints";

export interface TicketDeAcceso {
  token: string;
  sign: string;
  expiraEn: Date;
  generadoEn: Date;
}

export class ArcaYaAutenticadoError extends Error {
  constructor(detalle: string) {
    super(`WSAA: ya hay un ticket vigente para este certificado (${detalle})`);
    this.name = "ArcaYaAutenticadoError";
  }
}

/** El pedido de acceso. `ahora` se inyecta para los tests. */
export function armarTra(servicio: string, ahora = new Date()): string {
  // uniqueId irrepetible (segundos). La ventana de ±5 min tolera desfase de
  // reloj con ARCA; no es lo que dura el TA (eso lo decide WSAA: 12 h).
  const uniqueId = Math.floor(ahora.getTime() / 1000);
  const desde = new Date(ahora.getTime() - 5 * 60_000).toISOString();
  const hasta = new Date(ahora.getTime() + 5 * 60_000).toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0">
  <header>
  <uniqueId>${uniqueId}</uniqueId>
  <generationTime>${desde}</generationTime>
  <expirationTime>${hasta}</expirationTime>
  </header>
  <service>${servicio}</service>
</loginTicketRequest>`;
}

/** Firma el TRA como CMS (PKCS#7 con el contenido adentro), en base64. */
export function firmarTra(tra: string, certificadoPem: string, clavePem: string): string {
  const cert = forge.pki.certificateFromPem(certificadoPem);
  const clave = forge.pki.privateKeyFromPem(clavePem);

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, "utf8");
  p7.addCertificate(cert);
  p7.addSigner({
    key: clave,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // node-forge lo tipa como string pero en runtime acepta Date.
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: false });
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

function sobreLoginCms(cms: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">
  <soapenv:Header/>
  <soapenv:Body>
  <wsaa:loginCms>
    <wsaa:in0>${cms}</wsaa:in0>
  </wsaa:loginCms>
  </soapenv:Body>
</soapenv:Envelope>`;
}

function tag(xml: string, nombre: string): string | null {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nombre}>([\\s\\S]*?)<\\/(?:\\w+:)?${nombre}>`));
  return m ? m[1] : null;
}

function desescapar(s: string): string {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Saca el TA de la respuesta de `loginCms`. Exportado para los tests. */
export function leerRespuestaLoginCms(xml: string, httpOk: boolean): TicketDeAcceso {
  if (!httpOk) {
    const falla = tag(xml, "faultstring") ?? xml.slice(0, 300);
    const codigo = tag(xml, "faultcode") ?? "";
    if (codigo.includes("alreadyAuthenticated") || falla.includes("ya posee un TA valido")) {
      throw new ArcaYaAutenticadoError(falla);
    }
    throw new Error(`WSAA: ${falla}`);
  }
  const adentro = tag(xml, "loginCmsReturn");
  if (!adentro) throw new Error("WSAA: respuesta sin loginCmsReturn");
  const ta = desescapar(adentro);
  const token = tag(ta, "token");
  const sign = tag(ta, "sign");
  const expira = tag(ta, "expirationTime");
  const generado = tag(ta, "generationTime");
  if (!token || !sign || !expira) throw new Error("WSAA: ticket incompleto");
  return {
    token,
    sign,
    expiraEn: new Date(expira),
    generadoEn: generado ? new Date(generado) : new Date(),
  };
}

/** Pide un TA nuevo a WSAA. No cachea: eso lo hace quien llama. */
export async function pedirTicketDeAcceso(opts: {
  certificadoPem: string;
  clavePem: string;
  ambiente: AmbienteArca;
  servicio?: string;
}): Promise<TicketDeAcceso> {
  const tra = armarTra(opts.servicio ?? "wsfe");
  const cms = firmarTra(tra, opts.certificadoPem, opts.clavePem);
  const res = await fetch(ARCA_ENDPOINTS[opts.ambiente].wsaa, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "" },
    body: sobreLoginCms(cms),
    signal: AbortSignal.timeout(20_000),
  });
  return leerRespuestaLoginCms(await res.text(), res.ok);
}
