import assert from "node:assert/strict";
import { test } from "node:test";
import { itemsNuevosDeConciliacion, textoDeAviso, type ResumenParaAvisar } from "./aviso-conciliacion.ts";

const ahora = new Date("2026-12-20T20:00:00Z"); // 17:00 AR
const hace = (min: number) => new Date(ahora.getTime() - min * 60_000);

const resumen: ResumenParaAvisar = {
  cobrosSinVenta: [
    { mpId: "111", cuando: hace(15), montoCentavos: 500000, posibleEnEfectivo: null },
    {
      mpId: "222",
      cuando: hace(20),
      montoCentavos: 620000,
      posibleEnEfectivo: { id: "v-ef", cuando: hace(22), totalCentavos: 620000, detalle: "Marlboro" },
    },
    { mpId: "444", cuando: hace(3), montoCentavos: 100000, posibleEnEfectivo: null },
  ],
  ventasSinCobro: [
    { id: "v-vieja", cuando: hace(45), totalCentavos: 200000 },
    { id: "v-reciente", cuando: hace(5), totalCentavos: 100000 },
    { id: "v-pend", cuando: hace(90), totalCentavos: 100000, pendiente: true },
  ],
  cruzadasSinVinculo: [
    { venta: { id: "v-x", cuando: hace(8), totalCentavos: 400000 }, cobro: { mpId: "333", cuando: hace(7), montoCentavos: 400000 } },
  ],
};

test("avisa cobros sin venta, ventas viejas sin cobro y cruzadas; saltea recientes (cobro y venta) y pendientes", () => {
  const items = itemsNuevosDeConciliacion(resumen, new Set(), ahora);
  assert.deepEqual(items.map((i) => i.clave), ["cobro:111", "cobro:222", "venta:v-vieja", "cruzada:333"]);
  assert.match(items[1].linea, /posible venta en efectivo v-ef/);
});

test("no repite lo ya avisado", () => {
  const items = itemsNuevosDeConciliacion(resumen, new Set(["cobro:111", "cobro:222", "cruzada:333"]), ahora);
  assert.deepEqual(items.map((i) => i.clave), ["venta:v-vieja"]);
  assert.equal(itemsNuevosDeConciliacion(resumen, new Set(items.map((i) => i.clave).concat(["cobro:111", "cobro:222", "cruzada:333"])), ahora).length, 0);
});

test("el texto arranca con [Conciliación] y lleva una línea por ítem", () => {
  const t = textoDeAviso(itemsNuevosDeConciliacion(resumen, new Set(), ahora));
  assert.ok(t.startsWith("[Conciliación] 4 para revisar:"));
  assert.equal(t.split("\n").length, 5);
});
