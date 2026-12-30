import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { puedeElEmpleado } from "./permisos-empleado.ts";
import { crearToken, crearTokenMarcado, rolDelToken, tokenMarcadoValido } from "./sesion.ts";

const puede = (metodo: string, url: string) => {
  const u = new URL(url, "http://x");
  return puedeElEmpleado(metodo, u.pathname, u.searchParams);
};

test("el empleado abre ventas y habla sólo con D", () => {
  assert.ok(puede("GET", "/ventas"));
  assert.ok(puede("GET", "/logo-rojo.png"));
  assert.ok(puede("GET", "/api/asistente/stream?q=d&desde=-1"));
  assert.ok(!puede("GET", "/api/asistente/stream?q=p"));
  assert.ok(!puede("GET", "/api/asistente/stream"));
});

test("todo lo demás queda cerrado", () => {
  for (const ruta of ["/", "/finanzas", "/stock", "/ventas/analisis", "/ventas/conciliacion", "/fiado", "/historial",
    "/tareas", "/camara", "/api/avisos", "/api/voz", "/api/facturas/pdf", "/api/camara/vivo", "/api/camara/tramo"]) {
    assert.ok(!puede("GET", ruta), ruta);
  }
});

test("la cámara del mostrador sigue transmitiendo", () => {
  assert.ok(puede("GET", "/camara/transmisor"));
  assert.ok(puede("POST", "/api/camara/cuadro"));
  assert.ok(puede("POST", "/api/camara/tramo?inicio=1"));
});

test("cada token vale sólo para lo suyo", async () => {
  const pin = "prueba";
  const empleado = await crearTokenMarcado("empleado", pin);
  const aparato = await crearTokenMarcado("aparato", pin);
  assert.equal(await rolDelToken(await crearToken(pin), pin), "admin");
  assert.equal(await rolDelToken(empleado, pin), "empleado");
  assert.equal(await rolDelToken(aparato, pin), null);
  assert.equal(await rolDelToken(empleado, "otro"), null);
  assert.equal(await tokenMarcadoValido("aparato", empleado, pin), false);
  // Sacarle la marca para que parezca de admin no sirve.
  const [vence, , firma] = empleado.split(".");
  assert.equal(await rolDelToken(`${vence}.${firma}`, pin), null);
});

test("ninguna acción de acciones.ts queda sin preguntar quién es", () => {
  const codigo = readFileSync(new URL("../app/acciones.ts", import.meta.url), "utf8");
  const partes = codigo.split(/^export async function /m).slice(1);
  assert.ok(partes.length > 80);
  for (const p of partes) {
    const cuerpo = p.split(/^}\n/m)[0] ?? "";
    assert.match(cuerpo, /await exigir(Admin|Sesion|Asistente)\(/, p.slice(0, 40));
  }
});
