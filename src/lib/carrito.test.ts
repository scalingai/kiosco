import assert from "node:assert/strict";
import { test } from "node:test";
import { conRecargoPosnet, recargoPosnet, type RenglonCarrito } from "./carrito.ts";

const item = (precio: number, cantidad = 1): RenglonCarrito => ({
  productoId: "x", descripcion: "x", cantidad, precioUnitarioCentavos: precio, costoUnitarioCentavos: 1,
});

test("el posnet suma 5%, a peso entero", () => {
  assert.equal(recargoPosnet(220_000), 11_000);
  assert.equal(recargoPosnet(290_000), 14_500);
  assert.equal(recargoPosnet(33_300), 1_700);
  assert.equal(recargoPosnet(0), 0);
});

test("los ítems suman lo que se cobra", () => {
  const items = conRecargoPosnet([item(220_000, 2)], recargoPosnet(440_000));
  assert.equal(items.reduce((t, i) => t + i.cantidad * i.precioUnitarioCentavos, 0), 462_000);
  assert.equal(items.at(-1)?.costoUnitarioCentavos, 0);
  assert.equal(conRecargoPosnet([item(1)], 0).length, 1);
});
