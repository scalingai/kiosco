import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularPulso, enJornada } from "./pulso-dia.ts";

test("la madrugada va al final de la jornada", () => {
  assert.equal(enJornada(6), 0);
  assert.equal(enJornada(2), 20);
});

test("turnos y comparación cortada a la misma hora", () => {
  const p = calcularPulso(
    [
      { hora: 10, ventas: 2, centavos: 400_000 },
      { hora: 15, ventas: 1, centavos: 200_000 },
    ],
    [
      { hora: 11, ventas: 1, centavos: 500_000 },
      { hora: 21, ventas: 5, centavos: 9_000_000 },
    ],
    15,
  );
  assert.deepEqual(
    p.turnos.map((t) => [t.nombre, t.centavos]),
    [["Mañana", 400_000], ["Tarde", 200_000], ["Noche", 0], ["Madrugada", 0]],
  );
  // la semana pasada a las 15 llevaba $5.000; hoy $6.000 → +20%
  assert.equal(p.antesHastaAhora, 500_000);
  assert.equal(p.variacion, 20);
});

test("sin semana pasada no se inventa la comparación", () => {
  const p = calcularPulso([{ hora: 12, ventas: 1, centavos: 100 }], [], null);
  assert.equal(p.variacion, null);
});
