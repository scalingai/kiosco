import assert from "node:assert/strict";
import { test } from "node:test";
import { elegirReporte, montoACentavos, salidasDelReporte } from "./reporte-liberaciones.ts";

const csv = [
  "DATE,SOURCE_ID,EXTERNAL_REFERENCE,RECORD_TYPE,DESCRIPTION,NET_CREDIT_AMOUNT,NET_DEBIT_AMOUNT,GROSS_AMOUNT",
  '2026-12-21T13:05:00Z,111,,release,payment,5000.00,0.00,5000.00',
  '2026-12-21T14:10:00Z,222,,release,payout,0.00,602000.50,602000.50',
  '2026-12-21T15:00:00Z,333,,release,payout,0.00,1000.00,1000.00',
  '2026-12-22T15:00:00Z,444,,release,payout,0.00,9.00,9.00',
].join("\n");

test("trae payouts del rango, sin pagos ni los ya listados", () => {
  const r = salidasDelReporte(
    csv,
    new Date("2026-12-21T03:00:00Z"),
    new Date("2026-12-22T03:00:00Z"),
    new Set(["333"]),
  );
  assert.equal(r.length, 1);
  assert.equal(r[0].id, "222");
  assert.equal(r[0].montoCentavos, 60200050);
  assert.equal(r[0].tipo, "payout");
});

test("montos con coma decimal y sin dato", () => {
  assert.equal(montoACentavos("1.234,56"), 123456);
  assert.equal(montoACentavos("1234.5"), 123450);
  assert.equal(montoACentavos(""), null);
});

test("encabezados raros no rompen", () => {
  assert.deepEqual(salidasDelReporte("a;b\n1;2", new Date(0), new Date()), []);
});

const t = (f: string) => Date.parse(f);
const RANGO = [t("2026-12-20T03:00:00Z"), t("2026-12-23T03:00:00Z"), t("2026-12-23T03:00:00Z")] as const;
const base = { begin_date: "2026-12-19T03:00:00Z", end_date: "2026-12-23T03:00:00Z" };

test("elige el reporte con archivo que cubre el rango", () => {
  const viejo = { ...base, file_name: "viejo.csv", generation_date: "2026-12-22T10:00:00Z" };
  const nuevo = { ...base, file_name: "nuevo.csv", generation_date: "2026-12-23T15:00:00.000-04:00" };
  assert.equal(elegirReporte([viejo, nuevo], ...RANGO).listo, "nuevo.csv");
  assert.equal(elegirReporte([{ ...nuevo, begin_date: "2026-12-21T03:00:00Z" }], ...RANGO).listo, null);
});

test("uno sin archivo ni fecha de generación está generándose; con error, no", () => {
  assert.equal(elegirReporte([{ ...base, status: "pending" }], ...RANGO).generando, true);
  assert.equal(elegirReporte([{ ...base, status: "error" }], ...RANGO).generando, false);
  assert.match(elegirReporte([], ...RANGO).resumen, /sin reportes/);
});

test("un reporte de un día cerrado termina 23:59 y sirve igual", () => {
  const r = { begin_date: "2026-12-19T03:00:00Z", end_date: "2026-12-23T02:59:59Z", file_name: "a.csv", generation_date: "2026-12-23T05:00:00Z" };
  assert.equal(elegirReporte([r], ...RANGO).listo, "a.csv");
});

test("la reserva previa no duplica la salida", () => {
  const con = [
    "DATE,SOURCE_ID,DESCRIPTION,NET_DEBIT_AMOUNT",
    "2026-12-21T17:40:43Z,9,reserve_for_payout,100.00",
    "2026-12-21T17:40:44Z,9,payout,100.00",
  ].join("\n");
  const r = salidasDelReporte(con, new Date("2026-12-21T03:00:00Z"), new Date("2026-12-22T03:00:00Z"));
  assert.deepEqual(r.map((x) => x.tipo), ["payout"]);
});
