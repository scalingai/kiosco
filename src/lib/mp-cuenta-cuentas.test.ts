import test from "node:test";
import assert from "node:assert/strict";
import {
  cicloAlquiler,
  clasificarSalidas,
  diaAr,
  esDeAppGenda,
  progresoAlquiler,
  type Registro,
  type SalidaCruda,
} from "./mp-cuenta-cuentas.ts";

const salida = (o: Partial<SalidaCruda>): SalidaCruda => ({
  mpId: "1",
  cuando: "2026-12-10T15:00:00.000-03:00",
  montoCentavos: 100_000,
  estado: "approved",
  descripcion: null,
  destinatario: null,
  tipo: "regular_payment",
  origen: "pagos",
  ...o,
});

test("diaAr pasa a hora argentina", () => {
  assert.equal(diaAr("2026-12-11T01:30:00.000Z"), "2026-12-10");
});

test("una salida con compra del mismo monto y fecha cercana queda explicada", () => {
  const regs: Registro[] = [{ id: "c1", clase: "compra", etiqueta: "Maxiconsumo", fecha: "2026-12-11", montoCentavos: 100_000 }];
  const r = clasificarSalidas([salida({})], regs);
  assert.equal(r.salidas[0].clase, "compra");
  assert.equal(r.salidas[0].explicacion, "Compra · Maxiconsumo");
});

test("un registro explica una sola salida", () => {
  const regs: Registro[] = [{ id: "g1", clase: "gasto", etiqueta: "fletes", fecha: "2026-12-10", montoCentavos: 100_000 }];
  const r = clasificarSalidas([salida({ mpId: "1" }), salida({ mpId: "2" })], regs);
  assert.equal(r.salidas.filter((s) => s.clase === "sin_explicar").length, 1);
});

test("monto distinto o fecha lejana: sin explicar", () => {
  const regs: Registro[] = [
    { id: "a", clase: "compra", etiqueta: "X", fecha: "2026-12-10", montoCentavos: 100_001 },
    { id: "b", clase: "compra", etiqueta: "Y", fecha: "2026-12-20", montoCentavos: 100_000 },
  ];
  assert.equal(clasificarSalidas([salida({})], regs).salidas[0].clase, "sin_explicar");
});

test("los movimientos que no son payout son pases a la reserva; los rechazados y avisos no cuentan", () => {
  const r = clasificarSalidas(
    [
      salida({ mpId: "p", origen: "movimientos", tipo: "payout" }),
      salida({ mpId: "r", origen: "movimientos", tipo: "payment", montoCentavos: 30_000_00 }),
      salida({ mpId: "x", estado: "cancelled" }),
      salida({ mpId: "a", origen: "aviso", montoCentavos: null, descripcion: "reporte en camino" }),
    ],
    [],
  );
  assert.equal(r.salidas.length, 1);
  assert.equal(r.reservas.length, 1);
  assert.deepEqual(r.avisos, ["reporte en camino"]);
});

test("ciclo del alquiler: antes y después del 5", () => {
  assert.deepEqual(cicloAlquiler("2026-12-28"), { desde: "2026-12-05", vence: "2027-01-05", diasHasta: 8 });
  assert.deepEqual(cicloAlquiler("2027-01-03"), { desde: "2026-12-05", vence: "2027-01-05", diasHasta: 2 });
  assert.equal(cicloAlquiler("2027-01-05").desde, "2027-01-05");
});

test("progreso del alquiler: ritmo y si llega", () => {
  // 24 días de ciclo (5 → 28/12), separó $480.000 → $20.000/día; quedan 8 días
  const p = progresoAlquiler({ separadoCentavos: 480_000_00, hoy: "2026-12-28" });
  assert.equal(p.faltaCentavos, 220_000_00);
  assert.equal(p.porDiaNecesarioCentavos, 27_500_00);
  assert.equal(p.porDiaRealCentavos, 20_000_00);
  assert.equal(p.llega, false);
  assert.equal(progresoAlquiler({ separadoCentavos: 700_000_00, hoy: "2026-12-28" }).llega, true);
});

test("AppGenda se reconoce por tipo o descripción", () => {
  assert.ok(esDeAppGenda({ tipo: "recurring_payment" }));
  assert.ok(esDeAppGenda({ descripcion: "AppGenda · Plan Pro" }));
  assert.ok(!esDeAppGenda({ tipo: "regular_payment", descripcion: "Coca" }));
});
