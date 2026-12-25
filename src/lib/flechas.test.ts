import assert from "node:assert/strict";
import { test } from "node:test";
import { lugarSiguiente, type Lugar } from "./flechas.ts";

const l = (zona: string, izq: number, arr: number, ancho = 100, alto = 40): Lugar => ({
  zona, izq, arr, der: izq + ancho, aba: arr + alto,
});

// Grilla de 2 columnas con la última fila corta, y el carrito a la derecha.
const L = [
  l("buscar", 0, 0), l("buscar", 110, 0),
  l("buscar", 0, 50), l("buscar", 110, 50),
  l("buscar", 0, 100),
  l("cobro", 300, 0, 200), l("cobro", 300, 100, 200),
];

test("se mueve por la grilla", () => {
  assert.equal(lugarSiguiente(L, 0, "derecha"), 1);
  assert.equal(lugarSiguiente(L, 0, "abajo"), 2);
  assert.equal(lugarSiguiente(L, 3, "arriba"), 1);
  assert.equal(lugarSiguiente(L, 3, "izquierda"), 2);
});

test("de costado pasa al carrito y vuelve", () => {
  assert.equal(lugarSiguiente(L, 1, "derecha"), 5);
  assert.equal(lugarSiguiente(L, 4, "derecha"), 6);
  assert.equal(lugarSiguiente(L, 5, "izquierda"), 1);
});

test("arriba y abajo no salen de la zona", () => {
  assert.equal(lugarSiguiente(L, 4, "abajo"), -1);
  assert.equal(lugarSiguiente(L, 0, "arriba"), -1);
  assert.equal(lugarSiguiente(L, 5, "abajo"), 6);
});

test("bajar desde una columna sin nada debajo va a lo más cercano", () => {
  assert.equal(lugarSiguiente(L, 3, "abajo"), 4);
  assert.equal(lugarSiguiente([], 0, "abajo"), -1);
});
