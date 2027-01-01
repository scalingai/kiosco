import assert from "node:assert/strict";
import { test } from "node:test";
import { completarProducto, ordenarProductos } from "./analisis-lista.ts";

const p = (clave: string, cambios = {}) =>
  completarProducto(
    { clave, productoId: clave, nombre: clave, unidades: 10, vendidoCentavos: 1000, gananciaCentavos: 300, unidadesAntes: 10, costoCentavos: 700, unidadesConCosto: 10, rubro: "x", hay: 5, ...cambios },
    10,
  );
const claves = (l: { clave: string }[]) => l.map((x) => x.clave).join();

test("cuánto dura sale del ritmo, y un stock negativo no se sabe", () => {
  assert.equal(p("a").dura, 5);
  assert.equal(p("a", { hay: -3 }).dura, null);
  assert.equal(p("a", { hay: null }).dura, null);
});

test("sin costo no entra en el orden por ganancia, y no vale cero", () => {
  assert.equal(claves(ordenarProductos([p("sin", { gananciaCentavos: null }), p("a"), p("b", { gananciaCentavos: 900 })], "ganancia")), "b,a");
});

test("se terminan: primero el que no tiene, y de ésos el que más sale", () => {
  assert.equal(claves(ordenarProductos([p("a"), p("cero", { hay: 0 }), p("cero20", { hay: 0, unidades: 20 }), p("nose", { hay: null })], "termina")), "cero20,cero,a");
});

test("suben y bajan no cuentan el que vendió dos o tres, ni el que no tiene antes", () => {
  const lista = [p("chico", { unidades: 3, unidadesAntes: 1 }), p("nuevo", { unidadesAntes: 0 }), p("sube", { unidades: 20 }), p("baja", { unidades: 4 }), p("igual")];
  assert.equal(claves(ordenarProductos(lista, "suben")), "sube");
  assert.equal(claves(ordenarProductos(lista, "bajan")), "baja");
});
