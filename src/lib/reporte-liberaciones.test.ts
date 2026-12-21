import assert from "node:assert/strict";
import { test } from "node:test";
import { montoACentavos, salidasDelReporte } from "./reporte-liberaciones.ts";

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
