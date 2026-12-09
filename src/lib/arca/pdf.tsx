import "server-only";

import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import type { Factura } from "@/db/schema";
import { formatearCentavos } from "@/lib/plata";
import { EMISOR, cuitConGuiones } from "./emisor";
import { urlDelQr } from "./facturacion";

/**
 * El PDF de las Factura C del kiosco, en dos formatos:
 *
 * - `ticket`: 80 mm de ancho, para la ticketera térmica de la caja.
 * - `a4`: la hoja común, para mandar o archivar.
 *
 * Un solo renglón, «Varios», por el total (pedido de Agus, 09/12): la factura
 * que va a ARCA no lleva detalle de productos, y la impresa tampoco.
 *
 * Varias facturas van en UN archivo, una por página: es lo que se baja «por
 * lote». Helvetica, la que trae el PDF: cubre acentos y ñ sin bajar fuentes.
 */

export type FormatoPdf = "ticket" | "a4";

const MM = 72 / 25.4;
const ANCHO_TICKET = 80 * MM;
const ALTO_TICKET = 112 * MM;

function fechaCorta(iso: string | null): string {
  if (!iso) return "—";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function numeroCompleto(f: Factura): string {
  return `${String(f.puntoVenta).padStart(5, "0")}-${String(f.numero ?? 0).padStart(8, "0")}`;
}

type FacturaLista = { f: Factura; qr: string };

const t = StyleSheet.create({
  pagina: { fontFamily: "Helvetica", fontSize: 8, padding: 10, color: "#111" },
  centro: { textAlign: "center" },
  negrita: { fontFamily: "Helvetica-Bold" },
  linea: { borderBottomWidth: 0.6, borderBottomStyle: "dashed", borderBottomColor: "#000", marginVertical: 5 },
  fila: { flexDirection: "row", justifyContent: "space-between" },
  total: { fontFamily: "Helvetica-Bold", fontSize: 12 },
  qr: { width: 90, height: 90, alignSelf: "center", marginTop: 6 },
});

function Ticket({ f, qr }: FacturaLista) {
  return (
    <Page size={[ANCHO_TICKET, ALTO_TICKET]} style={t.pagina}>
      <Text style={[t.centro, t.negrita, { fontSize: 11 }]}>{EMISOR.nombreDeFantasia}</Text>
      <Text style={t.centro}>{EMISOR.razonSocial}</Text>
      <Text style={t.centro}>{EMISOR.domicilio}</Text>
      <Text style={t.centro}>CUIT {cuitConGuiones(EMISOR.cuit)} · {EMISOR.condicionIva}</Text>
      <Text style={t.centro}>IIBB {EMISOR.ingresosBrutos} · Inicio act. {EMISOR.inicioActividades}</Text>
      <View style={t.linea} />
      <Text style={[t.centro, t.negrita, { fontSize: 10 }]}>FACTURA C (Cód. 11)</Text>
      <Text style={t.centro}>N° {numeroCompleto(f)}</Text>
      <Text style={t.centro}>Fecha {fechaCorta(f.fecha)}</Text>
      <View style={t.linea} />
      <Text>A: Consumidor Final</Text>
      <View style={t.linea} />
      <View style={t.fila}>
        <Text>Varios</Text>
        <Text>{formatearCentavos(f.importeCentavos)}</Text>
      </View>
      <View style={t.linea} />
      <View style={t.fila}>
        <Text style={t.total}>TOTAL</Text>
        <Text style={t.total}>{formatearCentavos(f.importeCentavos)}</Text>
      </View>
      <View style={t.linea} />
      <Text>CAE {f.cae}</Text>
      <Text>Vto. CAE {fechaCorta(f.caeVence)}</Text>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- es un PDF, no HTML */}
      <Image style={t.qr} src={qr} />
      <Text style={[t.centro, { marginTop: 4, fontSize: 7 }]}>Comprobante autorizado por ARCA</Text>
    </Page>
  );
}

const a = StyleSheet.create({
  pagina: { fontFamily: "Helvetica", fontSize: 9, padding: 32, color: "#111" },
  caja: { borderWidth: 1, borderColor: "#000" },
  cabecera: { flexDirection: "row", borderWidth: 1, borderColor: "#000" },
  mitad: { flex: 1, padding: 10 },
  letra: {
    width: 54,
    alignItems: "center",
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#000",
    paddingVertical: 4,
  },
  titulo: { fontFamily: "Helvetica-Bold", fontSize: 14, marginBottom: 6 },
  negrita: { fontFamily: "Helvetica-Bold" },
  renglon: { flexDirection: "row", paddingVertical: 4, paddingHorizontal: 8 },
  pie: { flexDirection: "row", marginTop: 12, alignItems: "center" },
});

