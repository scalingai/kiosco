import assert from "node:assert/strict";
import { test } from "node:test";
import { charlaVacia, despuesDelLlamado, entenderPedido, limpiar, nombreHablado, quedoColgado, turno, type Buscar, type VendiblePorVoz } from "./claudio.ts";

const P: [string, number][] = [
  ["Speed chico 250 ml", 10], ["Speed grande 473 ml", 26], ["Coca-Cola lata 354 ml", 74], ["Coca-Cola 600 ml", 66],
  ["Coca-Cola 2,25 L", 31], ["Coca-Cola zero 600 ml", 21], ["Pancho clásico", 167], ["Pancho alemán", 119],
  ["Marlboro Crafted Red común 20", 20], ["Marlboro Red box 20", 5], ["Lay's Crema y Cebolla 85 g", 3], ["Lay's Clásicas 40 g", 7],
  ["Agua Villa Manaos 600 ml", 74], ["Agua Smartwater con gas 591 ml", 5], ["Fernet Branca 750 ml", 8], ["Hielo 2 kg", 35], ["Naranjú frutilla", 25],
];
const productos: VendiblePorVoz[] = P.map(([nombre, vendidas], i) => ({ id: String(i), nombre, vendidas, precioVentaCentavos: 100_000 }));
const plano = (s: string) => limpiar(s).replace(/\./g, " ");
const buscar: Buscar<VendiblePorVoz> = (texto) => ({
  aproximado: false,
  lista: productos.filter((p) => plano(texto).split(" ").every((t) => ` ${plano(p.nombre)}`.includes(` ${t}`))),
});
const dichas = (texto: string) => entenderPedido(texto, buscar).lineas.map((l) => `${l.cantidad} ${l.producto.nombre}`);

test("el llamado", () => {
  assert.equal(despuesDelLlamado("che Claudio, anotá un Speed"), "anota un speed");
  assert.equal(despuesDelLlamado("me das un speed"), null);
  assert.equal(despuesDelLlamado("Claudio"), "");
  assert.ok(quedoColgado("un speed y"));
  assert.ok(!quedoColgado("un speed"));
});

test("la frase de Agus", () => {
  const r = entenderPedido("anota la venta de un speed chiquito en efectivo", buscar);
  assert.deepEqual(r.lineas.map((l) => [l.cantidad, l.producto.nombre]), [[1, "Speed chico 250 ml"]]);
  assert.equal(r.medio, "efectivo");
  assert.deepEqual(r.sinEntender, []);
});

test("varias cosas de corrido, sin comas", () => {
  assert.deepEqual(dichas("anotame un speed chico dos cocas de 600 y un fernet"), ["1 Speed chico 250 ml", "1 Fernet Branca 750 ml"]);
  assert.deepEqual(dichas("dos hielos y tres naranju"), ["2 Hielo 2 kg", "3 Naranjú frutilla"]);
  assert.deepEqual(dichas("unas papas"), []);
  assert.deepEqual(dichas("una lays crema y cebolla y una coca de dos y cuarto"), ["1 Lay's Crema y Cebolla 85 g", "1 Coca-Cola 2,25 L"]);
  assert.deepEqual(dichas("un agua con gas"), ["1 Agua Smartwater con gas 591 ml"]);
  assert.deepEqual(dichas("media docena de hielo"), ["6 Hielo 2 kg"]);
  assert.deepEqual(dichas("dos hielos de dos kilos y un fernet"), ["2 Hielo 2 kg", "1 Fernet Branca 750 ml"]);
});

test("si hay varios, pregunta cuál y no adivina", () => {
  let v = turno(charlaVacia<VendiblePorVoz>(), "anotá una coca en efectivo", buscar);
  assert.equal(v.paso.que, "cual");
  v = turno(v.charla, "la de lata", buscar);
  assert.equal(v.paso.que, "confirmar");
  assert.equal(v.charla.lineas[0].producto.nombre, "Coca-Cola lata 354 ml");
  assert.equal(turno(v.charla, "dale", buscar).paso.que, "guardar");
});

test("sin medio lo pregunta; efectivo cierra, Mercado Pago confirma el total", () => {
  const v = turno(charlaVacia<VendiblePorVoz>(), "vendí un fernet", buscar);
  assert.equal(v.paso.que, "medio");
  assert.equal(turno(v.charla, "en efectivo", buscar).paso.que, "guardar");
  const mp = turno(v.charla, "mercado pago", buscar);
  assert.equal(mp.paso.que, "confirmar");
  assert.equal(mp.charla.medio, "mercadopago");
  assert.equal(turno(v.charla, "sí", buscar).paso.que, "noEntendi");
});

test("arrepentirse y corregir", () => {
  const v = turno(charlaVacia<VendiblePorVoz>(), "un fernet en efectivo", buscar);
  assert.equal(turno(v.charla, "no, dejalo", buscar).paso.que, "cancelar");
  assert.equal(turno(v.charla, "no, eran dos", buscar).charla.lineas[0].cantidad, 2);
  assert.equal(turno(v.charla, "no, por mercado pago", buscar).charla.medio, "mercadopago");
  assert.equal(turno(v.charla, "agregale un hielo", buscar).charla.lineas.length, 2);
  assert.equal(turno(v.charla, "qué calor hace", buscar).paso.que, "noEntendi");
  assert.equal(turno(v.charla, "si me das una bolsa también te compro", buscar).paso.que, "noEntendi");
});

test("preguntas", () => {
  assert.equal(turno(charlaVacia<VendiblePorVoz>(), "cuánto sale el fernet", buscar).paso.que, "precio");
  assert.equal(turno(charlaVacia<VendiblePorVoz>(), "cuánto vendimos hoy", buscar).paso.que, "vendido");
  assert.equal(turno(charlaVacia<VendiblePorVoz>(), "anotá un taladro", buscar).paso.que, "noEncontre");
  assert.equal(turno(charlaVacia<VendiblePorVoz>(), "borrá la última venta", buscar).paso.que, "pedirAnular");
  const que = (t: string) => turno(charlaVacia<VendiblePorVoz>(), t, buscar).paso.que;
  for (const t of ["qué hay que pedir para mañana", "anotá que Edgardo trae salchichas", "recordame llamar al del hielo", "cuánto queda de hielo", "poné música"]) assert.equal(que(t), "agente", t);
  for (const t of ["apagate", "dale, apagate", "apagá el modo voz", "dejá de escuchar"]) assert.equal(que(t), "apagar", t);
  assert.equal(que("un hielo en efectivo"), "confirmar");
  assert.equal(nombreHablado("Speed chico 250 ml"), "Speed chico de 250");
});
