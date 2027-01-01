"use server";

import { revalidatePath } from "next/cache";
import {
  fotoMasCercana,
  guardarAnalisis as guardarAnalisisDeCamara,
  guardarPulida as guardarPulidaDeCamara,
  partesAR,
  ultimoCuadro,
} from "@/lib/camara";
import {
  anularCompra,
  anularGasto,
  anularVenta,
  buscarOCrearProveedor,
  corregirVenta as corregirVenta_,
  acomodarVentasDeMadrugada as acomodarVentasDeMadrugada_,
  modificarVenta as modificarVenta_,
  type RenglonModificado,
  type VentaModificada,
  corregirCompra as corregirCompra_,
  marcarCompraImpaga,
  marcarCompraPagada,
  registrarPase,
  anularPase,
  registrarCompra,
  registrarGasto,
  registrarVenta,
  anotarOrdenDeQr,
  confirmarCobroQr as confirmarCobroQr_,
} from "@/lib/caja";
import {
  anularMovimiento,
  buscarOCrearCliente,
  registrarMovimientos,
  type MovimientoAGuardar,
} from "@/lib/consultas";
import {
  actualizarProducto,
  guardarReceta,
  archivarProducto,
  archivarProductos,
  buscarPorCodigo,
  idDeProducto,
  crearProducto,
  darDeAltaProducto,
  desarchivarProductos,
  existeProducto,
  siguienteCodigoPropio,
  marcarFalta,
  registrarConteos,
  registrarAjuste,
  anularAjuste,
  historialDeStock,
  type ConteoACargar,
  type MovimientoDeStock,
  type FichaProducto,
  type TipoAjuste,
  listarParaVender,
} from "@/lib/stock";
import { codigoValido, normalizarCodigo } from "@/lib/codigos";
import {
  anularMovimientoDeConsignacion,
  registrarDevolucion,
  registrarEntrega,
  registrarPago,
} from "@/lib/consignacion";
import { archivarCombo as archivarCombo_, crearCombo as crearCombo_, type ComboACrear } from "@/lib/combos";
import {
  buscarParecidos,
  identificarEan,
  type CandidatoEan,
  type Parecido,
} from "@/lib/buscar-ean";
import {
  abrirPedido,
  archivarPedido,
  cambiarEnBlanco,
  llenarConLoDeSiempre,
  ponerRenglon,
  sacarRenglon,
} from "@/lib/reposicion";
import type {
  CompraAGuardar,
  GastoAGuardar,
  MedioPago,
  VentaAGuardar,
} from "@/lib/negocio";
import {
  cancelarOrden,
  crearCaja,
  crearOrden,
} from "@/lib/mercadopago";
import { darPorCobradaAMano, intentarCobrarTransferencia } from "@/lib/cobros";
import { recalcularCostosPorTanda as recalcularCostosPorTanda_, type Recalculo } from "@/lib/recalcular-costos";
import {
  agregarSucursal,
  guardarCajaDeSucursal,
  obtenerSucursal,
  obtenerVentaPendiente,
  ordenPendienteDe,
} from "@/lib/sucursales";
import {
  cambiarEstadoDePedido,
  type EstadoPedido,
} from "@/lib/pedidos";
import {
  ajustarAsistente,
  enviarAlAsistente,
  estadoDelAsistente,
  frenarAlAsistente,
  responderAlAsistente,
  quienValido,
  type EstadoAsistente,
  type Quien,
} from "@/lib/asistente";
import type { TareaACrear } from "@/lib/tareas";
import { exigirAdmin, exigirAsistente, exigirSesion } from "@/lib/permisos";
import { rolActual } from "@/lib/sesion";

export type Resultado<T = null> =
  | { ok: true; datos: T }
  | { ok: false; error: string };

function mensaje(error: unknown): string {
  return error instanceof Error ? error.message : "Algo salió mal";
}

