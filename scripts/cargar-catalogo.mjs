/**
 * Rearma el catálogo de PRODUCCIÓN con la lista real del kiosco y carga las
 * compras del 30/11, todo por `/api/carga` (las mismas acciones que usa la
 * pantalla: nada escribe en la base por otro lado).
 *
 *   node scripts/cargar-catalogo.mjs              # muestra qué haría, no toca nada
 *   node scripts/cargar-catalogo.mjs --aplicar    # lo hace
 *
 * Lee KIOSCO_URL (por defecto https://kiosco.naviacloud.com) y CARGA_TOKEN del
 * entorno o de .env.local. Lo puede correr también el asistente del kiosco con
 * su herramienta kiosco_api siguiendo los mismos pasos.
 *
 * Qué hace, en orden:
 *  1. Por cada producto de datos/catalogo-final.csv: si ya hay uno ACTIVO con
 *     su código de barras, ése es (se le pone el nombre nuevo); si no, el alta
 *     por nombre (`altaDeProducto` crea el producto o recupera el archivado con ese nombre
 *     normalizado, o lo crea). Si estaba archivado, vuelve (`altaDeProducto`).
 *  2. Le completa la ficha: marca, tamaño, envase, foto y el código de barras
 *     SOLO si el cruce lo dio con confianza alta («el código no se adivina»:
 *     los de confianza media quedan anotados para escanearlos).
 *  3. Archiva todo lo activo que no está en la lista. Archiva, no borra: lo que
 *     tiene compras o ventas sigue explicándolas.
 *  4. Carga las compras de Maxiconsumo y MDB del 30/11, salvo que ya estén
 *     (mismo proveedor, fecha y total).
 *  5. Sólo con `--stock-inicial`: anota la columna `cantidad` de la lista como
 *     el PRIMER CONTEO de cada producto (a los que ya tienen un conteo no los
 *     toca), con la hora de la carga.
 *
 *     La lista YA TRAE ADENTRO lo comprado el 30/11: 46 de los 47 renglones de
 *     Maxiconsumo y MDB están con la misma cantidad que la factura, y el que
 *     no (Mayonesa Natura sachet: 20 comprados, 27 en la lista) es el que Agus
 *     dijo que «se suma» a lo que había. Por eso el conteo vale DESPUÉS de las
 *     compras y no se les suman encima. Contarlo antes duplicaba toda la
 *     mercadería de esas dos facturas.
 *
 * Los rubros NO se asignan acá: los nombres de las categorías del kiosco no
 * coinciden 1 a 1 con las de la lista, y un rubro mal puesto se ve igual que
 * uno bien. Se informa cuáles quedaron sin rubro.
 */
import { readFileSync, existsSync } from "node:fs";

const APLICAR = process.argv.includes("--aplicar");
const STOCK_INICIAL = process.argv.includes("--stock-inicial");

