import { NextResponse } from "next/server";
import * as acciones from "@/app/acciones";
import { buscarParecidos } from "@/lib/buscar-ean";
import * as camara from "@/lib/camara";
import * as caja from "@/lib/caja";
import * as combos from "@/lib/combos";
import * as consignacion from "@/lib/consignacion";
import * as compras from "@/lib/compras";
import * as consultas from "@/lib/consultas";
import * as finanzas from "@/lib/finanzas";
import * as lotes from "@/lib/lotes";
import * as inversion from "@/lib/inversion";
import * as pedidos from "@/lib/pedidos";
import * as periodo from "@/lib/periodo";
import * as reposicion from "@/lib/reposicion";
import * as stock from "@/lib/stock";
import * as sucursales from "@/lib/sucursales";
import * as tareas from "@/lib/tareas";
import * as arca from "@/lib/arca/facturacion";
import * as avisos from "@/lib/avisos";
import * as cobros from "@/lib/cobros";
import * as conciliacionDia from "@/lib/conciliacion-dia";
import * as tienda from "@/lib/tienda";
import * as ventas from "@/lib/ventas";
import { conPermisoInterno } from "@/lib/permisos";
import { cargaAutorizada, tokenDeCarga } from "@/lib/sesion";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * La API del agente: todo lo que la app sabe hacer, por HTTPS.
 *
 * Existe porque la base de producción sólo se alcanza por un túnel SSH desde
 * la compu de Agus, y el agente que hace las compras y la carga trabaja desde
 * una sesión en la nube que no puede abrir SSH. (Decisión de Agus,
 * 2026-12-01: acceso completo, es una herramienta interna.)
 *
 *   POST /api/carga
 *   Authorization: Bearer <CARGA_TOKEN>
 *   { "accion": "guardarCompra", "args": [ {...} ] }
 *   { "accion": "leer.ventas.listarVentas", "args": [ ... ] }
 *   { "accion": "listarAcciones" }
 *
 * Dos familias, y la diferencia importa:
 *
 * - ESCRITURA: cualquier función exportada de `src/app/acciones.ts`, por su
 *   nombre. Es la misma puerta que usa la pantalla, así que la regla «toda
 *   escritura pasa por acciones.ts» se sigue cumpliendo: esto no agrega
 *   caminos, agrega un cliente. Una acción nueva en acciones.ts aparece acá
 *   sola.
 * - LECTURA: `leer.<módulo>.<función>`, de una lista explícita de consultas
 *   que NO escriben. Es explícita a propósito: varios módulos de `src/lib`
 *   mezclan lecturas con `buscarOCrear…` y escrituras que se saltean
 *   acciones.ts, y esas no se exponen.
 *
 * Lo que sigue sin existir, porque tampoco existe en la app: borrar. Anular le
 * pone fecha de baja a la fila y la deja ahí.
 *
 * Sin `CARGA_TOKEN` (o con menos de 32 caracteres) el endpoint contesta 404.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cada función valida lo suyo
type Funcion = (...args: any[]) => Promise<unknown> | unknown;

