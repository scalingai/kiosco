import { NextResponse } from "next/server";
import {
  agregarProducto,
  archivarVarios,
  editarProducto,
  guardarCompra,
} from "@/app/acciones";
import { listarProveedores } from "@/lib/caja";
import { listarStock, listarSubcategorias } from "@/lib/stock";
import { cargaAutorizada, tokenDeCarga } from "@/lib/sesion";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Carga remota: el catálogo y las compras desde fuera de la app.
 *
 * Existe porque la base de producción sólo se alcanza por un túnel SSH desde
 * la compu de Agus, y la carga grande (la lista inicial, las facturas del
 * mayorista) se arma desde una sesión en la nube que no puede abrir SSH. Esto
 * le da a esa sesión una puerta por HTTPS. (Decisión de Agus, 2026-12-01.)
 *
 * Lo que NO es, y no tiene que llegar a ser:
 *
 * - NO escribe por su cuenta. Cada acción llama a la MISMA función de
 *   `src/app/acciones.ts` que usa la pantalla, así que la regla «toda
 *   escritura pasa por acciones.ts» se sigue cumpliendo: esto es otra entrada
 *   a esa puerta, no una puerta nueva.
 * - NO borra. No hay acción de borrar ni de anular: vaciar el catálogo es
 *   archivar, igual que desde la pantalla. Un token filtrado puede ensuciar el
 *   catálogo, pero no hacer desaparecer la historia.
 * - NO toca el fiado ni las ventas. La lista de acciones es cerrada: lo que no
 *   está en ACCIONES contesta 400.
 *
 * Autenticación: `Authorization: Bearer <CARGA_TOKEN>`, comparado en tiempo
 * constante. Sin la variable, el endpoint contesta 404.
 */

type Pedido = { accion?: unknown; datos?: unknown };

/* eslint-disable @typescript-eslint/no-explicit-any -- la forma la valida cada acción */
const ACCIONES: Record<string, (datos: any) => Promise<unknown>> = {
  // ── lectura ──
  listarProductos: async () => {
    const filas = await listarStock();
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      marca: f.marca,
      categoria: f.categoria,
      subcategoria: f.subcategoria,
      costoRealCentavos: f.costoRealCentavos,
      precioVentaCentavos: f.precioVentaCentavos,
      ultimaCompra: f.ultimaCompra,
    }));
  },
  listarSubcategorias: () => listarSubcategorias(),
  listarProveedores: () => listarProveedores(),

  // ── escritura: siempre por acciones.ts ──
  agregarProducto: (d: { nombre: string }) => agregarProducto(String(d?.nombre ?? "")),
  editarProducto: (d: { id: string; ficha: object }) => editarProducto(String(d?.id ?? ""), d?.ficha ?? {}),
  archivarVarios: (d: { ids: string[] }) =>
    archivarVarios(Array.isArray(d?.ids) ? d.ids.map(String) : []),
  guardarCompra: (d: Parameters<typeof guardarCompra>[0]) => guardarCompra(d),
};
/* eslint-enable @typescript-eslint/no-explicit-any */

function esResultado(
  x: unknown,
): x is { ok: true; datos: unknown } | { ok: false; error: string } {
  return typeof x === "object" && x !== null && "ok" in x && typeof x.ok === "boolean";
}

export async function POST(request: Request) {
  const token = tokenDeCarga();
  if (!token) return new NextResponse(null, { status: 404 });

  if (!cargaAutorizada(request.headers.get("authorization"), token)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  let pedido: Pedido;
  try {
    pedido = (await request.json()) as Pedido;
  } catch {
    return NextResponse.json({ error: "El cuerpo no es JSON" }, { status: 400 });
  }

  const nombre = typeof pedido.accion === "string" ? pedido.accion : "";
  const accion = Object.hasOwn(ACCIONES, nombre) ? ACCIONES[nombre] : null;
  if (!accion) {
    return NextResponse.json(
      { error: `Acción desconocida. Las que hay: ${Object.keys(ACCIONES).join(", ")}` },
      { status: 400 },
    );
  }

  try {
    const resultado = await accion(pedido.datos);
    // Las acciones de acciones.ts no tiran: devuelven { ok: false, error }.
    // Acá eso tiene que salir como error HTTP, no como un 200 que dice "falló".
    if (esResultado(resultado)) {
      return resultado.ok
        ? NextResponse.json({ ok: true, resultado: resultado.datos })
        : NextResponse.json({ error: resultado.error }, { status: 422 });
    }
    return NextResponse.json({ ok: true, resultado });
  } catch (error) {
    console.error(`[carga] ${nombre}:`, error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Algo salió mal" },
      { status: 500 },
    );
  }
}
