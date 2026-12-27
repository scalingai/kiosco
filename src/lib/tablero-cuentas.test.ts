import assert from "node:assert/strict";
import { test } from "node:test";
import { acumularJornada, cambio, conclusiones, diaDeSemana, porTerminarse, porTurno, promedioPorDiaDeSemana, proyectarMes, rellenarDias, subenYBajan, sumarDias } from "./tablero-cuentas.ts";

const dia = (fecha: string, pesos: number) => ({ fecha, ventas: 1, cobradoCentavos: pesos * 100 });

test("días y jornada", () => {
  assert.equal(diaDeSemana("2026-12-26"), 5);
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01");
  const horas = Array(24).fill(0);
  horas[10] = 5;
  horas[1] = 7;
  const a = acumularJornada(horas);
  assert.equal(a[3], 0);
  assert.equal(a[4], 5); // 6,7,8,9,10
  assert.equal(a[23], 12); // la 1 de la mañana es el final del día
  assert.equal(rellenarDias([dia("2026-12-24", 1)], "2026-12-23", "2026-12-25", { ventas: 0, cobradoCentavos: 0 }).length, 3);
});

test("el promedio no cuenta hoy ni los días cerrados", () => {
  const p = promedioPorDiaDeSemana([dia("2026-12-12", 100), dia("2026-12-19", 300), dia("2026-12-26", 5), dia("2026-12-25", 0)], "2026-12-26");
  assert.equal(p[5].promedioCentavos, 20_000);
  assert.equal(p[5].dias, 2);
  assert.equal(p[4].dias, 0);
});

test("la proyección: lo que falta al promedio de cada día", () => {
  const dias = Array.from({ length: 14 }, (_, i) => dia(sumarDias("2026-12-01", i), 100));
  const r = proyectarMes([...dias, dia("2026-12-15", 20)], "2026-12-15")!;
  assert.equal(r.llevamosCentavos, 142_000);
  assert.equal(r.proyectadoCentavos, 310_000); // 31 días a $100
  assert.equal(r.faltan, 16);
  assert.equal(proyectarMes(dias.slice(0, 3), "2026-12-04"), null);
});

test("cambio sin base no inventa", () => {
  assert.equal(cambio(120, 100), 20);
  assert.equal(cambio(5, 0), null);
  assert.equal(cambio(5, null), null);
});

test("suben, bajan y se terminan", () => {
  const r = (id: string, a: number, b: number) => ({ productoId: id, nombre: id, semanas: [0, 0, a, b], diasConVenta: 7 });
  const xs = [r("coca", 10, 30), r("agua", 20, 6), r("raro", 1, 3), r("igual", 9, 9)];
  const m = subenYBajan(xs);
  assert.deepEqual(m.suben.map((x) => x.nombre), ["coca"]);
  assert.deepEqual(m.bajan.map((x) => x.nombre), ["agua"]);
  const t = porTerminarse(xs, new Map<string, number | null>([["coca", 5], ["agua", 100], ["igual", -3], ["raro", null]]));
  assert.deepEqual(t.map((x) => x.nombre), ["coca"]);
});

test("turnos y conclusiones", () => {
  const t = porTurno([{ hora: 10, ventas: 1, cobradoCentavos: 100 }, { hora: 1, ventas: 2, cobradoCentavos: 300 }]);
  assert.deepEqual(t.map((x) => x.cobradoCentavos), [100, 0, 300]);
  const base = { hoy: "2026-12-26", hoyCentavos: 5_000, semanaPasadaAEstaHora: null, porDia: [], proyeccion: null, turnos: porTurno([]), productos: [], movimientos: { suben: [], bajan: [] }, terminan: [], dormidaCentavos: 0, mercaderiaCentavos: 0, plata: (c: number) => `$${c / 100}` };
  assert.deepEqual(conclusiones(base), []);
  const c = conclusiones({ ...base, semanaPasadaAEstaHora: 10_000, turnos: t });
  assert.match(c[0].texto, /50% menos que el sábado pasado/);
  assert.equal(c[0].tono, "ojo");
  assert.match(c[1].texto, /De cada \$100, \$75 entran a la noche/);
});