const LECTURAS: Record<string, Funcion> = {
  "caja.listarProveedores": caja.listarProveedores,
  "caja.balanceDelDia": caja.balanceDelDia,
  "caja.deudaProveedores": caja.deudaProveedores,
  "caja.resumenDelMes": caja.resumenDelMes,
  "caja.ventasPorDia": caja.ventasPorDia,
  "combos.listarCombos": combos.listarCombos,
  "camara.estadoCamara": camara.estadoCamara,
  "camara.transcripciones": camara.transcripciones,
  "camara.analisisCamara": camara.analisisCamara,
  "consignacion.estadoConsignacion": consignacion.estadoConsignacion,
  "compras.historialDeCompras": compras.historialDeCompras,
  "compras.primeraCompra": compras.primeraCompra,
  "compras.obtenerProveedor": compras.obtenerProveedor,
  "compras.deudaDelProveedor": compras.deudaDelProveedor,
  "compras.mesesConCompras": compras.mesesConCompras,
  "consultas.listarClientes": consultas.listarClientes,
  "consultas.obtenerCliente": consultas.obtenerCliente,
  "consultas.listarCandidatos": consultas.listarCandidatos,
  "consultas.listarHistorial": consultas.listarHistorial,
  "lotes.ventasPorFechaYHora": lotes.ventasPorFechaYHora,
  "lotes.gastosDesde": lotes.gastosDesde,
  "lotes.reservaDelAlquiler": lotes.reservaDelAlquiler,
  "finanzas.totalesDelPeriodo": finanzas.totalesDelPeriodo,
  "finanzas.planillaDelPeriodo": finanzas.planillaDelPeriodo,
  "finanzas.repartoAcumulado": finanzas.repartoAcumulado,
  "inversion.listarSocios": inversion.listarSocios,
  "inversion.estadoDeLaInversion": inversion.estadoDeLaInversion,
  "inversion.totalInvertido": inversion.totalInvertido,
  "pedidos.listarPedidos": pedidos.listarPedidos,
  "pedidos.listarPedidosDelPeriodo": pedidos.listarPedidosDelPeriodo,
  "pedidos.pedidosNuevos": pedidos.pedidosNuevos,
  "periodo.hoy": periodo.hoy,
  "periodo.leerPeriodo": periodo.leerPeriodo,
  "periodo.leerFecha": periodo.leerFecha,
  "periodo.resolverRango": periodo.resolverRango,
  "reposicion.leerPedido": reposicion.leerPedido,
  "reposicion.listarPedidos": reposicion.listarPedidos,
  "reposicion.contarPedidosAbiertos": reposicion.contarPedidosAbiertos,
  "tareas.listarTareas": tareas.listarTareas,
  "tareas.contarPendientes": tareas.contarPendientes,
  "avisos.listarAparatos": avisos.listarAparatos,
  "conciliacion.resumenConciliacion": conciliacionDia.resumenConciliacion,
  "conciliacion.previaFacturacion": conciliacionDia.previaFacturacion,
  "cobros.verPagoMp": cobros.verPagoMp,
  "cobros.pagosHechos": cobros.pagosHechos,
  "cobros.movimientosDeCuenta": cobros.movimientosDeCuenta,
  "cobros.comisionesDelPeriodo": cobros.comisionesDelPeriodo,
  "stock.listarStock": stock.listarStock,
  "stock.listarNombresDeProductos": stock.listarNombresDeProductos,
  "stock.listarSinPrecio": stock.listarSinPrecio,
  "stock.buscarPorCodigo": stock.buscarPorCodigo,
  "stock.buscarPorNombre": stock.buscarPorNombre,
  "stock.fichasDeStock": stock.fichasDeStock,
  "stock.listarParaVender": stock.listarParaVender,
  "stock.listarFaltantes": stock.listarFaltantes,
  "stock.entradoSinCompra": stock.entradoSinCompra,
  "stock.stockInicial": stock.stockInicial,
  "stock.listarRecetas": stock.listarRecetas,
  "stock.rindeDeInsumos": stock.rindeDeInsumos,
  "arca.estadoArca": arca.estadoArca,
  "arca.listarFacturas": arca.listarFacturas,
  "arca.totalFacturado": arca.totalFacturado,
  "arca.topeMonotributo": arca.topeMonotributo,
  "stock.catalogoCompacto": stock.catalogoCompacto,
  "stock.codigosCompacto": stock.codigosCompacto,
  "stock.fotosCompacto": stock.fotosCompacto,
  "stock.historialDeStock": stock.historialDeStock,
  "stock.contarFaltantes": stock.contarFaltantes,
  "stock.listarMarcas": stock.listarMarcas,
  "stock.listarSubcategorias": stock.listarSubcategorias,
  "stock.buscarParecidos": buscarParecidos,
  "sucursales.listarSucursales": sucursales.listarSucursales,
  "sucursales.obtenerSucursal": sucursales.obtenerSucursal,
  "sucursales.obtenerVentaPendiente": sucursales.obtenerVentaPendiente,
  "tienda.listarVidriera": tienda.listarVidriera,
  "ventas.resumenDeVentas": ventas.resumenDeVentas,
  "ventas.listarVentas": ventas.listarVentas,
  "ventas.obtenerVenta": ventas.obtenerVenta,
  "ventas.vendidoParaReponer": ventas.vendidoParaReponer,
  "ventas.ventasPorHora": ventas.ventasPorHora,
  "ventas.resumenDeMovimientos": ventas.resumenDeMovimientos,
  "ventas.listarMovimientos": ventas.listarMovimientos,
  "ventas.contarDeudores": ventas.contarDeudores,
};

