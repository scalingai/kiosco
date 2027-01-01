import assert from "node:assert/strict";
import { test } from "node:test";
import { altoQueFalta } from "./alto-pantalla.ts";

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
