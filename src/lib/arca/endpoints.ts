/**
 * URLs de los servicios de ARCA. Siguen en `afip.gov.ar` (manual WSFEv1 v4.8,
 * revisado el 2026-10-28): el cambio de nombre a ARCA no movió los endpoints.
 * El QR sí usa el dominio nuevo (ver `qr.ts`).
 */

export type AmbienteArca = "homologacion" | "produccion";

export const ARCA_ENDPOINTS: Record<AmbienteArca, { wsaa: string; wsfe: string }> = {
  homologacion: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  },
  produccion: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  },
};
