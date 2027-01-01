import assert from "node:assert/strict";
import { test } from "node:test";
import { COMPROMISOS, esMensual, fijoPorDia, gananciaLimpia, loQueViene } from "./compromisos.ts";
import { demandaEsperada, diasParecidos, errorDeLaPrediccion, loteDe, LOTES, lotesDeHoy, predecirCierre, predecirDia, proximosAbiertos, resumenDeLotes, type HoraDeVenta } from "./lotes-cuentas.ts";

const h = (fecha: string, hora: number, pesos: number): HoraDeVenta => ({ fecha, hora, ventas: 1, cobradoCentavos: pesos * 100, gananciaCentavos: pesos * 30 });

test("los lotes cubren toda la semana sin pisarse", () => {
  for (let d = 0; d < 7; d++) {
    for (let hora = 0; hora < 24; hora++) {
      const p = (x: number) => (x + 18) % 24;
      const n = LOTES.filter((l) => l.dias.includes(d) && p(hora) >= p(l.desde) && p(hora) < (p(l.hasta) || 24)).length;
      assert.equal(n, 1, `día ${d} hora ${hora}`);
    }
  }
  assert.equal(loteDe("2026-12-18", 2).id, "viernes-madrugada");
  assert.equal(loteDe("2026-12-18", 23).id, "viernes-previa");
  assert.equal(loteDe("2026-12-17", 18).id, "semana-salida");
});

test("los días raros y los de después no enseñan nada", () => {
  const abiertos = ["2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31"];
  assert.deepEqual(diasParecidos("2027-01-07", abiertos), ["2026-12-03", "2026-12-10", "2026-12-17"]);
  assert.deepEqual(diasParecidos("2026-12-10", abiertos), []);
  assert.deepEqual(proximosAbiertos("2026-12-31", 2), ["2027-01-02", "2027-01-03"]);
});

test("predicción: el día, el cierre y por cuánto erra", () => {
  const horas = ["2026-12-04", "2026-12-11"].flatMap((f) => [h(f, 12, 100), h(f, 21, 300), h(f, 1, 200)]);
  const hoy = "2026-12-18";
  assert.equal(predecirDia(horas, hoy)!.centavos, 60_000);
  assert.equal(predecirDia(horas, "2026-12-25"), null);
  // Son las 21:30 (posición 15): falta media hora de las 21 y la 1 de la mañana.
  assert.equal(predecirCierre([...horas, h(hoy, 12, 500)], hoy, 50_000, 15, 0.5), 50_000 + 15_000 + 20_000);
  const lotes = lotesDeHoy([...horas, h(hoy, 12, 500)], hoy, 15);
  assert.deepEqual(lotes.map((l) => l.estado), ["paso", "ahora", "falta"]);
  assert.deepEqual(lotes.map((l) => l.esperadoCentavos), [10_000, 30_000, 20_000]);
  assert.equal(lotes[0].cobradoCentavos, 50_000);
  assert.equal(errorDeLaPrediccion(horas, hoy), null);
  assert.equal(resumenDeLotes(horas, hoy).find((r) => r.lote.id === "viernes-previa")!.cobradoCentavos, 30_000);
});

test("demanda: qué falta, y un stock negativo no dice nada", () => {
  const abiertos = ["2026-12-04", "2026-12-11"];
  const u = (fecha: string, productoId: string, unidades: number) => ({ fecha, hora: 22, productoId, nombre: productoId, unidades });
  const r = demandaEsperada([u(abiertos[0], "a", 10), u(abiertos[1], "a", 6), u(abiertos[0], "b", 8), u(abiertos[0], "c", 1)], abiertos, ["2026-12-18"], new Map([["a", 3], ["b", -2]]));
  assert.deepEqual(r.map((x) => [x.productoId, x.unidades, x.hay, x.faltan, x.lote]), [["a", 8, 3, 5, "Previa del viernes"], ["b", 4, null, 0, "Previa del viernes"]]);
});

test("lo que viene: pagado, a medias y vencido", () => {
  const g = (fecha: string, categoria: string, pesos: number, descripcion: string | null = null) => ({ fecha, categoria, descripcion, montoCentavos: pesos * 100 });
  const gastos = [g("2026-12-31", "otros", 60_000, "Contador"), g("2026-12-21", "retiro", 200_000), g("2026-12-30", "retiro", 200_000), g("2026-12-31", "sueldos", 35_000, "Santi (feriadista), 31/12")];
  const r = loQueViene(gastos, "2026-12-31");
  assert.deepEqual(r.map((x) => [x.id, x.vence, x.diasHasta]), [["santi", "2027-01-03", 3], ["socios", "2027-01-04", 4], ["alquiler", "2027-01-05", 5], ["contador", "2027-01-31", 31]]);
  const medio = loQueViene([...gastos, g("2027-01-04", "alquiler", 500_000)], "2027-01-07").find((x) => x.id === "alquiler")!;
  assert.deepEqual([medio.faltaCentavos, medio.diasHasta], [20_000_000, -2]);
  assert.equal(loQueViene([...gastos, g("2027-01-05", "alquiler", 700_000)], "2027-01-05").find((x) => x.id === "alquiler")!.vence, "2027-02-05");
  assert.equal(loQueViene([g("2027-01-31", "otros", 60_000, "contador")], "2027-02-01", COMPROMISOS.filter((c) => c.id === "contador"))[0].vence, "2026-12-31");
});

test("ganancia limpia", () => {
  assert.equal(fijoPorDia(), 2_533_333);
  assert.equal(esMensual({ fecha: "2026-12-31", categoria: "otros", descripcion: "Contador diciembre", montoCentavos: 1 }), true);
  const r = gananciaLimpia({ conCostoCentavos: 100_000, costoCentavos: 70_000, gastosCentavos: 5_000, fijoCentavos: 10_000 });
  assert.equal(r.limpiaCentavos, 15_000);
  assert.equal(r.empateCentavos, 50_000);
});