function Hoja({ f, qr }: FacturaLista) {
  return (
    <Page size="A4" style={a.pagina}>
      <View style={{ alignItems: "center", marginBottom: -1 }}>
        <Text style={a.negrita}>ORIGINAL</Text>
      </View>
      <View style={a.cabecera}>
        <View style={a.mitad}>
          <Text style={a.titulo}>{EMISOR.nombreDeFantasia}</Text>
          <Text>
            <Text style={a.negrita}>Razón social: </Text>
            {EMISOR.razonSocial}
          </Text>
          <Text>
            <Text style={a.negrita}>Domicilio comercial: </Text>
            {EMISOR.domicilio}
          </Text>
          <Text>
            <Text style={a.negrita}>Condición frente al IVA: </Text>
            {EMISOR.condicionIva}
          </Text>
        </View>
        <View style={a.letra}>
          <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 26 }}>C</Text>
          <Text style={{ fontSize: 7 }}>COD. 11</Text>
        </View>
        <View style={a.mitad}>
          <Text style={a.titulo}>FACTURA</Text>
          <Text>
            <Text style={a.negrita}>Punto de venta: </Text>
            {String(f.puntoVenta).padStart(5, "0")}
            <Text style={a.negrita}>   Comp. nro: </Text>
            {String(f.numero ?? 0).padStart(8, "0")}
          </Text>
          <Text>
            <Text style={a.negrita}>Fecha de emisión: </Text>
            {fechaCorta(f.fecha)}
          </Text>
          <Text>
            <Text style={a.negrita}>CUIT: </Text>
            {cuitConGuiones(EMISOR.cuit)}
          </Text>
          <Text>
            <Text style={a.negrita}>Ingresos Brutos: </Text>
            {EMISOR.ingresosBrutos}
          </Text>
          <Text>
            <Text style={a.negrita}>Inicio de actividades: </Text>
            {EMISOR.inicioActividades}
          </Text>
        </View>
      </View>

      <View style={[a.caja, { marginTop: 6, padding: 8 }]}>
        <Text>
          <Text style={a.negrita}>Cliente: </Text>Consumidor Final
          <Text style={a.negrita}>     Condición frente al IVA: </Text>Consumidor Final
        </Text>
      </View>

      <View style={[a.caja, { marginTop: 6 }]}>
        <View style={[a.renglon, { backgroundColor: "#e5e5e5" }]}>
          <Text style={[a.negrita, { flex: 1 }]}>Descripción</Text>
          <Text style={[a.negrita, { width: 60, textAlign: "right" }]}>Cantidad</Text>
          <Text style={[a.negrita, { width: 100, textAlign: "right" }]}>Subtotal</Text>
        </View>
        <View style={a.renglon}>
          <Text style={{ flex: 1 }}>Varios</Text>
          <Text style={{ width: 60, textAlign: "right" }}>1</Text>
          <Text style={{ width: 100, textAlign: "right" }}>{formatearCentavos(f.importeCentavos)}</Text>
        </View>
      </View>

      <View style={[a.caja, { marginTop: 6, padding: 8, alignItems: "flex-end" }]}>
        <Text>Subtotal: {formatearCentavos(f.importeCentavos)}</Text>
        <Text>Importe otros tributos: $ 0,00</Text>
        <Text style={[a.negrita, { fontSize: 12, marginTop: 2 }]}>
          Importe total: {formatearCentavos(f.importeCentavos)}
        </Text>
      </View>

      <View style={a.pie}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- es un PDF, no HTML */}
        <Image style={{ width: 90, height: 90 }} src={qr} />
        <View style={{ marginLeft: 12, flex: 1 }}>
          <Text style={a.negrita}>Comprobante autorizado por ARCA</Text>
          <Text>
            <Text style={a.negrita}>CAE N°: </Text>
            {f.cae}
          </Text>
          <Text>
            <Text style={a.negrita}>Fecha de vto. de CAE: </Text>
            {fechaCorta(f.caeVence)}
          </Text>
        </View>
      </View>
    </Page>
  );
}

/** El PDF de una o varias facturas emitidas, una por página. */
export async function pdfDeFacturas(lista: Factura[], formato: FormatoPdf): Promise<Buffer> {
  const conQr: FacturaLista[] = await Promise.all(
    lista.map(async (f) => ({
      f,
      qr: await QRCode.toDataURL(urlDelQr(f, EMISOR.cuit) ?? "", { errorCorrectionLevel: "M", margin: 1, width: 300 }),
    })),
  );
  const Una = formato === "ticket" ? Ticket : Hoja;
  return renderToBuffer(
    <Document title="Facturas El Osito" author={EMISOR.razonSocial}>
      {conQr.map((x) => (
        <Una key={x.f.id} {...x} />
      ))}
    </Document>,
  );
}