export async function guardarMovimientos(
  items: MovimientoAGuardar[],
): Promise<Resultado<{ guardados: number }>> {
  await exigirAdmin();
  try {
    if (!items.length) return { ok: false, error: "No hay nada para guardar" };
    const filas = await registrarMovimientos(items);
    revalidatePath("/", "layout");
    return { ok: true, datos: { guardados: filas.length } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anular(id: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await anularMovimiento(id);
    if (!fila) return { ok: false, error: "Ese movimiento ya estaba anulado" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function crearCliente(
  nombre: string,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const cliente = await buscarOCrearCliente(nombre);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: cliente.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── El libro del negocio: ventas, compras y gastos ───────────────────────── */

/**
 * Al empleado el catálogo le llega sin costos, así que su carrito tampoco los
 * trae: se completan acá. Sin esto, la venta de un producto sin tanda conocida
 * quedaría sin costo y la ganancia no la contaría.
 */
async function conCostos<T extends VentaAGuardar>(entrada: T): Promise<T> {
  if (!entrada.items?.length || (await rolActual()) !== "empleado") return entrada;
  const costos = new Map((await listarParaVender()).map((p) => [p.id, p.costoRealCentavos]));
  return {
    ...entrada,
    items: entrada.items.map((i) =>
      i.productoId ? { ...i, costoUnitarioCentavos: costos.get(i.productoId) ?? null } : i,
    ),
  };
}

export async function guardarVenta(
  entrada: VentaAGuardar,
): Promise<Resultado<{ id: string }>> {
  await exigirSesion();
  try {
    const fila = await registrarVenta(await conCostos(entrada));
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function guardarGasto(
  entrada: GastoAGuardar,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await registrarGasto(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function guardarCompra(
  entrada: CompraAGuardar,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await registrarCompra(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Pagar una compra mueve la salida al día en que salió la plata. */
export async function pagarCompra(
  id: string,
  fecha: string,
  medio: MedioPago,
  socioId?: string | null,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await marcarCompraPagada(id, fecha, medio, undefined, socioId);
    if (!fila) return { ok: false, error: "Esa compra ya no está" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Corregir proveedor, fecha, comprobante, nota o «en blanco» de una compra sin
 * anularla. El medio y quién pagó se corrigen con `pagarCompra`.
 */
export async function corregirCompra(
  id: string,
  cambios: {
    nombreProveedor?: string;
    fecha?: string;
    comprobante?: string | null;
    nota?: string | null;
    enBlanco?: boolean;
  },
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await corregirCompra_(id, cambios);
    if (!fila) return { ok: false, error: "Esa compra ya no está" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function despagarCompra(id: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await marcarCompraImpaga(id);
    if (!fila) return { ok: false, error: "Esa compra ya no está" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Anular no borra: le pone fecha de baja y deja de sumar en el día. */
async function anularDelNegocio(
  quitar: (id: string) => Promise<unknown>,
  id: string,
): Promise<Resultado> {
  try {
    const fila = await quitar(id);
    if (!fila) return { ok: false, error: "Eso ya estaba anulado" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anularVentaDelDia(id: string): Promise<Resultado> {
  await exigirAdmin();
  return anularDelNegocio(anularVenta, id);
}

/**
 * Pasa a su jornada (corte a las 6) las ventas de madrugada que quedaron con
 * la fecha del calendario. Sólo cambia la fecha; no toca plata ni ítems.
 */
export async function acomodarVentasDeMadrugada(dia: string): Promise<Resultado<{ movidas: number }>> {
  await exigirAdmin();
  try {
    const movidas = await acomodarVentasDeMadrugada_(dia);
    revalidatePath("/", "layout");
    return { ok: true, datos: { movidas } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** La nota y el medio de una venta ya cobrada. Los ítems no: eso es anular. */
export async function corregirVenta(
  id: string,
  cambios: { nota: string | null; medio?: MedioPago },
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await corregirVenta_(id, cambios);
    if (!fila) return { ok: false, error: "Esa venta ya no se puede corregir" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Sumar, sacar o cambiar cantidades de una venta ya cobrada. Por abajo anula
 * la vieja y carga la corregida (ver `modificarVenta` en caja.ts).
 */
export async function modificarVenta(
  id: string,
  entrada: { items: RenglonModificado[]; nota?: string | null },
): Promise<Resultado<VentaModificada>> {
  await exigirAdmin();
  try {
    const fila = await modificarVenta_(id, entrada);
    if (!fila) return { ok: false, error: "Esa venta ya no se puede modificar" };
    revalidatePath("/", "layout");
    return { ok: true, datos: fila };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anularGastoDelDia(id: string): Promise<Resultado> {
  await exigirAdmin();
  return anularDelNegocio(anularGasto, id);
}

/**
 * Recalcula por tanda el costo congelado de las ventas desde `desde`
 * (`src/lib/recalcular-costos.ts`). Sin `aplicar`, es sólo la vista previa.
 */
export async function recalcularCostosPorTanda(
  desde: string,
  aplicar = false,
): Promise<Resultado<Recalculo>> {
  await exigirAdmin();
  try {
    const datos = await recalcularCostosPorTanda_(desde, aplicar === true);
    if (datos.aplicado) revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anularCompraDelDia(id: string): Promise<Resultado> {
  await exigirAdmin();
  return anularDelNegocio(anularCompra, id);
}

export async function crearProveedor(
  nombre: string,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const proveedor = await buscarOCrearProveedor(nombre);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: proveedor.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Stock: el catálogo de reposición ─────────────────────────────────────── */

export async function marcarQueFalta(
  id: string,
  falta: boolean,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await marcarFalta(id, falta);
    if (!fila) return { ok: false, error: "Ese producto ya no está" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * El alta completa desde Stock: nombre y, si se sabe, precio, rubro, código,
 * marca y tamaño, en un solo paso. Antes era sólo el nombre y después había
 * que buscarlo en la lista y abrir la ficha para ponerle precio.
 *
 * Lo que se puede validar sin la base se valida ANTES de crear: un código que
 * no cierra no tiene que dejar un producto a medio cargar.
 */
export async function altaDeProducto(
  nombre: string,
  ficha: Omit<FichaProducto, "nombre">,
): Promise<Resultado<{ id: string; nombre: string; desarchivado: boolean }>> {
  await exigirAdmin();
  try {
    if (ficha.codigoBarras && !codigoValido(normalizarCodigo(ficha.codigoBarras))) {
      return {
        ok: false,
        error: "Ese código de barras no cierra: revisá los números.",
      };
    }
    if (ficha.precioVentaCentavos != null && ficha.precioVentaCentavos <= 0) {
      return { ok: false, error: "El precio tiene que ser mayor a cero." };
    }
    if (ficha.fraccionDeId != null) {
      const rinde = ficha.fraccionRinde;
      if (rinde == null || !Number.isInteger(rinde) || rinde < 1) {
        return {
          ok: false,
          error: "Decí cuántos salen de uno: un número entero, 1 o más.",
        };
      }
      if (!(await existeProducto(ficha.fraccionDeId))) {
        return { ok: false, error: "El producto de origen no existe." };
      }
    }

    const alta = await darDeAltaProducto(nombre);
    if (alta.yaEstaba) {
      return {
        ok: false,
        error: `Ya está en Stock como «${alta.producto.nombre}».`,
      };
    }

    const conDatos = Object.values(ficha).some((v) => v != null && v !== "");
    if (conDatos) {
      try {
        await actualizarProducto(alta.producto.id, ficha);
      } catch (error) {
        revalidatePath("/", "layout");
        return {
          ok: false,
          error: `Se creó «${alta.producto.nombre}», pero no se pudieron guardar los datos: ${mensaje(error)}`,
        };
      }
    }

    revalidatePath("/", "layout");
    return {
      ok: true,
      datos: {
        id: alta.producto.id,
        nombre: alta.producto.nombre,
        desarchivado: alta.desarchivado,
      },
    };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Un producto PROPIO: se arma partiendo otro que sí se compra. La bolsita de
 * gomitas sale del bolsón, el cigarrillo suelto del atado.
 *
 * Lo va a usar sobre todo el asistente, que es el que sabe cuántas bolsitas
 * rinde cada bolsón: por eso todo se valida acá y no en la pantalla.
 *
 * `rinde` es cuántas unidades de ÉSTE salen de UNA del origen. El costo no
 * se manda ni se guarda: sale del origen ÷ rinde, siempre al día.
 *
 * Con `codigoPropio` se le asigna un código de barras del kiosco (200…), para
 * los que se venden por precio —"gomitas $1.000"— y llevan etiqueta propia.
 */
export async function crearFraccionado(entrada: {
  nombre: string;
  origenId: string;
  rinde: number;
  precioVentaCentavos?: number | null;
  categoriaId?: string | null;
  imagenUrl?: string | null;
  codigoPropio?: boolean;
}): Promise<Resultado<{ id: string; nombre: string; codigoBarras: string | null }>> {
  await exigirAdmin();
  try {
    const codigoBarras = entrada.codigoPropio
      ? await siguienteCodigoPropio()
      : null;
    const alta = await altaDeProducto(entrada.nombre, {
      fraccionDeId: entrada.origenId,
      fraccionRinde: entrada.rinde,
      precioVentaCentavos: entrada.precioVentaCentavos ?? undefined,
      categoriaId: entrada.categoriaId ?? undefined,
      imagenUrl: entrada.imagenUrl ?? undefined,
      codigoBarras: codigoBarras ?? undefined,
    });
    if (!alta.ok) return alta;
    return {
      ok: true,
      datos: { id: alta.datos.id, nombre: alta.datos.nombre, codigoBarras },
    };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Un código de barras propio sin usar, para un producto que arma el kiosco.
 * NO lo guarda: lo propone, y se guarda con el producto. Si dos lo piden a la
 * vez, el índice único de la base frena al segundo al guardar.
 */
export async function proponerCodigoPropio(): Promise<Resultado<{ codigo: string }>> {
  await exigirAdmin();
  try {
    return { ok: true, datos: { codigo: await siguienteCodigoPropio() } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Qué producto es este código de barras, según los catálogos de los
 * supermercados. NO escribe nada: devuelve un candidato para confirmar.
 *
 * Vive como acción de servidor y no como fetch del navegador por dos razones:
 * las APIs de las tiendas no mandan CORS, y así el mostrador no le habla
 * directo a un dominio ajeno.
 */
export async function identificarCodigo(
  codigo: string,
): Promise<
  Resultado<{
    candidato: CandidatoEan | null;
    parecidos: Parecido[];
    /**
     * Los productos que YA tienen este código, archivados incluidos. Si hay
     * uno activo, no hay nada que dar de alta: es ése. Si es un archivado, el
     * alta va a chocar contra el índice único: hay que sacárselo primero (o
     * desarchivarlo, si es el mismo producto).
     */
    yaLoTiene: { id: string; nombre: string; archivado: boolean }[];
  }>
> {
  await exigirAdmin();
  try {
    const [candidato, duenos] = await Promise.all([identificarEan(codigo), buscarPorCodigo(codigo)]);
    // Lo que el catálogo YA tiene y podría ser esto mismo sin el código
    // cargado. Sin este paso, el alta duplicaría el producto.
    const parecidos = candidato ? await buscarParecidos(candidato) : [];
    const yaLoTiene = duenos.map((d) => ({ id: d.id, nombre: d.nombre, archivado: d.archivadoEn !== null }));
    return { ok: true, datos: { candidato, parecidos, yaLoTiene } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Da de alta un producto a partir de lo que dijo el catálogo, con su código ya
 * pegado. Es el paso que sigue al toque de "es este".
 *
 * El precio de venta NO se pone: queda en `null` y el renglón del carrito lo
 * pide. Un precio inventado acá sería peor que la demora — ver en CLAUDE.md
 * «un ítem sin precio no vale cero».
 */
export async function altaPorCodigo(
  candidato: CandidatoEan,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    // Un código lo tiene un solo producto. Si ya es de otro (casi siempre uno
    // viejo archivado), decirlo con nombre en vez de chocar contra el índice.
    const [dueno] = await buscarPorCodigo(candidato.codigo);
    if (dueno) {
      return {
        ok: false,
        error: dueno.archivadoEn
          ? `Ese código lo tiene «${dueno.nombre}», que está archivado. Desarchivalo si es el mismo, o sacale el código.`
          : `Ese código ya es de «${dueno.nombre}».`,
      };
    }
    const producto = await crearProducto(candidato.nombre);
    await actualizarProducto(producto.id, {
      marca: candidato.marca,
      codigoBarras: candidato.codigo,
      imagenUrl: candidato.imagenUrl,
    });
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: producto.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Sacarlo de la lista sin borrar las compras que lo mencionan. */
export async function archivar(id: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await archivarProducto(id);
    if (!fila) return { ok: false, error: "Ese producto ya estaba archivado" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Lo que se edita a mano de un producto: nombre, marca y cuánto trae cada
 * unidad. El costo y el proveedor no se tocan acá — los escribe la compra.
 */
export async function editarProducto(
  id: string,
  ficha: FichaProducto,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await actualizarProducto(id, ficha);
    if (!fila) return { ok: false, error: "No se pudo guardar ese producto" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * La receta de un producto: qué insumos gasta cada unidad vendida (el pancho
 * gasta 1 pan y 1 salchicha). `cantidad` null = el insumo se usa pero no se
 * mide por unidad (el aderezo). Reemplaza la receta anterior; lista vacía la
 * saca. El stock de los insumos se descuenta solo, por las ventas.
 */
export async function ponerReceta(
  productoId: string,
  items: { insumoId: string; cantidad: number | null }[],
): Promise<Resultado> {
  await exigirAdmin();
  try {
    if (!Array.isArray(items)) return { ok: false, error: "Los insumos van en una lista." };
    await guardarReceta(productoId, items);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Poner la foto a muchos productos de una (el asistente, con las fotos que
 * encontró en los catálogos de los súper). Es lo mismo que editar la ficha
 * uno por uno, sólo la foto: el que falla no frena a los demás y se cuenta.
 */
export async function ponerFotos(
  fotos: { id?: string; codigo?: string; nombre?: string; imagenUrl: string }[],
): Promise<Resultado<{ puestas: number; fallaron: { id: string; error: string }[] }>> {
  await exigirAdmin();
  if (!Array.isArray(fotos) || fotos.length === 0) {
    return { ok: false, error: "No vino ninguna foto" };
  }
  if (fotos.length > 500) return { ok: false, error: "Máximo 500 por vez" };
  let puestas = 0;
  const fallaron: { id: string; error: string }[] = [];
  for (const { id: idDado, codigo, nombre, imagenUrl } of fotos) {
    const id = idDado ?? codigo ?? nombre ?? "?";
    try {
      if (!/^(https:\/\/|\/productos\/)/.test(imagenUrl ?? "")) {
        throw new Error("La foto tiene que ser https o de /productos/");
      }
      const encontrado = await idDeProducto({ id: idDado, codigo, nombre });
      if (!encontrado) throw new Error("No encontré ese producto activo");
      const fila = await actualizarProducto(encontrado, { imagenUrl });
      if (fila) puestas++;
      else fallaron.push({ id, error: "No existe ese producto" });
    } catch (error) {
      fallaron.push({ id, error: mensaje(error) });
    }
  }
  if (puestas) revalidatePath("/", "layout");
  return { ok: true, datos: { puestas, fallaron } };
}

/**
 * Editar muchas fichas de una (el asistente: marcas, nombres, tamaños de todo
 * el catálogo). Es `editarProducto` en fila; el que falla no frena al resto.
 */
export async function editarVarios(
  cambios: { id?: string; codigo?: string; nombre?: string; ficha: FichaProducto }[],
): Promise<Resultado<{ editados: number; fallaron: { id: string; error: string }[] }>> {
  await exigirAdmin();
  if (!Array.isArray(cambios) || cambios.length === 0) {
    return { ok: false, error: "No vino ningún cambio" };
  }
  if (cambios.length > 500) return { ok: false, error: "Máximo 500 por vez" };
  let editados = 0;
  const fallaron: { id: string; error: string }[] = [];
  for (const { id: idDado, codigo, nombre, ficha } of cambios) {
    const id = idDado ?? codigo ?? nombre ?? "?";
    try {
      const encontrado = await idDeProducto({ id: idDado, codigo, nombre });
      if (!encontrado) throw new Error("No encontré ese producto activo");
      const fila = await actualizarProducto(encontrado, ficha);
      if (fila) editados++;
      else fallaron.push({ id, error: "No existe ese producto" });
    } catch (error) {
      fallaron.push({ id, error: mensaje(error) });
    }
  }
  if (editados) revalidatePath("/", "layout");
  return { ok: true, datos: { editados, fallaron } };
}

/** Sacar de la lista varios productos de una, desde la selección múltiple. */
export async function archivarVarios(
  ids: string[],
): Promise<Resultado<{ archivados: number }>> {
  await exigirAdmin();
  try {
    const archivados = await archivarProductos(ids);
    if (!archivados) return { ok: false, error: "No se archivó ninguno" };
    revalidatePath("/", "layout");
    return { ok: true, datos: { archivados } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Un combo: productos distintos que juntos salen un precio (Fernet + Coca). */
export async function crearCombo(
  entrada: ComboACrear,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const combo = await crearCombo_(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: combo };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Dar de baja un combo: deja de armarse en el mostrador. Las ventas quedan. */
export async function archivarCombo(id: string): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    if (!(await archivarCombo_(id))) return { ok: false, error: "No encontré ese combo" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Devolver a la lista productos archivados (con su historial intacto). */
export async function desarchivarVarios(
  ids: string[],
): Promise<Resultado<{ desarchivados: number }>> {
  await exigirAdmin();
  try {
    const desarchivados = await desarchivarProductos(ids);
    revalidatePath("/", "layout");
    return { ok: true, datos: { desarchivados } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Existencias: contar y ajustar ───────────────────────────────────────── */

/**
 * Lo que se contó en la góndola. Uno solo (la celda «Hay» de la planilla) o
 * todos de una (el recuento del local, la carga inicial del asistente): van
 * con el MISMO momento, porque es una sola foto.
 *
 * Contar pisa la cuenta: lo que había antes deja de importar. Es como se
 * corrige una diferencia sin tener que explicarla.
 */
export async function contarStock(
  lista: ConteoACargar[],
  /**
   * Cuándo se contó, si no fue recién (ISO). Para el recuento que se anotó en
   * papel y se carga después: las ventas del medio ya están descontadas en lo
   * que se contó, y si el conteo quedara con la hora de la carga se
   * descontarían dos veces.
   */
  cuando?: string,
): Promise<Resultado<{ contados: number }>> {
  await exigirAdmin();
  try {
    if (!lista.length) return { ok: false, error: "No hay nada contado" };
    let en: Date | undefined;
    if (cuando) {
      en = new Date(cuando);
      if (Number.isNaN(en.getTime())) return { ok: false, error: "Esa fecha no se entiende." };
      if (en.getTime() > Date.now() + 60_000) {
        return { ok: false, error: "No se puede contar en el futuro." };
      }
      if (en.getTime() < Date.now() - 90 * 24 * 3600_000) {
        return { ok: false, error: "Un conteo de hace más de 90 días ya no dice cuánto hay." };
      }
    }
    const filas = await registrarConteos(lista, en);
    revalidatePath("/", "layout");
    return { ok: true, datos: { contados: filas.length } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Lo que se fue sin pasar por la caja: se rompió, se venció, se lo comió
 * alguien de la casa. `cantidad` es cuántas (positivo); con «otro» el signo
 * es el que digas y la nota es obligatoria.
 */
export async function ajustarStock(entrada: {
  productoId: string;
  tipo: TipoAjuste;
  cantidad: number;
  nota?: string | null;
}): Promise<Resultado> {
  await exigirAdmin();
  try {
    await registrarAjuste(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * La historia de un producto para su ficha (sólo lee). Va como acción porque
 * la ficha es un componente de cliente que se abre sobre la planilla.
 */
export async function historialDelProducto(
  id: string,
): Promise<Resultado<MovimientoDeStock[]>> {
  await exigirAdmin();
  try {
    return { ok: true, datos: await historialDeStock(id) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Un conteo o ajuste mal cargado: se anula (la fila queda) y se vuelve a contar. */
export async function anularAjusteDeStock(id: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const fila = await anularAjuste(id);
    if (!fila) return { ok: false, error: "Ese ajuste ya estaba anulado" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Cobrar con el QR del mostrador ──────────────────────────────────────── */

/**
 * Anota la venta y le pone el monto al QR impreso.
 *
 * La venta se guarda PRIMERO y queda pendiente. Es a propósito: si Mercado
 * Pago no contesta, lo que no se puede perder es la venta — queda anotada y se
 * pasa a efectivo a mano. Al revés —crear la orden y después guardar— una
 * caída en el medio deja al cliente pagando algo que el kiosco no registró.
 *
 * Mientras esté pendiente NO cuenta en la caja del día.
 */
export async function cobrarConQr(
  entrada: VentaAGuardar & { sucursalId: string },
): Promise<Resultado<{ ventaId: string; vence: string | null }>> {
  await exigirSesion();
  try {
    const sucursal = await obtenerSucursal(entrada.sucursalId);
    if (!sucursal) return { ok: false, error: "No encontré esa sucursal" };
    if (!sucursal.mpExternalPosId) {
      return {
        ok: false,
        error: "Esa sucursal todavía no tiene el QR de Mercado Pago creado.",
      };
    }

    const venta = await registrarVenta({ ...(await conCostos(entrada)), pendiente: true });

    /*
     * Antes de poner el monto nuevo hay que sacar el anterior: la
     * documentación de Mercado Pago no dice qué muestra el QR si hay dos
     * órdenes abiertas a la vez, y no es algo para averiguar con el cliente
     * adelante.
     */
    const anterior = await ordenPendienteDe(sucursal.id, venta.id);
    if (anterior) await cancelarOrden(sucursal, anterior);

    let orden;
    try {
      orden = await crearOrden(sucursal, {
        totalCentavos: venta.montoCentavos,
        // El id de la venta es único y no dice nada de nadie: sirve de
        // referencia sin mandarle datos del cliente a Mercado Pago.
        referencia: venta.id,
      });
    } catch (error) {
      // La venta queda pendiente igual. Es lo correcto: existe, se ve, y se
      // cobra por otro medio sin volver a cargar el carrito.
      return {
        ok: false,
        error:
          mensaje(error) +
          " La venta quedó anotada como pendiente: cobrala por otro medio o reintentá.",
      };
    }

    await anotarOrdenDeQr(venta.id, orden.ordenId);
    revalidatePath("/", "layout");
    return { ok: true, datos: { ventaId: venta.id, vence: orden.vence } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Da por cobrada la venta de esa orden. La llama el webhook de Mercado Pago.
 *
 * Vive acá y no en el route handler para que la escritura siga teniendo una
 * sola puerta, que es lo que pide el repo: el webhook valida quién llama y
 * después entra por donde entran todos.
 */
export async function confirmarCobroQr(ordenId: string): Promise<boolean> {
  await exigirAdmin();
  const confirmada = await confirmarCobroQr_(ordenId);
  if (confirmada) revalidatePath("/", "layout");
  return confirmada;
}

/** Si el cliente nunca pagó: se saca el monto del QR y se anula la venta. */
export async function soltarCobroQr(ventaId: string): Promise<Resultado> {
  await exigirSesion();
  try {
    const venta = await obtenerVentaPendiente(ventaId);
    if (!venta) return { ok: false, error: "Esa venta ya no está pendiente" };

    if (venta.sucursalId && venta.mpOrderId) {
      const sucursal = await obtenerSucursal(venta.sucursalId);
      if (sucursal) await cancelarOrden(sucursal, venta.mpOrderId);
    }

    await anularVenta(ventaId);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Cobrar por transferencia al alias ───────────────────────────────────── */

/**
 * Anota la venta esperando una transferencia por ese monto.
 *
 * Igual que el QR: la venta se guarda pendiente y NO cuenta en la caja hasta
 * que llegue la plata. El medio es Mercado Pago porque el alias de la caja es
 * de Mercado Pago. Quién es el cliente no se pregunta: lo dice Mercado Pago
 * cuando llega la transferencia (ver `revisarTransferencia`).
 */
export async function cobrarPorTransferencia(
  entrada: VentaAGuardar & { sucursalId: string },
): Promise<Resultado<{ ventaId: string; montoCentavos: number }>> {
  await exigirSesion();
  try {
    const sucursal = await obtenerSucursal(entrada.sucursalId);
    if (!sucursal?.mpAccessToken) {
      return {
        ok: false,
        error: "Esta sucursal no está conectada a Mercado Pago: no puedo ver las transferencias.",
      };
    }
    const venta = await registrarVenta({
      ...(await conCostos(entrada)),
      medio: "mercadopago",
      pendiente: true,
    });
    revalidatePath("/", "layout");
    return {
      ok: true,
      datos: { ventaId: venta.id, montoCentavos: venta.montoCentavos },
    };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * ¿Llegó la transferencia de esta venta? La llama el mostrador cada pocos
 * segundos mientras espera.
 *
 * Mercado Pago no avisa las transferencias que recibe una cuenta (no hay
 * webhook para eso), así que se le pregunta. Se cruza por monto exacto y hora
 * (`elegirTransferencia`) y, si aparece, se confirma y la venta queda a nombre
 * de quien pagó con los datos que manda Mercado Pago.
 */
export async function revisarTransferencia(ventaId: string): Promise<
  Resultado<
    | { estado: "esperando" }
    | { estado: "cancelada" }
    | {
        estado: "cobrada";
        pagador: string | null;
        cliente: { id: string; nombre: string; nuevo: boolean } | null;
      }
  >
> {
  await exigirSesion();
  try {
    const r = await intentarCobrarTransferencia(ventaId);
    if (r.estado !== "cobrada") return { ok: true, datos: { estado: r.estado } };
    revalidatePath("/", "layout");
    return {
      ok: true,
      datos: {
        estado: "cobrada",
        pagador: r.cobro?.pagadorNombre ?? null,
        cliente: r.cliente,
      },
    };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * «Ya está cobrada»: el que atiende vio el pago (el débito del posnet tarda
 * hasta una hora en aparecer en Mercado Pago) y no quiere seguir esperando.
 * La venta cuenta desde ya; el cobro se le pega solo cuando aparece.
 */
export async function darPorCobrada(ventaId: string): Promise<Resultado> {
  await exigirSesion();
  try {
    const hecha = await darPorCobradaAMano(ventaId);
    if (!hecha) return { ok: false, error: "Esa venta ya no está esperando." };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Une un cobro de Mercado Pago con una venta que existe y no tiene cobro (la
 * que quedó esperando o la cargada como MP/banco). Es para el asistente,
 * después de validar la conciliación del día: monto exacto y el cobro vuelto
 * a pedir a Mercado Pago (`asociarCobroConVenta`). Una venta en efectivo no
 * se cambia por acá.
 */
export async function asociarCobro(
  mpId: string,
  ventaId: string,
): Promise<Resultado<{ cliente: { id: string; nombre: string; nuevo: boolean } | null }>> {
  await exigirAdmin();
  try {
    const { asociarCobroConVenta } = await import("@/lib/cobros");
    const datos = await asociarCobroConVenta(String(mpId), String(ventaId));
    revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Asocia de una vez las cruzadas por monto y hora de un período que nunca
 * quedaron vinculadas (los primeros días no se guardaba el vínculo). Es lo que
 * deja facturar esas ventas para atrás.
 */
export async function asociarCruzadasDelPeriodo(
  desde: string,
  hasta?: string,
): Promise<Resultado<{ asociadas: number; fallas: { dia: string; mpId: string; ventaId: string; error: string }[] }>> {
  await exigirAdmin();
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(desde))) return { ok: false, error: "Falta el día de arranque (AAAA-MM-DD)" };
    const { asociarCruzadasDelPeriodo: asociar } = await import("@/lib/conciliacion-dia");
    const datos = await asociar(String(desde), hasta ? String(hasta) : undefined);
    revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Sucursales ──────────────────────────────────────────────────────────── */

export async function crearSucursal(nombre: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    await agregarSucursal(nombre);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Crea del lado de Mercado Pago la sucursal y la caja, y guarda el QR.
 *
 * Se hace una sola vez por local: el QR que vuelve de acá es el papel que se
 * imprime y se pega en la pared.
 */
export async function crearQrDeSucursal(
  sucursalId: string,
  ubicacion: {
    calle: string;
    numero: string;
    ciudad: string;
    provincia: string;
    latitud: number;
    longitud: number;
  },
): Promise<Resultado> {
  await exigirAdmin();
  try {
    const sucursal = await obtenerSucursal(sucursalId);
    if (!sucursal) return { ok: false, error: "No encontré esa sucursal" };

    const caja = await crearCaja(sucursal, ubicacion);
    await guardarCajaDeSucursal(sucursalId, caja);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Mover un pedido de la tienda de estado. Lo aprieta el kiosquero. */
export async function moverPedido(
  id: string,
  estado: EstadoPedido,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    await cambiarEstadoDePedido(id, estado);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Pedidos de reposición ─────────────────────────────────────────────── */

export async function abrirPedidoDeReposicion(
  proveedorId: string,
  enBlanco: boolean,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await abrirPedido(proveedorId, enBlanco);
    revalidatePath("/reponer");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function traerLoDeSiempre(
  reposicionId: string,
): Promise<Resultado<{ agregados: number }>> {
  await exigirAdmin();
  try {
    const agregados = await llenarConLoDeSiempre(reposicionId);
    revalidatePath("/reponer");
    return { ok: true, datos: { agregados } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function guardarRenglonDePedido(
  reposicionId: string,
  productoId: string,
  datos: {
    cantidad?: number;
    unidadesPorBulto?: number;
    importeBultoCentavos?: number | null;
  },
): Promise<Resultado> {
  await exigirAdmin();
  try {
    await ponerRenglon(reposicionId, productoId, datos);
    revalidatePath("/reponer");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function sacarRenglonDePedido(id: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    await sacarRenglon(id);
    revalidatePath("/reponer");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function cambiarEnBlancoDelPedido(
  id: string,
  enBlanco: boolean,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    await cambiarEnBlanco(id, enBlanco);
    revalidatePath("/reponer");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function archivarPedidoDeReposicion(
  id: string,
): Promise<Resultado> {
  await exigirAdmin();
  try {
    await archivarPedido(id);
    revalidatePath("/reponer");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── El asistente del kiosco (vive en Agents: src/lib/asistente.ts) ──────── */

/** Hasta cuánto se le manda por mensaje: las fotos llegan ya achicadas desde el celular. */
const MAX_ADJUNTOS = 8;
const MAX_BYTES_ADJUNTOS = 11 * 1024 * 1024;

/**
 * Le escribe al asistente, con fotos si hay. No guarda nada acá: el mensaje
 * entra a su charla en Agents, que es la única verdad de la conversación.
 */
export async function escribirAlAsistente(
  formulario: FormData,
): Promise<Resultado<{ adjuntos: number }>> {
  await exigirAsistente(formulario.get("quien") ?? "p");
  try {
    const quien = quienValido(formulario.get("quien") ?? "p");
    const texto = String(formulario.get("texto") ?? "").trim();
    const archivos = formulario
      .getAll("fotos")
      .filter((f): f is File => f instanceof File && f.size > 0);
    if (!texto && !archivos.length) {
      return { ok: false, error: "Escribí algo o mandá una foto" };
    }
    if (archivos.length > MAX_ADJUNTOS) {
      return { ok: false, error: `Hasta ${MAX_ADJUNTOS} fotos por mensaje` };
    }
    const total = archivos.reduce((t, f) => t + f.size, 0);
    if (total > MAX_BYTES_ADJUNTOS) {
      return { ok: false, error: "Las fotos pesan demasiado: mandalas de a menos" };
    }
    const adjuntos = await Promise.all(
      archivos.map(async (f) => ({
        nombre: f.name || "foto.jpg",
        datos: Buffer.from(await f.arrayBuffer()).toString("base64"),
      })),
    );
    const r = await enviarAlAsistente(quien, texto, adjuntos);
    return { ok: true, datos: { adjuntos: r.adjuntos } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function frenarElAsistente(
  quien: Quien = "p",
): Promise<Resultado<{ frenado: boolean }>> {
  await exigirAsistente(quien);
  try {
    const r = await frenarAlAsistente(quienValido(quien));
    return { ok: true, datos: { frenado: r.frenado } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Contestar desde el chat del kiosco la pregunta con botones que dejó abierta el
 * asistente. No escribe nada del negocio: le pasa la respuesta a la sesión.
 */
export async function contestarAlAsistente(
  quien: Quien,
  id: string,
  elegidas: number[][],
  textos: (string | null)[],
): Promise<Resultado<null>> {
  await exigirAsistente(quien);
  try {
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
      return { ok: false, error: "Esa pregunta no existe" };
    }
    const limpias = (Array.isArray(elegidas) ? elegidas : []).slice(0, 4).map((l) =>
      (Array.isArray(l) ? l : []).filter((i) => Number.isInteger(i) && i >= 0 && i < 10).slice(0, 10),
    );
    const escritas = (Array.isArray(textos) ? textos : []).slice(0, 4).map((t) =>
      typeof t === "string" && t.trim() ? t.trim().slice(0, 2000) : null,
    );
    await responderAlAsistente(quienValido(quien), id, limpias, escritas);
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function comoEstaElAsistente(
  quien: Quien = "p",
): Promise<Resultado<EstadoAsistente>> {
  await exigirAsistente(quien);
  try {
    return { ok: true, datos: await estadoDelAsistente(quienValido(quien)) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** El modelo y el esfuerzo del asistente (el selector de la caja del chat). */
export async function ajustarElAsistente(
  modelo?: string,
  esfuerzo?: string,
  quien: Quien = "p",
): Promise<Resultado<EstadoAsistente>> {
  await exigirAsistente(quien);
  try {
    return { ok: true, datos: await ajustarAsistente(quienValido(quien), modelo, esfuerzo) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Un cobro de Mercado Pago que no se anotó pasa a ser una venta suelta. */
/**
 * «Ese cobro de Mercado Pago no era una venta» (plata de un socio, un
 * reintegro…). Queda anotado con el motivo: la conciliación no lo pregunta más
 * y no se factura. Se deshace con `deshacerNoVenta`.
 */
export async function marcarCobroNoVenta(mpId: string, motivo: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const { marcarCobroNoVenta: marcar } = await import("@/lib/cobros");
    await marcar(mpId, motivo);
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function deshacerNoVenta(mpId: string): Promise<Resultado> {
  await exigirAdmin();
  try {
    const { volverACobroSinVenta } = await import("@/lib/cobros");
    if (!(await volverACobroSinVenta(mpId))) return { ok: false, error: "Ese cobro no estaba marcado" };
    revalidatePath("/", "layout");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Plata que pasó de una caja a otra: del cajón a Mercado Pago, al banco, etc.
 * No es venta ni gasto: mueve el reparto por medio del día, no el total. Si se
 * dice el `mpId` del cobro que la reflejó, ese cobro queda «no era venta».
 */
export async function pasarEntreCajas(entrada: {
  fecha: string;
  de: MedioPago;
  a: MedioPago;
  montoCentavos: number;
  nota?: string | null;
  mpId?: string | null;
}): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    if (entrada.mpId) {
      const { traerCobroAprobado } = await import("@/lib/cobros");
      const { cobro } = await traerCobroAprobado(entrada.mpId);
      if (cobro.montoCentavos !== entrada.montoCentavos) {
        return { ok: false, error: "El monto no es el del cobro de Mercado Pago" };
      }
    }
    const fila = await registrarPase(entrada);
    if (entrada.mpId) {
      const { marcarCobroNoVenta: marcar } = await import("@/lib/cobros");
      await marcar(entrada.mpId, `Pase de caja${entrada.nota ? `: ${entrada.nota}` : ""}`);
    }
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anularPaseDeCaja(id: string): Promise<Resultado> {
  await exigirAdmin();
  return anularDelNegocio(anularPase, id);
}

export async function cargarVentaDesdeCobro(
  mpId: string,
): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const { cargarVentaDeCobro } = await import("@/lib/cobros");
    const datos = await cargarVentaDeCobro(mpId);
    revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Avisos al celular y tareas (Agus, 07/12) ─────────────────────────────── */

/** Anotar este aparato para que le lleguen los avisos de P o de D. */
export async function activarAvisos(
  quien: string,
  suscripcion: unknown,
  aparato?: string | null,
): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    const { suscribir } = await import("@/lib/avisos");
    await suscribir(quienValido(quien), suscripcion, aparato);
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function desactivarAvisos(endpoint: string): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    const { darDeBaja } = await import("@/lib/avisos");
    await darDeBaja(endpoint);
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Mandar un aviso ya mismo al celular de P o de D, sin tarea (para probar, o
 * para un «ya llegó el proveedor»). Devuelve a cuántos aparatos salió.
 */
export async function mandarAviso(
  quien: string,
  titulo: string,
  texto: string,
  url?: string | null,
): Promise<Resultado<{ aparatos: number }>> {
  await exigirAdmin();
  try {
    const { avisarA } = await import("@/lib/avisos");
    const aparatos = await avisarA(quienValido(quien), { titulo, texto, url: url ?? "/" });
    if (!aparatos) return { ok: false, error: "No hay ningún celular con los avisos activados para ese socio" };
    return { ok: true, datos: { aparatos } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * Una tarea con dueño. `avisarEn` en hora de Argentina («2026-12-08T10:00») o
 * ISO con zona; `repetirCadaMin` para insistir hasta que esté hecha.
 */
export async function crearTarea(tarea: TareaACrear): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const { crearTarea: crear } = await import("@/lib/tareas");
    const t = await crear(tarea);
    revalidatePath("/tareas");
    return { ok: true, datos: { id: t.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function marcarTareaHecha(id: string): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    const { marcarHecha } = await import("@/lib/tareas");
    if (!(await marcarHecha(id))) return { ok: false, error: "Esa tarea no está pendiente" };
    revalidatePath("/tareas");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function reabrirTarea(id: string): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    const { reabrir } = await import("@/lib/tareas");
    if (!(await reabrir(id))) return { ok: false, error: "Esa tarea no estaba hecha" };
    revalidatePath("/tareas");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function anularTarea(id: string): Promise<Resultado<null>> {
  await exigirAdmin();
  try {
    const { anularTarea: anular } = await import("@/lib/tareas");
    if (!(await anular(id))) return { ok: false, error: "No encontré esa tarea" };
    revalidatePath("/tareas");
    return { ok: true, datos: null };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Factura electrónica (ARCA) ──────────────────────────────────────────── */

/**
 * Crea la configuración de ARCA (genera la clave y el pedido de certificado,
 * que no salen del servidor salvo el pedido, que es público) o cambia el punto
 * de venta.
 */
export async function configurarArca(datos: {
  cuit: string;
  nombre?: string;
  puntoVenta?: number | null;
  ambiente?: "produccion" | "homologacion";
}): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { configurar } = await import("@/lib/arca/facturacion");
    return { ok: true, datos: await configurar(datos) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Guarda el certificado (.crt, público) que devolvió ARCA. */
export async function cargarCertificadoArca(pem: string): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { cargarCertificado } = await import("@/lib/arca/facturacion");
    return { ok: true, datos: await cargarCertificado(pem) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Prueba la conexión con ARCA sin facturar nada. */
export async function probarArca(): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { probarConexion } = await import("@/lib/arca/facturacion");
    return { ok: true, datos: await probarConexion() };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Factura un cobro de Mercado Pago a mano (o reintenta uno rechazado). */
export async function facturarCobroMp(mpId: string): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { facturarCobro } = await import("@/lib/arca/facturacion");
    const datos = await facturarCobro(String(mpId));
    revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Reintenta las facturas que ARCA rechazó, por tandas: se vuelve a llamar mientras `quedan`. */
export async function reintentarFacturas(tope?: number): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { reintentarRechazadas } = await import("@/lib/arca/facturacion");
    const datos = await reintentarRechazadas(tope);
    revalidatePath("/", "layout");
    return { ok: true, datos };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Prende la factura automática de cada cobro con venta, desde ahora (o `desde`). */
export async function prenderFacturacion(desde?: string | null): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { prender } = await import("@/lib/arca/facturacion");
    return { ok: true, datos: await prender(desde) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

export async function apagarFacturacion(): Promise<Resultado<unknown>> {
  await exigirAdmin();
  try {
    const { apagar } = await import("@/lib/arca/facturacion");
    return { ok: true, datos: await apagar() };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/* ── Mercadería en consignación ──────────────────────────────────────────── */

/**
 * Alguien deja mercadería a consignación: no se paga nada ahora, se le debe
 * `costoUnitarioCentavos` por cada unidad que se venda. Suma stock.
 */
export async function recibirConsignacion(entrada: {
  proveedorId: string;
  productoId: string;
  cantidad: number;
  costoUnitarioCentavos: number;
  fecha?: string;
  nota?: string | null;
}): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await registrarEntrega(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Se le devuelve lo que no se vendió. Resta stock; no puede pasar de lo que queda. */
export async function devolverConsignacion(entrada: {
  proveedorId: string;
  productoId: string;
  cantidad: number;
  fecha?: string;
  nota?: string | null;
}): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await registrarDevolucion(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Se le paga lo que se le debe: la plata sale de la caja (`medio`) ese día. */
export async function pagarConsignacion(entrada: {
  proveedorId: string;
  montoCentavos: number;
  medio: MedioPago;
  fecha?: string;
  nota?: string | null;
}): Promise<Resultado<{ id: string }>> {
  await exigirAdmin();
  try {
    const fila = await registrarPago(entrada);
    revalidatePath("/", "layout");
    return { ok: true, datos: { id: fila.id } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/** Anular una entrega, devolución o pago de consignación (la fila queda). */
export async function anularMovimientoConsignacion(id: string): Promise<Resultado> {
  await exigirAdmin();
  return anularDelNegocio(anularMovimientoDeConsignacion, id);
}

/**
 * El asistente anota su análisis de las grabaciones de un día (resumen y
 * momentos destacados). Se escribe en la carpeta de la cámara, no en la base:
 * son notas sobre el video, y los destacados se suman sin duplicar.
 */
export async function guardarAnalisisCamara(entrada: {
  dia: string;
  resumen?: string;
  destacados?: {
    archivo: string;
    hora: string;
    titulo: string;
    motivo: string;
    tipo: "venta_sin_cargar" | "faltante" | "proveedor" | "precio" | "problema" | "otro";
    segundo?: number;
  }[];
}): Promise<Resultado<{ dia: string; destacados: number; resumen: boolean }>> {
  await exigirAdmin();
  try {
    return { ok: true, datos: await guardarAnalisisDeCamara(entrada) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * El asistente «mira» la cámara: le manda a su chat, como adjunto, el cuadro
 * en vivo (sin `hora`) o la foto guardada más cercana a una hora del día.
 * No escribe nada del negocio; sólo manda la imagen.
 */
export async function verCamara(entrada: {
  quien?: "p" | "d";
  dia?: string;
  hora?: string;
}): Promise<Resultado<{ dia: string; hora: string }>> {
  await exigirAdmin();
  try {
    const quien = quienValido(entrada.quien ?? "p");
    let foto: { dia: string; hora: string; bytes: Buffer } | null = null;
    if (entrada.hora) {
      const dia = entrada.dia ?? partesAR(Date.now()).dia;
      const f = await fotoMasCercana(dia, entrada.hora);
      if (f) foto = { dia, ...f };
    } else {
      const c = ultimoCuadro();
      if (c) {
        const { dia, hora } = partesAR(c.en);
        foto = { dia, hora: hora.replaceAll("-", ":"), bytes: c.bytes };
      }
    }
    if (!foto) return { ok: false, error: "No hay imagen para ese momento (¿estaba transmitiendo?)." };
    await enviarAlAsistente(quien, `[Cámara] Cuadro del ${foto.dia} a las ${foto.hora}.`, [
      { nombre: `camara-${foto.dia}-${foto.hora.replaceAll(":", "")}.jpg`, datos: foto.bytes.toString("base64") },
    ]);
    return { ok: true, datos: { dia: foto.dia, hora: foto.hora } };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}

/**
 * El asistente guarda la versión pulida de la transcripción de un tramo, con
 * una línea por intervención y prefijo `Nombre: …`. Va al json del tramo en la
 * carpeta de la cámara (no en la base) y NUNCA pisa el texto original.
 */
export async function guardarTranscripcionPulida(entrada: {
  dia: string;
  archivo: string;
  texto: string;
  hablantes?: string[];
}): Promise<Resultado<{ dia: string; archivo: string; hablantes: string[] }>> {
  await exigirAdmin();
  try {
    return { ok: true, datos: await guardarPulidaDeCamara(entrada) };
  } catch (error) {
    return { ok: false, error: mensaje(error) };
  }
}
