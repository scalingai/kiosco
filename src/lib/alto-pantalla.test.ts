import assert from "node:assert/strict";
import { test } from "node:test";
import { aireDelTeclado, altoQueFalta } from "./alto-pantalla.ts";

test("el teclado se cerró y el alto no volvió: falta lo que tapaba", () => {
  assert.equal(altoQueFalta(358, 620, false), 262);
});
test("con el teclado abierto no se corrige nada", () => {
  assert.equal(altoQueFalta(358, 620, true), 0);
});
test("una diferencia chica no es un teclado", () => {
  assert.equal(altoQueFalta(580, 620, false), 0);
  assert.equal(altoQueFalta(620, 620, false), 0);
});

test("la barrita del teclado: se deja lugar sólo si el iPhone no lo dejó", () => {
  assert.equal(aireDelTeclado(852 - 334, 852), 56); // 3:52: tapaba los botones
  assert.equal(aireDelTeclado(852 - 403, 852), 8); // 5:10: quedaba un hueco
  assert.equal(aireDelTeclado(852, 852), null);
});