function variable(nombre) {
  if (process.env[nombre]?.trim()) return process.env[nombre].trim();
  for (const f of [".env.local", ".env"]) {
    if (!existsSync(f)) continue;
    const m = readFileSync(f, "utf8").match(new RegExp(`^${nombre}=(.*)$`, "m"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

const URL_BASE = (variable("KIOSCO_URL") || "https://kiosco.naviacloud.com").replace(/\/+$/, "");
const TOKEN = variable("CARGA_TOKEN");
if (!TOKEN) {
  console.error("Falta CARGA_TOKEN (en el entorno o en .env.local).");
  process.exit(1);
}

async function api(accion, args = []) {
  const r = await fetch(`${URL_BASE}/api/carga`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ accion, args }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${accion}: ${d.error ?? `HTTP ${r.status}`}`);
  return d.resultado;
}

/** CSV con comillas (hay nombres con coma: «Coca-Cola 2,25 L»). */
function leerCsv(ruta) {
  const filas = [];
  let campo = "", fila = [], comillas = false;
  const texto = readFileSync(ruta, "utf8");
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n") { fila.push(campo); filas.push(fila); fila = []; campo = ""; }
    else if (c !== "\r") campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  const [cabeza, ...resto] = filas.filter((f) => f.some((x) => x !== ""));
  return resto.map((f) => Object.fromEntries(cabeza.map((k, i) => [k, f[i] ?? ""])));
}

/** La misma que src/lib/nombres.ts y el índice único de la base. */
function normalizar(n) {
  return n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

const centavos = (pesos) => Math.round(Number(pesos) * 100);

async function main() {
  console.log(`Base: ${/localhost|127\.0\.0\.1/.test(URL_BASE) ? "LOCAL" : "PRODUCCIÓN"} vía ${URL_BASE}/api/carga`);
  console.log(APLICAR ? "Aplicando.\n" : "Solo mirando (para hacerlo: --aplicar).\n");

  const catalogo = leerCsv("datos/catalogo-final.csv");
  const activos = await api("leer.stock.listarStock");
  const porCodigo = new Map(activos.filter((p) => p.codigoBarras).map((p) => [p.codigoBarras, p]));
  const porNombre = new Map(activos.map((p) => [normalizar(p.nombre), p]));

  // La lista sin repetidos (dos renglones que se llaman igual son el mismo producto)
  const unicos = new Map();
  for (const f of catalogo) {
    const k = normalizar(f.producto);
    if (!unicos.has(k)) unicos.set(k, f);
  }

  const quedan = new Set();
  const nuevos = [], renombrados = [], sinRubro = [], codigosAEscanear = [], errores = [];
  for (const f of unicos.values()) {
    const conCodigo = f.ean && f.confianza === "alta" ? porCodigo.get(f.ean) : undefined;
    let id = conCodigo?.id ?? porNombre.get(normalizar(f.producto))?.id;
    if (conCodigo && normalizar(conCodigo.nombre) !== normalizar(f.producto)) renombrados.push(`${conCodigo.nombre} → ${f.producto}`);
    if (!id) nuevos.push(f.producto);
    if (APLICAR) {
      try {
        if (!id) {
          // altaDeProducto crea, o devuelve el archivado con ese nombre sacándolo del archivo
          id = (await api("altaDeProducto", [f.producto, {}])).id;
        }
        const ficha = {
          nombre: f.producto,
          ...(f.marca ? { marca: f.marca } : {}),
          ...(f.contenido ? { contenido: Number(f.contenido), contenidoUnidad: f.contenido_unidad || "un" } : {}),
          ...(f.envase ? { envase: f.envase } : {}),
          ...(f.imagen_url ? { imagenUrl: f.imagen_url } : {}),
          ...(f.ean && f.confianza === "alta" ? { codigoBarras: f.ean } : {}),
        };
        try {
          await api("editarProducto", [id, ficha]);
        } catch (e) {
          // el caso típico: el código ya lo tiene un producto archivado. Va sin código y se anota.
          if (!ficha.codigoBarras) throw e;
          delete ficha.codigoBarras;
          await api("editarProducto", [id, ficha]);
          codigosAEscanear.push(`${f.producto} (${f.ean}: ${e.message})`);
        }
      } catch (e) {
        errores.push(`${f.producto}: ${e.message}`);
        continue;
      }
    }
    if (id) quedan.add(id);
    if (f.ean && f.confianza === "media") codigosAEscanear.push(`${f.producto} (candidato ${f.ean})`);
    sinRubro.push(f.producto);
  }

  const aArchivar = activos.filter((p) => !quedan.has(p.id) && !porNombreEnLista(p, unicos));
  if (APLICAR && aArchivar.length) {
    for (let i = 0; i < aArchivar.length; i += 200) {
      await api("archivarVarios", [aArchivar.slice(i, i + 200).map((p) => p.id)]);
    }
  }

  // ── Las compras del 30/11 ──
  const nombreDe = new Map(catalogo.map((f) => [normalizar(f.producto_original), f.producto]));
  const previas = await api("leer.compras.historialDeCompras", [{ desde: "2026-11-30", hasta: "2026-11-30" }]);
  const yaEsta = (proveedor, total) =>
    previas.some((c) => normalizar(c.proveedor) === normalizar(proveedor) && Math.abs(c.montoCentavos - total) < 100);

  const maxi = leerCsv("datos/compra-maxiconsumo-2026-11-30.csv");
  const compraMaxi = {
    nombreProveedor: "Maxiconsumo",
    montoCentavos: 30265998,
    fecha: "2026-11-30",
    pagadoEn: "2026-11-30",
    medio: "mercadopago",
    comprobante: "Factura A 3062-00089439",
    descuentoCentavos: 1592949,
    descuentoNota: "Descuento Mercado Pago (QR) de toda la factura, con IVA",
    enBlanco: true,
    items: maxi.map((r) => ({
      descripcion: nombreDe.get(normalizar(r.producto)) ?? r.producto,
      cantidad: Number(r.bultos),
      unidadesPorBulto: Number(r.unidades_por_bulto),
      unidad: "un",
      importeCentavos: centavos(r.importe_sin_iva),
      descuentoCentavos: null,
      descuentoNota: null,
      precioVentaCentavos: null,
      multiplicadorMilesimas: null,
    })),
  };
  const mdb = leerCsv("datos/compra-mdb-2026-11-30.csv");
  const compraMdb = {
    nombreProveedor: "MDB",
    montoCentavos: mdb.reduce((t, r) => t + centavos(r.importe), 0),
    fecha: "2026-11-30",
    // No sabemos con qué se pagó: queda a cuenta y se marca pagada desde la app (o se lo decís al asistente).
    pagadoEn: null,
    medio: null,
    comprobante: "Tickets 00081089 y 00081091",
    enBlanco: false,
    items: mdb.map((r) => ({
      descripcion: nombreDe.get(normalizar(r.producto)) ?? r.producto,
      // Los packs sin unidades conocidas (Baggio, Cepita) van como 1 bulto de 1: el costo queda por pack.
      cantidad: Number(r.bultos),
      unidadesPorBulto: Number(r.unidades_por_bulto || 1),
      unidad: "un",
      importeCentavos: centavos(r.importe),
      descuentoCentavos: null,
      descuentoNota: null,
      precioVentaCentavos: null,
      multiplicadorMilesimas: null,
    })),
  };
  const compras = [];
  for (const c of [compraMaxi, compraMdb]) {
    if (yaEsta(c.nombreProveedor, c.montoCentavos)) {
      compras.push(`${c.nombreProveedor}: ya estaba cargada`);
      continue;
    }
    if (APLICAR) {
      try {
        await api("guardarCompra", [c]);
        compras.push(`${c.nombreProveedor}: cargada (${c.items.length} renglones)`);
      } catch (e) {
        errores.push(`compra ${c.nombreProveedor}: ${e.message}`);
      }
    } else {
      compras.push(`${c.nombreProveedor}: se cargaría (${c.items.length} renglones, $${(c.montoCentavos / 100).toLocaleString("es-AR")})`);
    }
  }

  // ── 5. El stock inicial: la lista dictada como primer conteo ──
  let stock = "no se tocó (para cargarlo: --stock-inicial)";
  if (STOCK_INICIAL) {
    const ahora = await api("leer.stock.listarStock");
    const porNombreAhora = new Map(ahora.map((p) => [normalizar(p.nombre), p]));
    const cantidades = new Map();
    for (const f of catalogo) {
      const n = Number(String(f.cantidad).replace(",", "."));
      if (!f.cantidad || !Number.isInteger(n) || n < 0) continue;
      const k = normalizar(f.producto);
      cantidades.set(k, (cantidades.get(k) ?? 0) + n);
    }
    const conteos = [];
    let yaContados = 0, sinProducto = 0, fraccionados = 0;
    for (const [k, cantidad] of cantidades) {
      const p = porNombreAhora.get(k);
      if (!p) { sinProducto++; continue; }
      if (p.hayDeOrigen) { fraccionados++; continue; }
      if (p.hayBase === "conteo") { yaContados++; continue; }
      conteos.push({ productoId: p.id, cantidad, nota: "Stock inicial: la lista dictada" });
    }
    // Vale ahora: las compras del 30/11 ya están adentro de lo contado.
    if (APLICAR && conteos.length) {
      try {
        const r = await api("contarStock", [conteos]);
        stock = `${r.contados} productos contados`;
      } catch (e) {
        errores.push(`stock inicial: ${e.message}`);
        stock = "falló";
      }
    } else {
      stock = `se contarían ${conteos.length} productos`;
    }
    stock += `; ya contados antes: ${yaContados}; sin producto activo: ${sinProducto}; fraccionados (se cuenta el origen): ${fraccionados}`;
  }

  console.log(`Lista: ${unicos.size} productos (de ${catalogo.length} renglones).`);
  console.log(`Stock inicial: ${stock}.`);
  console.log(`Activos hoy: ${activos.length}. Quedan los de la lista; se archivan ${aArchivar.length}.`);
  console.log(`Nuevos: ${nuevos.length}. Renombrados por código: ${renombrados.length}.`);
  for (const r of renombrados) console.log(`  · ${r}`);
  console.log(`Compras:\n  · ${compras.join("\n  · ")}`);
  console.log(`Sin rubro (asignarlos desde Stock o con el asistente): ${sinRubro.length}.`);
  if (codigosAEscanear.length) {
    console.log(`Códigos para confirmar escaneando (${codigosAEscanear.length}):`);
    for (const c of codigosAEscanear) console.log(`  · ${c}`);
  }
  if (errores.length) {
    console.log(`ERRORES (${errores.length}):`);
    for (const e of errores) console.log(`  · ${e}`);
    process.exitCode = 1;
  }
  if (!APLICAR) console.log("\nNo se tocó nada.");
}

/** Un activo que se llama como uno de la lista se queda aunque todavía no tenga id anotado (modo mirar). */
function porNombreEnLista(p, unicos) {
  return unicos.has(normalizar(p.nombre));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