const ESCRITURAS: Record<string, Funcion> = Object.fromEntries(
  Object.entries(acciones).filter(([, f]) => typeof f === "function"),
) as Record<string, Funcion>;

function buscar(nombre: string): Funcion | null {
  if (nombre.startsWith("leer.")) {
    const clave = nombre.slice(5);
    return Object.hasOwn(LECTURAS, clave) ? LECTURAS[clave] : null;
  }
  return Object.hasOwn(ESCRITURAS, nombre) ? ESCRITURAS[nombre] : null;
}

function catalogo() {
  return {
    escritura: Object.keys(ESCRITURAS).sort(),
    lectura: Object.keys(LECTURAS).map((n) => `leer.${n}`).sort(),
  };
}

function esResultado(
  x: unknown,
): x is { ok: true; datos: unknown } | { ok: false; error: string } {
  return typeof x === "object" && x !== null && "ok" in x && typeof x.ok === "boolean";
}

/** Un bigint rompe JSON.stringify; las fechas salen en ISO. */
function responder(cuerpo: unknown, status = 200) {
  const texto = JSON.stringify(cuerpo, (_, v) =>
    typeof v === "bigint" ? Number(v) : v,
  );
  return new NextResponse(texto, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export async function POST(request: Request) {
  const token = tokenDeCarga();
  if (!token) return new NextResponse(null, { status: 404 });

  if (!cargaAutorizada(request.headers.get("authorization"), token)) {
    return responder({ error: "No autorizado" }, 401);
  }

  let pedido: { accion?: unknown; args?: unknown };
  try {
    pedido = await request.json();
  } catch {
    return responder({ error: "El cuerpo no es JSON" }, 400);
  }

  const nombre = typeof pedido.accion === "string" ? pedido.accion : "";
  if (nombre === "listarAcciones") return responder({ ok: true, resultado: catalogo() });

  const funcion = buscar(nombre);
  if (!funcion) {
    return responder(
      { error: `Acción desconocida: «${nombre}». Pedí «listarAcciones» para ver las que hay.` },
      400,
    );
  }

  const args = pedido.args === undefined ? [] : pedido.args;
  if (!Array.isArray(args)) {
    return responder({ error: "«args» tiene que ser una lista: los argumentos en orden" }, 400);
  }

  try {
    const resultado = await conPermisoInterno(async () => funcion(...args));
    // Las acciones no tiran: devuelven { ok: false, error }. Acá eso sale como
    // error HTTP, no como un 200 que dice "falló" adentro.
    if (esResultado(resultado)) {
      return resultado.ok
        ? responder({ ok: true, resultado: resultado.datos })
        : responder({ error: resultado.error }, 422);
    }
    return responder({ ok: true, resultado: resultado ?? null });
  } catch (error) {
    console.error(`[carga] ${nombre}:`, error);
    return responder(
      { error: error instanceof Error ? error.message : "Algo salió mal" },
      500,
    );
  }
}
