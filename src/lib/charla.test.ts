import { test } from "node:test";
import assert from "node:assert/strict";
import { armarCharla, preguntaPendiente, type Evento } from "./charla.ts";

const pregunta = {
  preguntas: [{ pregunta: "¿Cómo se pagó?", encabezado: "Pago", opciones: [{ texto: "Efectivo", detalle: "" }, { texto: "MP", detalle: "" }], varias: false }],
};

test("la pregunta con botones queda pendiente hasta que llega su resultado", () => {
  const ev: Evento[] = [
    { t: "usuario", n: 1, texto: "hola" },
    { t: "texto", n: 2, delta: "Una duda." },
    { t: "detalle", n: 3, nombre: "AskUserQuestion", detalle: "", id: "tu_1", pregunta },
  ];
  const p = preguntaPendiente(armarCharla(ev));
  assert.equal(p?.id, "tu_1");
  assert.equal(p?.preguntas[0].opciones[1].texto, "MP");

  const contestada = [...ev, { t: "resultado", n: 4, id: "tu_1", salida: "MP" }];
  assert.equal(preguntaPendiente(armarCharla(contestada)), null);
});

test("una herramienta común no es pregunta", () => {
  const ev: Evento[] = [{ t: "usuario", n: 1, texto: "x" }, { t: "detalle", n: 2, nombre: "Bash", detalle: "ls", id: "b" }];
  assert.equal(preguntaPendiente(armarCharla(ev)), null);
});
