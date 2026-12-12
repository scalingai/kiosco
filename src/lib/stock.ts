import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, type DB } from "@/db/client";
import {
  categorias,
  compras,
  comprasItems,
  consignacionMovimientos,
  marcas,
  productos,
  proveedores,
  recetasItems,
  stockAjustes,
  ventas,
  ventasItems,
} from "@/db/schema";
import {
  calcularExistencias,
  existenciaDe,
  fechaArgentina,
  raizDe as raizDeExistencias,
  MOTIVOS_AJUSTE,
  type Existencia,
  type RecetaItem,
  type TipoAjuste,
  type Vinculo,
} from "@/lib/existencias";
import {
  calcularMargen,
  costoConIva,
  costoDeReferencia,
  netoDelRenglon,
  precioSugerido,
  type Margen,
  type Unidad,
} from "@/lib/negocio";
import { normalizarNombre } from "@/lib/nombres";
import { calcularRinde, type CompraDeInsumo, type TramoDeRinde } from "@/lib/rinde";
import { armarTandas, costoDeLaSalida, type Tanda } from "@/lib/tandas";
import { codigoPropio, codigoValido, normalizarCodigo, PREFIJO_PROPIO } from "@/lib/codigos";

// Se re-exporta para no romper lo que ya la importaba de acá. La definición
// vive en `codigos.ts` porque el mostrador (cliente) también la necesita.
export { codigoValido, pareceCodigoDeBarras } from "@/lib/codigos";

/** La misma tabla otra vez, para poder leer la categoría padre en la consulta. */
const padre = alias(categorias, "categoria_padre");
const origen = alias(productos, "producto_origen");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ejecutor = Pick<DB, "select" | "insert" | "update">;

/**
 * Igual que clientes y proveedores: por nombre normalizado, y el índice único
 * evita duplicados si dos cargas caen juntas.
 */
export async function buscarOCrearProductoCon(db: Ejecutor, nombre: string) {
  const limpio = nombre.trim();
  if (!limpio) return null;
  const normalizado = normalizarNombre(limpio);
  if (!normalizado) return null;

  const [existente] = await db
    .select()
    .from(productos)
    .where(eq(productos.nombreNormalizado, normalizado))
    .limit(1);
  if (existente) return existente;

  const [creado] = await db
    .insert(productos)
    .values({ nombre: limpio, nombreNormalizado: normalizado })
    .onConflictDoNothing({ target: productos.nombreNormalizado })
    .returning();
  if (creado) return creado;

  const [ganadorDeLaCarrera] = await db
    .select()
    .from(productos)
    .where(eq(productos.nombreNormalizado, normalizado))
    .limit(1);
  return ganadorDeLaCarrera ?? null;
}

/**
 * Los productos para elegir al cargar una compra.
 *
 * Van con su precio de venta y su multiplicador porque el renglón los necesita
 * para dos cosas: sugerir a cuánto venderlo, y avisar si el precio que estás
 * poniendo hoy es distinto del que tenía. Sin eso, el precio de la góndola
 * cambia sin que nadie lo note.
 */
export async function listarNombresDeProductos() {
  const db = await getDb();
  return db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      precioVentaCentavos: productos.precioVentaCentavos,
      multiplicadorMilesimas: productos.multiplicadorMilesimas,
    })
    .from(productos)
    .where(isNull(productos.archivadoEn))
    .orderBy(asc(productos.nombre));
}

/**
 * Los productos activos a los que nadie les puso precio de venta.
 *
 * Existe para el asistente: el catálogo entero no entra en una respuesta de
 * `/api/carga`, y «¿qué no tiene precio?» es una pregunta de todos los días.
 * Solo nombre e id: es una lista para completar, no una ficha.
 */
export async function listarSinPrecio() {
  const db = await getDb();
  return db
    .select({ id: productos.id, nombre: productos.nombre })
    .from(productos)
    .where(and(isNull(productos.archivadoEn), isNull(productos.precioVentaCentavos)))
    .orderBy(asc(productos.nombre));
}

/**
 * Las filas de Stock (costo, precio, margen, lo que hay) de unos pocos
 * productos. El listado entero no entra en una respuesta de `/api/carga`, y
 * el asistente casi siempre pregunta por uno: «¿cuánto me cuesta la Coca?».
 */
export async function fichasDeStock(ids: string[]): Promise<FilaStock[]> {
  const buscados = new Set(ids);
  return (await listarStock()).filter((f) => buscados.has(f.id));
}

/**
 * Quién tiene un código de barras, archivado o no.
 *
 * El código es único en toda la tabla, archivados incluidos: cuando pegarlo
 * en un producto choca, casi siempre lo tiene uno viejo archivado, y ninguna
 * otra lectura lo muestra. Sin esto el asistente no puede liberar el código.
 */
/**
 * El id de un producto ACTIVO a partir de su id, su código de barras o su
 * nombre (normalizado, como el índice único). Para los cambios en lote del
 * asistente, que conoce el nombre o el código pero no siempre el id.
 */
export async function idDeProducto(ref: {
  id?: string;
  codigo?: string;
  nombre?: string;
}): Promise<string | null> {
  if (ref.id) return ref.id;
  const db = await getDb();
  if (ref.codigo?.trim()) {
    const [fila] = await db
      .select({ id: productos.id })
      .from(productos)
      .where(and(eq(productos.codigoBarras, ref.codigo.trim()), isNull(productos.archivadoEn)));
    if (fila) return fila.id;
  }
  if (ref.nombre?.trim()) {
    const [fila] = await db
      .select({ id: productos.id })
      .from(productos)
      .where(
        and(
          eq(productos.nombreNormalizado, normalizarNombre(ref.nombre)),
          isNull(productos.archivadoEn),
        ),
      );
    if (fila) return fila.id;
  }
  return null;
}

export async function buscarPorCodigo(codigo: string) {
  const db = await getDb();
  return db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      archivadoEn: productos.archivadoEn,
    })
    .from(productos)
    .where(eq(productos.codigoBarras, codigo.trim()));
}

/**
 * Productos ACTIVOS cuyo nombre normalizado contiene TODAS las palabras dadas
 * ("lucky 20" encuentra "Lucky Strike Común 20"). Para el asistente: antes de
 * dar de alta, ver si ya está con otro nombre. Hasta 30 filas.
 */
export async function buscarPorNombre(texto: string) {
  const palabras = normalizarNombre(texto).split(" ").filter(Boolean);
  if (palabras.length === 0) return [];
  const db = await getDb();
  return db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      codigoBarras: productos.codigoBarras,
      precioVentaCentavos: productos.precioVentaCentavos,
    })
    .from(productos)
    .where(
      and(
        isNull(productos.archivadoEn),
        ...palabras.map((p) => like(productos.nombreNormalizado, `%${p.replace(/[%_\\]/g, "")}%`)),
      ),
    )
    .orderBy(asc(productos.nombre))
    .limit(30);
}

/**
 * El catálogo como lo necesita el mostrador: nombre, código, a cuánto se vende
 * y cuánto costó.
 *
 * Va entero al navegador a propósito. Son unos pocos cientos de productos —
 * menos de lo que pesa una foto— y a cambio escanear un código resuelve en el
 * acto, sin pedirle nada al servidor. En un mostrador eso es la diferencia
 * entre cobrar y esperar, y además sigue andando cuando el wifi del kiosco se
 * cae, que pasa.
 *
 * Sale de `listarStock()` y no de una consulta propia para que el costo se
 * calcule en UN solo lugar: la cuenta de bulto a unidad con IVA es la misma, y
 * tenerla dos veces es tenerla distinta dentro de tres meses.
 */
export type ProductoVendible = {
  id: string;
  nombre: string;
  marca: string | null;
  codigoBarras: string | null;
  /** la foto del envase; es lo que se reconoce de un vistazo */
  imagenUrl: string | null;
  /** de dónde salió; respaldo si la nuestra todavía no se deployó */
  imagenOrigenUrl: string | null;
  /** la del rubro, para los que no tienen la suya */
  imagenRubroUrl: string | null;
  /** null si nadie le puso precio todavía; se pide al vender */
  precioVentaCentavos: number | null;
  /** null si el producto nunca se compró por la app */
  costoRealCentavos: number | null;
  /** el multiplicador propio; lo necesita el formulario de compra */
  multiplicadorMilesimas: number | null;
  /** cuánto más sale con tarjeta; null es sin recargo */
  recargoMilesimas: number | null;
  /** el precio fijo por transferencia/MP; le gana al recargo */
  precioOtroMedioCentavos: number | null;
  /** «2 por $1.500»: cuántas y cuánto la tanda; null = sin promo */
  promoCantidad: number | null;
  promoPrecioCentavos: number | null;
  /**
   * Si se arma partiendo otro (el cigarrillo suelto del atado): de cuál. Lo
   * usa el mostrador para que, al escanear el atado, ofrezca también el
   * suelto: el suelto no tiene código propio, y el lector lee el del atado.
   */
  fraccionDeId: string | null;
  /** un insumo (el pan del pancho) no se vende solo: el mostrador no lo muestra */
  esInsumo: boolean;
  /** unidades vendidas en los últimos 30 días: ordena el buscador */
  vendidas: number;
  /** el rubro chico («Gaseosas»), o el grande si no hay: agrupa los más vendidos */
  rubro: string | null;
};

export async function listarParaVender(): Promise<ProductoVendible[]> {
  const [filas, vendidas] = await Promise.all([listarStock(), vendidasRecientes()]);
  return filas.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    marca: f.marca,
    codigoBarras: f.codigoBarras,
    imagenUrl: f.imagenUrl,
    imagenOrigenUrl: f.imagenOrigenUrl,
    imagenRubroUrl: f.imagenRubroUrl,
    precioVentaCentavos: f.precioVentaCentavos,
    costoRealCentavos: f.costoRealCentavos,
    multiplicadorMilesimas: f.multiplicadorMilesimas,
    recargoMilesimas: f.recargoMilesimas,
    precioOtroMedioCentavos: f.precioOtroMedioCentavos,
    promoCantidad: f.promoCantidad,
    promoPrecioCentavos: f.promoPrecioCentavos,
    fraccionDeId: f.fraccion?.origenId ?? null,
    esInsumo: f.esInsumo,
    vendidas: vendidas.get(f.id) ?? 0,
    rubro: f.subcategoria ?? f.categoria,
  }));
}

/**
 * Unidades vendidas por producto en los últimos 30 días. El buscador del
 * mostrador las usa para ordenar: escribiendo «agua» tiene que salir primero
 * la que se vende todo el día, no la primera por orden alfabético.
 */
async function vendidasRecientes(): Promise<Map<string, number>> {
  const db = await getDb();
  const filas = await db
    .select({
      productoId: ventasItems.productoId,
      unidades: sql<string>`sum(${ventasItems.cantidad})`,
    })
    .from(ventasItems)
    .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
    .where(and(isNull(ventas.anuladoEn), sql`${ventas.fecha} >= current_date - 30`))
    .groupBy(ventasItems.productoId);
  const mapa = new Map<string, number>();
  for (const f of filas) if (f.productoId) mapa.set(f.productoId, Number(f.unidades));
  return mapa;
}

export type Envase = "botella" | "retornable" | "lata" | "tetra" | "otro";

export type FilaStock = {
  id: string;
  nombre: string;
  proveedor: string | null;
  marcaId: string | null;
  marca: string | null;
  categoriaId: string | null;
  /** el rubro chico: "Gaseosas" */
  subcategoria: string | null;
  /** el rubro grande, el padre del de arriba: "Bebidas" */
  categoria: string | null;
  envase: Envase | null;
  codigoBarras: string | null;
  imagenUrl: string | null;
  /** de dónde salió la foto; sirve de respaldo si la nuestra no está */
  imagenOrigenUrl: string | null;
  /**
   * La foto del RUBRO, para cuando el producto no tiene la suya.
   *
   * No es un adorno: la foto de producto sale del catálogo de un supermercado
   * y hay cosas que ahí no están nunca —los cigarrillos no se pueden exhibir
   * por ley, y lo que se vende suelto no tiene envase—. Sin esto esos quedan
   * como un cuadrado gris con una letra adentro, y media góndola gris no se
   * mira. Inventarles una foto de producto sería peor: saldría un paquete con
   * un logo que no existe.
   */
  imagenRubroUrl: string | null;
  /** cuánto trae una unidad de venta: 2250 (ml) para la Coca grande */
  contenido: number | null;
  contenidoUnidad: Unidad | null;
  falta: boolean;
  /** se usa para armar otra cosa y no se vende solo (ver `recetas_items`) */
  esInsumo: boolean;
  /** lo que decía la factura: la unidad, el kilo o el litro, sin IVA */
  costoCentavos: number | null;
  /** cómo se lee ese costo: "cada una", "el kilo", "el litro" */
  porCada: string | null;
  /** la última compra fue con factura, así que al costo le falta el IVA */
  enBlanco: boolean;
  /** lo que sale DE VERDAD: el de arriba con el IVA ya sumado si va */
  costoRealCentavos: number | null;
  /** de dónde sale el costo: la última compra, o lo que se escribió a mano */
  costoDe: "compra" | "mano" | null;
  /** el costo a mano guardado (aunque no se use porque hay compra) */
  costoManualCentavos: number | null;
  costoManualEn: string | null;
  /** a cuánto se vende hoy, si alguien lo cargó */
  precioVentaCentavos: number | null;
  /** el multiplicador propio de este producto; null = usa el general */
  multiplicadorMilesimas: number | null;
  /** cuánto más sale pagándolo con tarjeta; null = sin recargo */
  recargoMilesimas: number | null;
  /** el precio fijo por transferencia/MP (el cigarrillo); le gana al recargo */
  precioOtroMedioCentavos: number | null;
  /** «2 por $1.500»: cuántas y cuánto la tanda; null = sin promo */
  promoCantidad: number | null;
  promoPrecioCentavos: number | null;
  /** a cuánto habría que venderlo con SU multiplicador, ya redondeado */
  sugeridoCentavos: number | null;
  /** el margen que sale de verdad; sólo existe si hay precio de venta */
  margen: Margen | null;
  ultimaCompra: string | null;
  /**
   * Si es un producto propio: de qué sale y cuántos salen de uno. Su costo
   * es el del origen dividido por el rendimiento (ver `listarStock`).
   */
  fraccion: {
    origenId: string;
    origen: string;
    rinde: number;
    /** lo que sale UNA unidad del origen, con IVA; null si no se compró */
    costoOrigenCentavos: number | null;
  } | null;
  /**
   * Cuántas hay, calculado (ver `src/lib/existencias.ts`). null = no se sabe:
   * nunca se contó ni se compró. En un fraccionado es cuántos se pueden armar
   * con lo que queda del origen (`hayDeOrigen`).
   */
  hay: number | null;
  hayBase: "conteo" | "compras" | null;
  hayDeOrigen: boolean;
  contadoEn: string | null;
  stockMinimo: number | null;
  /** hay un mínimo y lo que hay está por debajo (o en cero) */
  bajoMinimo: boolean;
  /** cómo venía: 3 packs de 6 unidades, o 2 bolsas de 1000 gr */
  cantidad: number | null;
  unidadesPorBulto: number | null;
  unidad: Unidad | null;
};

/**
 * El catálogo con el último costo de cada cosa.
 *
 * El último costo NO se guarda en `productos`: se lee de la última compra. Es
 * la misma regla que el saldo del fiado — un campo copiado se desactualiza en
 * silencio y después nadie sabe cuál de los dos números es el bueno.
 */
export async function listarStock(): Promise<FilaStock[]> {
  const db = await getDb();

  const [catalogo, renglones, fraccionados, existencias, manuales] = await Promise.all([
    db
      .select({
        id: productos.id,
        nombre: productos.nombre,
        falta: productos.falta,
        esInsumo: productos.esInsumo,
        proveedor: proveedores.nombre,
        marcaId: productos.marcaId,
        marca: marcas.nombre,
        categoriaId: productos.categoriaId,
        subcategoria: categorias.nombre,
        categoria: padre.nombre,
        imagenSub: categorias.imagenUrl,
        imagenPadre: padre.imagenUrl,
        envase: productos.envase,
        codigoBarras: productos.codigoBarras,
        imagenUrl: productos.imagenUrl,
        imagenOrigenUrl: productos.imagenOrigenUrl,
        contenido: productos.contenido,
        contenidoUnidad: productos.contenidoUnidad,
        precioVentaCentavos: productos.precioVentaCentavos,
        multiplicadorMilesimas: productos.multiplicadorMilesimas,
        recargoMilesimas: productos.recargoMilesimas,
        precioOtroMedioCentavos: productos.precioOtroMedioCentavos,
        promoCantidad: productos.promoCantidad,
        promoPrecioCentavos: productos.promoPrecioCentavos,
        fraccionDeId: productos.fraccionDeId,
        rinde: productos.fraccionRinde,
        origenNombre: origen.nombre,
        stockMinimo: productos.stockMinimo,
        costoManualCentavos: productos.costoManualCentavos,
        costoManualEn: productos.costoManualEn,
      })
      .from(productos)
      .leftJoin(origen, eq(origen.id, productos.fraccionDeId))
      .leftJoin(proveedores, eq(proveedores.id, productos.proveedorId))
      .leftJoin(marcas, eq(marcas.id, productos.marcaId))
      // La categoría del producto es la subcategoría; el rubro grande es su
      // padre, y por eso la tabla se junta consigo misma.
      .leftJoin(categorias, eq(categorias.id, productos.categoriaId))
      .leftJoin(padre, eq(padre.id, categorias.padreId))
      .where(isNull(productos.archivadoEn))
      .orderBy(asc(productos.nombre)),

    // Ordenado de más viejo a más nuevo: al recorrerlo, lo último que se
    // escribe de cada producto es su compra más reciente.
    db
      .select({
        productoId: comprasItems.productoId,
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        importeCentavos: comprasItems.importeCentavos,
        descuentoCentavos: comprasItems.descuentoCentavos,
        fecha: compras.fecha,
        enBlanco: compras.enBlanco,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .where(isNull(compras.anuladoEn))
      .orderBy(asc(compras.fecha), asc(compras.creadoEn)),

    // Todos los vínculos de fraccionado, archivados incluidos: una cadena
    // puede pasar por un producto que ya no se muestra.
    db
      .select({
        id: productos.id,
        fraccionDeId: productos.fraccionDeId,
        rinde: productos.fraccionRinde,
      })
      .from(productos)
      .where(isNotNull(productos.fraccionDeId)),

    leerExistencias(),

    // Los costos a mano de todos (archivados incluidos): el origen de un
    // fraccionado puede no estar en la lista.
    db
      .select({ id: productos.id, centavos: productos.costoManualCentavos })
      .from(productos)
      .where(isNotNull(productos.costoManualCentavos)),
  ]);
  const aMano = new Map(manuales.map((m) => [m.id, m.centavos!]));

  const ultima = new Map<string, (typeof renglones)[number]>();
  for (const renglon of renglones) {
    if (renglon.productoId) ultima.set(renglon.productoId, renglon);
  }

  const vinculos = new Map(
    fraccionados.map((f) => [f.id, { origen: f.fraccionDeId!, rinde: f.rinde }]),
  );
  /**
   * De un fraccionado hasta lo que se compra de verdad, multiplicando lo que
   * rinde cada paso: la bolsita sale del bolsón (÷10), y si el bolsón a su vez
   * saliera de una caja (÷6), la bolsita es la caja ÷60.
   *
   * Se divide UNA vez al final, sobre el total, y no paso por paso: redondear
   * en cada escalón acumula centavos de error. Un ciclo —que la base no
   * debería tener, `actualizarProducto` lo frena— corta en null: un costo
   * dudoso se muestra como «—», no como un número.
   */
  function raizDe(id: string): { id: string; divisor: number } | null {
    let actual = id;
    let divisor = 1;
    const vistos = new Set<string>();
    for (let paso = 0; paso < 10; paso++) {
      const vinculo = vinculos.get(actual);
      if (!vinculo) return { id: actual, divisor };
      if (!vinculo.rinde || vinculo.rinde < 1 || vistos.has(actual)) return null;
      vistos.add(actual);
      divisor *= vinculo.rinde;
      actual = vinculo.origen;
    }
    return null;
  }

  return catalogo.map((producto) => {
    /*
     * Un producto propio no se compra: su costo es el de lo que SÍ se compra,
     * partido en lo que rinde. Se lee la última compra del ORIGEN —aunque el
     * origen esté archivado, por eso sale de `ultima` y no del catálogo— y se
     * divide al final, sobre el costo con IVA, igual que todo lo demás.
     */
    const vinculo =
      producto.fraccionDeId && producto.rinde && producto.rinde > 0
        ? {
            origenId: producto.fraccionDeId,
            origen: producto.origenNombre ?? "otro producto",
            rinde: producto.rinde,
          }
        : null;
    const raiz = vinculo ? raizDe(producto.id) : { id: producto.id, divisor: 1 };
    const compra = raiz ? ultima.get(raiz.id) : undefined;
    const costoDelBulto = compra ? costoDeReferencia(compra) : null;
    const costo =
      costoDelBulto && raiz && raiz.divisor > 1
        ? {
            centavos: Math.round(costoDelBulto.centavos / raiz.divisor),
            porCada: "cada una",
          }
        : costoDelBulto;
    // La factura no dice lo que sale: comprando en blanco hay que sumarle el
    // IVA. Sobre ESE número se calcula el precio sugerido y el margen, porque
    // sacar el margen contra el importe de la factura infla la ganancia un 21%.
    const enBlanco = compra?.enBlanco ?? false;
    // Sin compra con costo, el escrito a mano (de la raíz, partido en lo que rinde).
    // Ya viene con IVA: es lo que sale, no lo que dice un papel.
    // «Sin compra» es sin una compra CON COSTO: un renglón cargado sin importe
    // tampoco dice cuánto salió.
    const manualRaiz = costoDelBulto == null && raiz ? aMano.get(raiz.id) : undefined;
    const costoManual =
      manualRaiz != null && raiz ? Math.round(manualRaiz / raiz.divisor) : null;
    const costoReal =
      costo != null ? costoConIva(costo.centavos, enBlanco) : costoManual;
    // Lo que sale UNA unidad del origen directo, para la cuenta "por bolsón".
    // En una cadena (caja → bolsón → bolsita) el origen directo es el bolsón:
    // la raíz dividida por todo lo de arriba menos este último paso.
    const costoOrigen =
      vinculo && costoDelBulto && raiz
        ? costoConIva(
            Math.round(costoDelBulto.centavos / (raiz.divisor / vinculo.rinde)),
            enBlanco,
          )
        : vinculo && manualRaiz != null && raiz
          ? Math.round(manualRaiz / (raiz.divisor / vinculo.rinde))
          : null;

    return {
      id: producto.id,
      nombre: producto.nombre,
      proveedor: producto.proveedor,
      marcaId: producto.marcaId,
      marca: producto.marca,
      categoriaId: producto.categoriaId,
      subcategoria: producto.subcategoria,
      categoria: producto.categoria,
      envase: producto.envase,
      codigoBarras: producto.codigoBarras,
      imagenUrl: producto.imagenUrl,
      imagenOrigenUrl: producto.imagenOrigenUrl,
      // La del rubro chico gana sobre la del grande: "Gomitas" dice más que
      // "Golosinas". La del padre es la red por si la subcategoría no tiene.
      imagenRubroUrl: producto.imagenSub ?? producto.imagenPadre ?? null,
      contenido: producto.contenido,
      contenidoUnidad: producto.contenidoUnidad,
      enBlanco,
      costoRealCentavos: costoReal,
      precioVentaCentavos: producto.precioVentaCentavos,
      multiplicadorMilesimas: producto.multiplicadorMilesimas,
      recargoMilesimas: producto.recargoMilesimas,
      precioOtroMedioCentavos: producto.precioOtroMedioCentavos,
      promoCantidad: producto.promoCantidad,
      promoPrecioCentavos: producto.promoPrecioCentavos,
      sugeridoCentavos:
        costoReal != null
          ? precioSugerido(costoReal, producto.multiplicadorMilesimas)
          : null,
      margen:
        costoReal != null && producto.precioVentaCentavos != null
          ? calcularMargen(costoReal, producto.precioVentaCentavos)
          : null,
      falta: producto.falta,
      esInsumo: producto.esInsumo,
      costoCentavos: costo?.centavos ?? costoManual,
      costoDe: costo != null ? "compra" : costoManual != null ? "mano" : null,
      costoManualCentavos: producto.costoManualCentavos,
      costoManualEn: producto.costoManualEn?.toISOString() ?? null,
      porCada: costo?.porCada ?? null,
      ultimaCompra: compra?.fecha ?? null,
      fraccion: vinculo ? { ...vinculo, costoOrigenCentavos: costoOrigen } : null,
      ...(() => {
        const e = existenciaDe(producto.id, existencias.porRaiz, existencias.vinculos);
        return {
          hay: e.hay,
          hayBase: e.base,
          hayDeOrigen: e.deOrigen,
          contadoEn: e.contadoEn?.toISOString() ?? null,
          stockMinimo: producto.stockMinimo,
          bajoMinimo:
            producto.stockMinimo != null && e.hay != null && e.hay <= producto.stockMinimo,
        };
      })(),
      cantidad: compra?.cantidad ?? null,
      unidadesPorBulto: compra?.unidadesPorBulto ?? null,
      unidad: compra?.unidad ?? null,
    };
  });
}

/** Marcar que falta, o que ya se repuso. Es lo único que se carga a mano acá. */
export async function marcarFalta(id: string, falta: boolean) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(productos)
    .set({ falta })
    .where(eq(productos.id, id))
    .returning();
  return fila ?? null;
}

export async function crearProducto(nombre: string) {
  const db = await getDb();
  const producto = await buscarOCrearProductoCon(db, nombre);
  if (!producto) throw new Error("El nombre del producto no puede estar vacío");
  return producto;
}

/**
 * El alta a mano desde Stock. A diferencia de `crearProducto`, dice si el
 * nombre ya existía: ahí devolver el existente en silencio hacía que "Agregar"
 * pareciera andar y no pasara nada.
 *
 * Si existía ARCHIVADO, lo devuelve a la lista: darlo de alta otra vez es
 * decir que se vende de nuevo, y su historial de compras sigue sirviendo.
 */
export async function darDeAltaProducto(nombre: string): Promise<{
  producto: { id: string; nombre: string };
  yaEstaba: boolean;
  desarchivado: boolean;
}> {
  const limpio = nombre.trim();
  const normalizado = normalizarNombre(limpio);
  if (!normalizado) throw new Error("Poné el nombre del producto.");
  const db = await getDb();

  const [existente] = await db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      archivadoEn: productos.archivadoEn,
    })
    .from(productos)
    .where(eq(productos.nombreNormalizado, normalizado))
    .limit(1);

  if (existente) {
    if (existente.archivadoEn == null) {
      return { producto: existente, yaEstaba: true, desarchivado: false };
    }
    await db
      .update(productos)
      .set({ archivadoEn: null })
      .where(eq(productos.id, existente.id));
    return { producto: existente, yaEstaba: false, desarchivado: true };
  }

  const producto = await crearProducto(limpio);
  return { producto, yaEstaba: false, desarchivado: false };
}

/**
 * El próximo código propio libre: el más alto que haya + 1.
 *
 * Mira también los archivados: un código que estuvo pegado en una bolsita
 * puede seguir dando vueltas en la góndola, y reusarlo para otra cosa haría
 * que esa bolsita escanee como lo que no es.
 */
export async function siguienteCodigoPropio(): Promise<string> {
  const db = await getDb();
  const [fila] = await db
    .select({ mayor: sql<string | null>`max(${productos.codigoBarras})` })
    .from(productos)
    .where(
      and(
        like(productos.codigoBarras, `${PREFIJO_PROPIO}%`),
        sql`length(${productos.codigoBarras}) = 13`,
      ),
    );
  const ultimo = fila?.mayor ? Number(fila.mayor.slice(3, 12)) : 0;
  return codigoPropio(ultimo + 1);
}

/** Si el id es de un producto que existe (archivado o no). */
export async function existeProducto(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const db = await getDb();
  const [fila] = await db
    .select({ id: productos.id })
    .from(productos)
    .where(eq(productos.id, id))
    .limit(1);
  return !!fila;
}

/** Sacarlo de la lista sin borrar el historial de compras que lo menciona. */
export async function archivarProducto(id: string) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(productos)
    .set({ archivadoEn: new Date() })
    .where(and(eq(productos.id, id), isNull(productos.archivadoEn)))
    .returning();
  return fila ?? null;
}

/**
 * Archiva varios de una. Se usa desde la selección múltiple del catálogo, que
 * es la única forma de podar 500 productos importados sin morir de clicks.
 *
 * Archiva, no borra: un producto archivado sale de la lista pero sigue
 * explicando las compras viejas que lo mencionan.
 */
export async function archivarProductos(ids: string[]): Promise<number> {
  const validos = ids.filter((id) => UUID.test(id));
  if (!validos.length) return 0;

  const db = await getDb();
  const filas = await db
    .update(productos)
    .set({ archivadoEn: new Date() })
    .where(and(inArray(productos.id, validos), isNull(productos.archivadoEn)))
    .returning({ id: productos.id });
  return filas.length;
}

/**
 * Lo contrario de archivar: el producto vuelve a la lista con todo su
 * historial. Hace falta porque el alta busca por nombre normalizado y, si el
 * que encuentra estaba archivado, lo devuelve tal cual —archivado, o sea
 * invisible— en vez de crear un duplicado.
 */
export async function desarchivarProductos(ids: string[]): Promise<number> {
  const validos = ids.filter((id) => UUID.test(id));
  if (!validos.length) return 0;

  const db = await getDb();
  const filas = await db
    .update(productos)
    .set({ archivadoEn: null })
    .where(and(inArray(productos.id, validos), isNotNull(productos.archivadoEn)))
    .returning({ id: productos.id });
  return filas.length;
}

/** Cuántas cosas están marcadas como faltantes, para el resumen de inicio. */
export async function contarFaltantes(): Promise<number> {
  const db = await getDb();
  const filas = await db
    .select({ id: productos.id })
    .from(productos)
    .where(and(eq(productos.falta, true), isNull(productos.archivadoEn)));
  return filas.length;
}

/** Los faltantes, para la lista que se lleva al mayorista. */
export async function listarFaltantes() {
  const db = await getDb();
  return db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      proveedor: proveedores.nombre,
    })
    .from(productos)
    .leftJoin(proveedores, eq(proveedores.id, productos.proveedorId))
    .where(and(eq(productos.falta, true), isNull(productos.archivadoEn)))
    // Agrupados por proveedor: la lista se usa para ir a comprar, y se compra
    // por proveedor, no por orden alfabético.
    .orderBy(asc(proveedores.nombre), asc(productos.nombre));
}

/* ── Marcas ───────────────────────────────────────────────────────────────── */

/** Mismo patrón que clientes, proveedores y productos. */
async function buscarOCrearMarcaCon(db: Ejecutor, nombre: string) {
  const limpio = nombre.trim();
  if (!limpio) return null;
  const normalizado = normalizarNombre(limpio);
  if (!normalizado) return null;

  const [existente] = await db
    .select()
    .from(marcas)
    .where(eq(marcas.nombreNormalizado, normalizado))
    .limit(1);
  if (existente) return existente;

  const [creada] = await db
    .insert(marcas)
    .values({ nombre: limpio, nombreNormalizado: normalizado })
    .onConflictDoNothing({ target: marcas.nombreNormalizado })
    .returning();
  if (creada) return creada;

  const [ganadora] = await db
    .select()
    .from(marcas)
    .where(eq(marcas.nombreNormalizado, normalizado))
    .limit(1);
  return ganadora ?? null;
}

export async function listarMarcas() {
  const db = await getDb();
  return db
    .select({ id: marcas.id, nombre: marcas.nombre })
    .from(marcas)
    .where(isNull(marcas.archivadoEn))
    .orderBy(asc(marcas.nombre));
}

export type FichaProducto = {
  nombre?: string;
  /** vacío saca la marca; el pan no tiene y está bien */
  marca?: string | null;
  contenido?: number | null;
  contenidoUnidad?: Unidad | null;
  /** a cuánto se vende; `null` lo borra y vuelve a mostrarse el sugerido */
  precioVentaCentavos?: number | null;
  /** el multiplicador propio; `null` lo devuelve al general */
  multiplicadorMilesimas?: number | null;
  /** el recargo con tarjeta; `null` lo deja sin recargo */
  recargoMilesimas?: number | null;
  /** el precio fijo por transferencia/MP; null lo saca */
  precioOtroMedioCentavos?: number | null;
  /** la promo «N por $X»; las dos en null la sacan */
  promoCantidad?: number | null;
  promoPrecioCentavos?: number | null;
  /** la subcategoría; `null` lo deja sin rubro */
  categoriaId?: string | null;
  envase?: Envase | null;
  /** el EAN del envase; `null` lo borra */
  codigoBarras?: string | null;
  /** la foto; `null` la borra. Sólo http(s) */
  imagenUrl?: string | null;
  /**
   * Producto propio: de cuál sale y cuántos salen de uno. Van juntos; `null`
   * en `fraccionDeId` lo vuelve un producto común.
   */
  fraccionDeId?: string | null;
  fraccionRinde?: number | null;
  /** por debajo de cuántas hay que pedir; null lo saca */
  stockMinimo?: number | null;
  /**
   * Lo que sale una unidad, a mano (con IVA si va). Sólo se usa mientras el
   * producto no tenga una compra cargada. null lo saca.
   */
  costoManualCentavos?: number | null;
  /** un insumo no aparece en el mostrador; se arma con él lo que sí se vende */
  esInsumo?: boolean;
};

/**
 * Lo que se edita a mano de un producto. El costo y el proveedor NO están acá:
 * esos los escribe la última compra, y dejarlos editar sería tener dos
 * verdades para el mismo número.
 */
export async function actualizarProducto(id: string, ficha: FichaProducto) {
  if (!UUID.test(id)) return null;
  const db = await getDb();

  const cambios: {
    nombre?: string;
    nombreNormalizado?: string;
    marcaId?: string | null;
    contenido?: number | null;
    contenidoUnidad?: Unidad | null;
    precioVentaCentavos?: number | null;
    multiplicadorMilesimas?: number | null;
    recargoMilesimas?: number | null;
    precioOtroMedioCentavos?: number | null;
    promoCantidad?: number | null;
    promoPrecioCentavos?: number | null;
    categoriaId?: string | null;
    envase?: Envase | null;
    codigoBarras?: string | null;
    imagenUrl?: string | null;
    fraccionDeId?: string | null;
    fraccionRinde?: number | null;
    stockMinimo?: number | null;
    costoManualCentavos?: number | null;
    costoManualEn?: Date | null;
    esInsumo?: boolean;
  } = {};

  if (ficha.nombre != null) {
    const limpio = ficha.nombre.trim();
    if (!limpio) throw new Error("El nombre no puede estar vacío");
    cambios.nombre = limpio;
    cambios.nombreNormalizado = normalizarNombre(limpio);
  }

  if (ficha.marca !== undefined) {
    const marca = ficha.marca
      ? await buscarOCrearMarcaCon(db, ficha.marca)
      : null;
    cambios.marcaId = marca?.id ?? null;
  }

  if (ficha.contenido !== undefined) {
    // El contenido y su unidad viajan juntos: un 2250 sin decir de qué no se
    // puede leer, y una unidad sin número no mide nada.
    cambios.contenido =
      ficha.contenido && ficha.contenido > 0 ? ficha.contenido : null;
    cambios.contenidoUnidad = cambios.contenido
      ? (ficha.contenidoUnidad ?? null)
      : null;
    if (cambios.contenido && !cambios.contenidoUnidad) {
      throw new Error("Falta decir si el contenido va en gramos o mililitros");
    }
  }

  if (ficha.precioVentaCentavos !== undefined) {
    const precio = ficha.precioVentaCentavos;
    if (precio != null && precio <= 0) {
      throw new Error("El precio de venta tiene que ser mayor a cero");
    }
    cambios.precioVentaCentavos = precio;
  }

  if (ficha.multiplicadorMilesimas !== undefined) {
    const m = ficha.multiplicadorMilesimas;
    // Abajo de 1 estarías vendiendo a pérdida y arriba de 10 es un cero de más:
    // las dos son tipeos, no decisiones.
    if (m != null && (m < 1000 || m > 10_000)) {
      throw new Error("El multiplicador tiene que estar entre 1 y 10");
    }
    cambios.multiplicadorMilesimas = m;
  }

  if (ficha.precioOtroMedioCentavos !== undefined) {
    const p = ficha.precioOtroMedioCentavos;
    if (p != null && (!Number.isInteger(p) || p <= 0)) {
      throw new Error("El precio por transferencia/MP tiene que ser mayor a cero.");
    }
    cambios.precioOtroMedioCentavos = p;
  }

  if (ficha.promoCantidad !== undefined || ficha.promoPrecioCentavos !== undefined) {
    const n = ficha.promoCantidad ?? null;
    const x = ficha.promoPrecioCentavos ?? null;
    if ((n == null) !== (x == null)) {
      throw new Error("La promo necesita las dos cosas: cuántas y a cuánto.");
    }
    if (n != null && x != null) {
      if (!Number.isInteger(n) || n < 2 || n > 100) {
        throw new Error("La promo es de 2 unidades para arriba.");
      }
      if (!Number.isInteger(x) || x <= 0) {
        throw new Error("El precio de la promo tiene que ser mayor a cero.");
      }
    }
    cambios.promoCantidad = n;
    cambios.promoPrecioCentavos = x;
  }

  if (ficha.recargoMilesimas !== undefined) {
    const r = ficha.recargoMilesimas;
    // Abajo de 1000 sería un descuento, no un recargo, y arriba de 2000 es
    // cobrar el doble: las dos son un tipeo, no una decisión.
    if (r != null && (r < 1000 || r > 2000)) {
      throw new Error("El recargo con tarjeta tiene que estar entre 0% y 100%");
    }
    cambios.recargoMilesimas = r;
  }

  if (ficha.categoriaId !== undefined) {
    cambios.categoriaId =
      ficha.categoriaId && UUID.test(ficha.categoriaId)
        ? ficha.categoriaId
        : null;
  }

  if (ficha.envase !== undefined) cambios.envase = ficha.envase;

  if (ficha.codigoBarras !== undefined) {
    const limpio = normalizarCodigo(ficha.codigoBarras ?? "");
    if (limpio && !codigoValido(limpio)) {
      throw new Error(
        "Ese código de barras no cierra. Revisá que esté completo y volvé a escanearlo.",
      );
    }
    cambios.codigoBarras = limpio || null;
  }

  if (ficha.fraccionDeId !== undefined) {
    if (ficha.fraccionDeId === null) {
      cambios.fraccionDeId = null;
      cambios.fraccionRinde = null;
    } else {
      const rendimiento = ficha.fraccionRinde;
      if (
        rendimiento == null ||
        !Number.isInteger(rendimiento) ||
        rendimiento < 1 ||
        rendimiento > 100_000
      ) {
        throw new Error("Decí cuántos salen de uno: un número entero, 1 o más.");
      }
      if (!UUID.test(ficha.fraccionDeId) || ficha.fraccionDeId === id) {
        throw new Error("Elegí de qué producto sale.");
      }
      const [deDonde] = await db
        .select({ id: productos.id })
        .from(productos)
        .where(eq(productos.id, ficha.fraccionDeId))
        .limit(1);
      if (!deDonde) throw new Error("Ese producto de origen no existe.");
      // Fraccionado de fraccionado está bien (la caja → el bolsón → la
      // bolsita); un ciclo no: A de B y B de A no tiene costo posible. Se sube
      // por la cadena desde el origen nuevo: si se llega a este mismo
      // producto, cerraría el círculo.
      let paso: string | null = ficha.fraccionDeId;
      for (let n = 0; paso && n < 20; n++) {
        if (paso === id) {
          throw new Error(
            "Ese origen sale, a su vez, de este producto: sería un círculo.",
          );
        }
        const [arriba] = await db
          .select({ origen: productos.fraccionDeId })
          .from(productos)
          .where(eq(productos.id, paso))
          .limit(1);
        paso = arriba?.origen ?? null;
      }
      cambios.fraccionDeId = ficha.fraccionDeId;
      cambios.fraccionRinde = rendimiento;
    }
  }

  if (ficha.costoManualCentavos !== undefined) {
    const c = ficha.costoManualCentavos;
    if (c != null && (!Number.isInteger(c) || c <= 0 || c > 1_000_000_000)) {
      throw new Error("El costo tiene que ser un monto mayor a cero.");
    }
    cambios.costoManualCentavos = c;
    cambios.costoManualEn = c != null ? new Date() : null;
  }

  if (ficha.esInsumo !== undefined) {
    cambios.esInsumo = ficha.esInsumo === true;
  }

  if (ficha.stockMinimo !== undefined) {
    const m = ficha.stockMinimo;
    if (m != null && (!Number.isInteger(m) || m < 0 || m > 100_000)) {
      throw new Error("El mínimo tiene que ser un número entero, 0 o más.");
    }
    cambios.stockMinimo = m;
  }

  if (ficha.imagenUrl !== undefined) {
    const limpio = ficha.imagenUrl?.trim() ?? "";
    /*
     * http(s), o una de las nuestras.
     *
     * El filtro no es prolijidad: este valor termina en el `src` de un <img>
     * de la tienda PÚBLICA, así que un `javascript:` o un `data:` acá es un
     * agujero. `/productos/…` es seguro porque es una ruta relativa a nuestro
     * propio dominio —no puede apuntar a otro lado— y es donde deja las fotos
     * `npm run db:fotos`. El `//` del principio queda prohibido a propósito:
     * `//otro.com/x.jpg` es un link a otro dominio disfrazado de ruta.
     */
    const esNuestra = /^\/[^/]/.test(limpio);
    if (limpio && !esNuestra && !/^https?:\/\//i.test(limpio)) {
      throw new Error(
        "La imagen tiene que ser un link http/https o una foto nuestra (/productos/…)",
      );
    }
    cambios.imagenUrl = limpio || null;
  }

  if (!Object.keys(cambios).length) return null;

  const [fila] = await db
    .update(productos)
    .set(cambios)
    .where(eq(productos.id, id))
    .returning();
  return fila ?? null;
}

export type OpcionCategoria = { id: string; nombre: string; padre: string };

/**
 * Las subcategorías con el nombre de su padre. Es lo que se elige en la ficha
 * de un producto: nadie clasifica algo como "Bebidas" a secas, lo clasifica
 * como "Bebidas › Gaseosas".
 */
export async function listarSubcategorias(): Promise<OpcionCategoria[]> {
  const db = await getDb();
  const filas = await db
    .select({
      id: categorias.id,
      nombre: categorias.nombre,
      padre: padre.nombre,
    })
    .from(categorias)
    .innerJoin(padre, eq(padre.id, categorias.padreId))
    .orderBy(asc(padre.nombre), asc(categorias.nombre));
  return filas.map((f) => ({ ...f, padre: f.padre ?? "" }));
}

/* ── Existencias: cuánto hay ─────────────────────────────────────────────── */

/**
 * Lee los hechos y hace la cuenta (la cuenta en sí vive en
 * `src/lib/existencias.ts`, que es pura). Cuatro consultas planas y la suma en
 * memoria: un kiosco tiene cientos de productos y miles de renglones, no
 * millones, y así la regla está escrita una sola vez y se puede probar.
 */
export async function leerExistencias(): Promise<{
  porRaiz: Map<string, Existencia>;
  vinculos: Map<string, Vinculo>;
}> {
  const db = await getDb();
  const [conteos, entradas, salidas, ajustes, fraccionados, consignadas, filasRecetas] = await Promise.all([
    db
      .select({ productoId: stockAjustes.productoId, cantidad: stockAjustes.cantidad, en: stockAjustes.en })
      .from(stockAjustes)
      .where(and(eq(stockAjustes.tipo, "conteo"), isNull(stockAjustes.anuladoEn))),
    db
      .select({
        productoId: comprasItems.productoId,
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        fecha: compras.fecha,
        creadoEn: compras.creadoEn,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .where(and(isNull(compras.anuladoEn), isNotNull(comprasItems.productoId))),
    // Las ventas pendientes (esperando el QR o la transferencia) también
    // cuentan: la mercadería ya se fue del mostrador. Si no se cobra, se anula
    // y vuelve sola.
    db
      .select({ productoId: ventasItems.productoId, cantidad: ventasItems.cantidad, en: ventas.creadoEn })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(and(isNull(ventas.anuladoEn), isNotNull(ventasItems.productoId))),
    db
      .select({ productoId: stockAjustes.productoId, cantidad: stockAjustes.cantidad, en: stockAjustes.en })
      .from(stockAjustes)
      .where(and(sql`${stockAjustes.tipo} <> 'conteo'`, isNull(stockAjustes.anuladoEn))),
    db
      .select({ id: productos.id, origen: productos.fraccionDeId, rinde: productos.fraccionRinde })
      .from(productos)
      .where(isNotNull(productos.fraccionDeId)),
    // Consignación: lo que dejaron suma como una compra y lo que se devolvió
    // resta como un ajuste. Los pagos no mueven mercadería.
    db
      .select({
        tipo: consignacionMovimientos.tipo,
        productoId: consignacionMovimientos.productoId,
        cantidad: consignacionMovimientos.cantidad,
        fecha: consignacionMovimientos.fecha,
        creadoEn: consignacionMovimientos.creadoEn,
      })
      .from(consignacionMovimientos)
      .where(and(isNull(consignacionMovimientos.anuladoEn), isNotNull(consignacionMovimientos.productoId))),
    db
      .select({
        productoId: recetasItems.productoId,
        insumoId: recetasItems.insumoId,
        cantidad: recetasItems.cantidad,
      })
      .from(recetasItems),
  ]);

  const vinculos = new Map<string, Vinculo>(
    fraccionados.map((f) => [f.id, { origen: f.origen!, rinde: f.rinde }]),
  );
  const recetas = recetasPorProducto(filasRecetas);

  return {
    vinculos,
    porRaiz: calcularExistencias({
      conteos,
      entradas: entradas.map((e) => ({
        productoId: e.productoId!,
        unidades: unidadesDelRenglon(e),
        fecha: e.fecha,
        creadoEn: e.creadoEn,
      })).concat(
        consignadas
          .filter((c) => c.tipo === "entrega")
          .map((c) => ({
            productoId: c.productoId!,
            unidades: c.cantidad ?? 0,
            fecha: c.fecha,
            creadoEn: c.creadoEn,
          })),
      ),
      salidas: salidas.map((s) => ({ productoId: s.productoId!, cantidad: s.cantidad, en: s.en })),
      ajustes: [
        ...ajustes,
        ...consignadas
          .filter((c) => c.tipo === "devolucion")
          .map((c) => ({ productoId: c.productoId!, cantidad: -(c.cantidad ?? 0), en: c.creadoEn })),
      ],
      vinculos,
      recetas,
    }),
  };
}

/**
 * El costo por TANDA de lo que se está por vender (`src/lib/tandas.ts`): las
 * unidades que salen son las más viejas que quedan, a lo que costaron ESAS.
 *
 * Recibe los renglones del carrito en orden y devuelve un costo por renglón
 * (o null: «no se sabe», y la venta se queda con el costo que mandó el
 * mostrador). Dos renglones del mismo producto —la promo partida— se cuentan
 * en fila: el segundo sale después del primero.
 *
 * Se lee ANTES de guardar la venta: `hay` todavía no la descuenta.
 */
export async function costosPorTanda(
  renglones: { productoId: string | null; cantidad: number }[],
): Promise<(number | null)[]> {
  const conProducto = renglones.filter(
    (r): r is { productoId: string; cantidad: number } =>
      !!r.productoId && UUID.test(r.productoId) && r.cantidad > 0,
  );
  if (!conProducto.length) return renglones.map(() => null);

  const { porRaiz, vinculos } = await leerExistencias();
  const raices = new Map<string, { id: string; divisor: number } | null>();
  for (const r of conProducto) raices.set(r.productoId, raizDeExistencias(r.productoId, vinculos));
  const ids = [...new Set([...raices.values()].filter((x) => x != null).map((x) => x!.id))];
  if (!ids.length) return renglones.map(() => null);

  const db = await getDb();
  const [filasCompras, conteos, manuales, entregasConsignadas] = await Promise.all([
    db
      .select({
        productoId: comprasItems.productoId,
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        importeCentavos: comprasItems.importeCentavos,
        descuentoCentavos: comprasItems.descuentoCentavos,
        fecha: compras.fecha,
        creadoEn: compras.creadoEn,
        enBlanco: compras.enBlanco,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .where(and(isNull(compras.anuladoEn), inArray(comprasItems.productoId, ids)))
      .orderBy(asc(compras.fecha), asc(compras.creadoEn)),
    db
      .select({ productoId: stockAjustes.productoId, cantidad: stockAjustes.cantidad, en: stockAjustes.en })
      .from(stockAjustes)
      .where(
        and(
          eq(stockAjustes.tipo, "conteo"),
          isNull(stockAjustes.anuladoEn),
          inArray(stockAjustes.productoId, ids),
        ),
      ),
    db
      .select({ id: productos.id, centavos: productos.costoManualCentavos })
      .from(productos)
      .where(inArray(productos.id, ids)),
    // Una entrega en consignación es una tanda más, a lo que se le paga a quien la dejó.
    db
      .select({
        productoId: consignacionMovimientos.productoId,
        cantidad: consignacionMovimientos.cantidad,
        costo: consignacionMovimientos.costoUnitarioCentavos,
        fecha: consignacionMovimientos.fecha,
        creadoEn: consignacionMovimientos.creadoEn,
      })
      .from(consignacionMovimientos)
      .where(
        and(
          eq(consignacionMovimientos.tipo, "entrega"),
          isNull(consignacionMovimientos.anuladoEn),
          inArray(consignacionMovimientos.productoId, ids),
        ),
      ),
  ]);

  const tandas = new Map<string, Tanda[]>();
  const hay = new Map<string, number>();
  for (const id of ids) {
    const existencia = porRaiz.get(id);
    if (existencia?.hay == null) continue;
    let conteo: { cantidad: number; en: Date } | null = null;
    for (const c of conteos) {
      if (c.productoId === id && (!conteo || c.en.getTime() > conteo.en.getTime())) conteo = c;
    }
    const lista = armarTandas({
      conteo,
      compras: [
        ...filasCompras
          .filter((f) => f.productoId === id)
          .map((f) => {
            const referencia = f.unidad === "un" ? costoDeReferencia(f) : null;
            return {
              unidades: unidadesDelRenglon(f),
              costo: referencia ? costoConIva(referencia.centavos, f.enBlanco) : null,
              fecha: f.fecha,
              creadoEn: f.creadoEn,
            };
          }),
        ...entregasConsignadas
          .filter((c) => c.productoId === id)
          .map((c) => ({ unidades: c.cantidad ?? 0, costo: c.costo, fecha: c.fecha, creadoEn: c.creadoEn })),
      ].sort((a, b) => (a.fecha === b.fecha ? a.creadoEn.getTime() - b.creadoEn.getTime() : a.fecha < b.fecha ? -1 : 1)),
      costoManual: manuales.find((m) => m.id === id)?.centavos ?? null,
    });
    if (!lista.length) continue;
    tandas.set(id, lista);
    hay.set(id, existencia.hay);
  }

  return renglones.map((r) => {
    if (!r.productoId || !(r.cantidad > 0)) return null;
    const raiz = raices.get(r.productoId);
    if (!raiz) return null;
    const lista = tandas.get(raiz.id);
    const quedan = hay.get(raiz.id);
    if (!lista || quedan == null) return null;
    const enRaiz = r.cantidad / raiz.divisor;
    const costoRaiz = costoDeLaSalida(lista, quedan, enRaiz);
    hay.set(raiz.id, quedan - enRaiz);
    return costoRaiz == null ? null : Math.round(costoRaiz / raiz.divisor);
  });
}

export type { TipoAjuste } from "@/lib/existencias";

/**
 * Cuántas unidades para vender trajo un renglón de compra. Hoy el renglón va
 * siempre en unidades (3 packs × 6). Las compras viejas llegaron a anotar
 * gramos o mililitros por bulto («2 bolsas de 1000 gr»): ahí lo que se vende
 * es la bolsa, así que cuentan los bultos. Sumar los 1000 gr como unidades
 * daría «hay 2.000 yerbas».
 */
function unidadesDelRenglon(r: { cantidad: number; unidadesPorBulto: number | null; unidad: string | null }) {
  return r.unidad && r.unidad !== "un" ? r.cantidad : r.cantidad * (r.unidadesPorBulto ?? 1);
}

/**
 * A qué producto se le anota un conteo o un ajuste. Un fraccionado no tiene
 * stock propio: se cuenta la bolsa, no las bolsitas. Pedirlo sobre el
 * fraccionado es un error que conviene decir y no corregir en silencio.
 */
async function productoQueSeCuenta(id: string) {
  if (!UUID.test(id)) throw new Error("Ese producto no existe.");
  const db = await getDb();
  const [p] = await db
    .select({ id: productos.id, nombre: productos.nombre, origen: productos.fraccionDeId })
    .from(productos)
    .where(eq(productos.id, id))
    .limit(1);
  if (!p) throw new Error("Ese producto no existe.");
  if (p.origen) {
    const [o] = await db
      .select({ nombre: productos.nombre })
      .from(productos)
      .where(eq(productos.id, p.origen))
      .limit(1);
    throw new Error(
      `«${p.nombre}» se arma de «${o?.nombre ?? "otro producto"}»: contá ese, no éste.`,
    );
  }
  return p;
}

export type ConteoACargar = { productoId: string; cantidad: number; nota?: string | null };

/**
 * Anota lo que se contó. Varios de una (el recuento de toda la góndola), todos
 * con el mismo momento: es UNA foto del local, no cuarenta.
 */
export async function registrarConteos(lista: ConteoACargar[], en?: Date) {
  if (!lista.length) return [];
  for (const c of lista) {
    if (!Number.isInteger(c.cantidad) || c.cantidad < 0 || c.cantidad > 1_000_000) {
      throw new Error("Lo contado tiene que ser un número entero, 0 o más.");
    }
    await productoQueSeCuenta(c.productoId);
  }
  const momento = en ?? new Date();
  const db = await getDb();
  return db
    .insert(stockAjustes)
    .values(
      lista.map((c) => ({
        productoId: c.productoId,
        tipo: "conteo" as const,
        cantidad: c.cantidad,
        nota: c.nota?.trim() || null,
        en: momento,
      })),
    )
    .returning({ id: stockAjustes.id });
}

/**
 * Lo que se fue sin pasar por la caja. `cantidad` es lo que se fue (positivo):
 * el signo lo pone el motivo, salvo «otro», que puede sumar o restar.
 */
export async function registrarAjuste(entrada: {
  productoId: string;
  tipo: TipoAjuste;
  cantidad: number;
  nota?: string | null;
}) {
  if (!(entrada.tipo in MOTIVOS_AJUSTE)) throw new Error("Ese motivo no existe.");
  if (!Number.isInteger(entrada.cantidad) || entrada.cantidad === 0 || Math.abs(entrada.cantidad) > 100_000) {
    throw new Error("Decí cuántas: un número entero distinto de cero.");
  }
  if (entrada.tipo === "otro" && !entrada.nota?.trim()) {
    throw new Error("Con «otro», escribí qué pasó: es lo único que lo explica después.");
  }
  await productoQueSeCuenta(entrada.productoId);
  const cantidad = entrada.tipo === "otro" ? entrada.cantidad : -Math.abs(entrada.cantidad);
  const db = await getDb();
  const [fila] = await db
    .insert(stockAjustes)
    .values({
      productoId: entrada.productoId,
      tipo: entrada.tipo,
      cantidad,
      nota: entrada.nota?.trim() || null,
    })
    .returning();
  return fila;
}

/** Un conteo o ajuste mal cargado se anula; la fila queda. */
export async function anularAjuste(id: string) {
  if (!UUID.test(id)) return null;
  const db = await getDb();
  const [fila] = await db
    .update(stockAjustes)
    .set({ anuladoEn: new Date() })
    .where(and(eq(stockAjustes.id, id), isNull(stockAjustes.anuladoEn)))
    .returning();
  return fila ?? null;
}

export type MovimientoDeStock = {
  /** el id del ajuste, para poder anularlo; null en compras y ventas */
  id: string | null;
  tipo: "conteo" | TipoAjuste | "compra" | "venta";
  /** conteo: lo que había. El resto: lo que cambió, con signo */
  cantidad: number;
  en: string;
  detalle: string | null;
  anulado: boolean;
};

/**
 * De dónde sale el número: los movimientos de un producto, del más nuevo al
 * más viejo. Sin esto «hay 7» es un número que hay que creer.
 */
export async function historialDeStock(productoId: string, limite = 40): Promise<MovimientoDeStock[]> {
  if (!UUID.test(productoId)) return [];
  const db = await getDb();
  // Las ventas de los fraccionados descuentan de éste: se traen también.
  const hijos = await db
    .select({ id: productos.id, nombre: productos.nombre, origen: productos.fraccionDeId, rinde: productos.fraccionRinde })
    .from(productos)
    .where(isNotNull(productos.fraccionDeId));
  const vinculos = new Map<string, Vinculo>(hijos.map((h) => [h.id, { origen: h.origen!, rinde: h.rinde }]));
  const divisorDe = new Map<string, number>([[productoId, 1]]);
  for (const h of hijos) {
    const r = raizDeExistencias(h.id, vinculos);
    if (r && r.id === productoId) divisorDe.set(h.id, r.divisor);
  }
  const nombreDe = new Map(hijos.map((h) => [h.id, h.nombre]));
  const ids = [...divisorDe.keys()];

  const [ajustes, entradas, salidas] = await Promise.all([
    db
      .select()
      .from(stockAjustes)
      .where(eq(stockAjustes.productoId, productoId))
      .orderBy(sql`${stockAjustes.en} desc`)
      .limit(limite),
    db
      .select({
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        fecha: compras.fecha,
        creadoEn: compras.creadoEn,
        proveedor: proveedores.nombre,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .leftJoin(proveedores, eq(proveedores.id, compras.proveedorId))
      .where(and(eq(comprasItems.productoId, productoId), isNull(compras.anuladoEn)))
      .orderBy(sql`${compras.fecha} desc`)
      .limit(limite),
    db
      .select({ productoId: ventasItems.productoId, cantidad: ventasItems.cantidad, en: ventas.creadoEn })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(and(inArray(ventasItems.productoId, ids), isNull(ventas.anuladoEn)))
      .orderBy(sql`${ventas.creadoEn} desc`)
      .limit(limite),
  ]);

  const todos: MovimientoDeStock[] = [
    ...ajustes.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      cantidad: a.cantidad,
      en: a.en.toISOString(),
      detalle: a.nota,
      anulado: a.anuladoEn != null,
    })),
    ...entradas.map((e) => ({
      id: null,
      tipo: "compra" as const,
      cantidad: unidadesDelRenglon(e),
      // La compra tiene fecha y no hora: si se cargó ese mismo día vale la
      // hora de carga; si se cargó después, el mediodía de la factura.
      en:
        fechaArgentina(e.creadoEn) === e.fecha
          ? e.creadoEn.toISOString()
          : new Date(`${e.fecha}T12:00:00-03:00`).toISOString(),
      detalle: e.proveedor,
      anulado: false,
    })),
    ...salidas.map((v) => {
      const divisor = divisorDe.get(v.productoId!) ?? 1;
      return {
        id: null,
        tipo: "venta" as const,
        cantidad: -Math.round((v.cantidad / divisor) * 1000) / 1000,
        en: v.en.toISOString(),
        detalle: divisor > 1 ? `${v.cantidad} × ${nombreDe.get(v.productoId!) ?? "fraccionado"}` : null,
        anulado: false,
      };
    }),
  ];
  return todos.sort((a, b) => b.en.localeCompare(a.en)).slice(0, limite);
}

/**
 * Lo que entró al kiosco SIN pasar por una compra: tiene un conteo (stock que
 * se trajo) y ninguna compra que lo respalde. Es lo que puso un socio de su
 * bolsillo, y sirve para controlar que esté anotado como inversión. Por cada
 * producto: el PRIMER conteo (lo que entró) y su valor al costo a mano.
 * Los fraccionados no van: su stock sale del origen.
 */
export async function entradoSinCompra() {
  const db = await getDb();
  const filas = await db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      costo: productos.costoManualCentavos,
      archivado: productos.archivadoEn,
      cantidad: stockAjustes.cantidad,
      en: stockAjustes.en,
    })
    .from(stockAjustes)
    .innerJoin(productos, eq(productos.id, stockAjustes.productoId))
    .where(
      and(
        eq(stockAjustes.tipo, "conteo"),
        isNull(stockAjustes.anuladoEn),
        isNull(productos.fraccionDeId),
        sql`not exists (select 1 from ${comprasItems} ci join ${compras} c on c.id = ci.compra_id
             where ci.producto_id = ${productos.id} and c.anulado_en is null)`,
      ),
    )
    .orderBy(asc(stockAjustes.en));

  const primero = new Map<string, (typeof filas)[number]>();
  for (const f of filas) if (!primero.has(f.id)) primero.set(f.id, f);
  return [...primero.values()].map((f) => ({
    nombre: f.nombre,
    contado: f.cantidad,
    dia: f.en.toISOString().slice(0, 10),
    costo: f.costo,
    valor: f.costo == null ? null : f.costo * f.cantidad,
    archivado: f.archivado != null,
  }));
}

/**
 * Lo que había al arrancar: el PRIMER conteo de cada producto hecho hasta
 * `hasta` (inclusive, día argentino), con su costo a mano. A diferencia de
 * `entradoSinCompra`, incluye los productos que después se compraron: es la
 * mercadería que se recibió sin factura (la de Karina, 08/12), para rendirle
 * cuentas a quien la dio. Archivados incluidos: un duplicado archivado también
 * fue mercadería que entró.
 */
export async function stockInicial(hasta: string, compacto = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new Error("Fecha inválida");
  const db = await getDb();
  const filas = await db
    .select({
      id: productos.id,
      nombre: productos.nombre,
      costo: productos.costoManualCentavos,
      archivado: productos.archivadoEn,
      cantidad: stockAjustes.cantidad,
      en: stockAjustes.en,
    })
    .from(stockAjustes)
    .innerJoin(productos, eq(productos.id, stockAjustes.productoId))
    .where(
      and(
        eq(stockAjustes.tipo, "conteo"),
        isNull(stockAjustes.anuladoEn),
        isNull(productos.fraccionDeId),
        sql`${stockAjustes.en} < (${hasta}::date + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'`,
      ),
    )
    .orderBy(asc(stockAjustes.en));

  const primero = new Map<string, (typeof filas)[number]>();
  for (const f of filas) if (!primero.has(f.id)) primero.set(f.id, f);
  const lista = [...primero.values()].map((f) => ({
    nombre: f.nombre,
    contado: f.cantidad,
    dia: f.en.toISOString().slice(0, 10),
    costo: f.costo,
    valor: f.costo == null ? null : f.costo * f.cantidad,
    archivado: f.archivado != null,
  }));
  // Una línea por producto («nombre|contado|día|costo|archivado»): la lista
  // entera no entra en una respuesta del asistente.
  if (compacto) {
    return lista.map(
      (f) => `${f.nombre}|${f.contado}|${f.dia}|${f.costo ?? ""}|${f.archivado ? "a" : ""}`,
    );
  }
  return lista;
}

/**
 * El catálogo activo en una línea por producto: «nombre | marca | vendidas en
 * 30 días». Para el asistente: el listado completo no entra en una respuesta.
 */
export async function catalogoCompacto(): Promise<string[]> {
  const productos = await listarParaVender();
  return productos.map((p) => `${p.nombre} | ${p.marca ?? "-"} | ${p.vendidas}`);
}

/**
 * Los códigos de barras del catálogo activo, una línea por producto:
 * «código | nombre» (o «— | nombre» si no tiene). Los fraccionados no van: se
 * escanea el origen. Para el asistente, que revisa qué falta escanear y
 * coteja los códigos cargados contra los catálogos de los súper.
 */
/**
 * «id | nombre | código | foto» de todo el catálogo activo, una línea por
 * producto. Es para que el asistente sepa a quién le falta foto sin que la
 * respuesta se recorte: la lista completa con todos los campos no entra.
 */
export async function fotosCompacto(): Promise<string[]> {
  const productos = await listarParaVender();
  return productos.map(
    (p) =>
      `${p.id} | ${p.nombre} | ${p.codigoBarras ?? "—"} | ${p.imagenUrl ? "foto" : "—"}`,
  );
}

export async function codigosCompacto(): Promise<string[]> {
  const productos = await listarParaVender();
  return productos
    .filter((p) => !p.fraccionDeId)
    .map((p) => `${p.codigoBarras ?? "—"} | ${p.nombre}`);
}


/* ── Insumos y recetas ───────────────────────────────────────────────────── */

function recetasPorProducto(
  filas: { productoId: string; insumoId: string; cantidad: number | null }[],
): Map<string, RecetaItem[]> {
  const mapa = new Map<string, RecetaItem[]>();
  for (const f of filas) {
    const lista = mapa.get(f.productoId) ?? [];
    lista.push({ insumoId: f.insumoId, cantidad: f.cantidad });
    mapa.set(f.productoId, lista);
  }
  return mapa;
}

/**
 * Reemplaza la receta de un producto: lo que gasta cada unidad vendida. Lista
 * vacía = sin receta. Las recetas son configuración (no historia), así que se
 * borran las filas viejas y se insertan las nuevas, en una transacción.
 */
export async function guardarReceta(
  productoId: string,
  items: { insumoId: string; cantidad: number | null }[],
) {
  if (!UUID.test(productoId)) throw new Error("Ese producto no existe.");
  const vistos = new Set<string>();
  for (const item of items) {
    if (!UUID.test(item.insumoId)) throw new Error("Hay un insumo que no existe.");
    if (item.insumoId === productoId) {
      throw new Error("Un producto no puede ser insumo de sí mismo.");
    }
    if (vistos.has(item.insumoId)) throw new Error("Hay un insumo repetido en la receta.");
    vistos.add(item.insumoId);
    if (item.cantidad != null && (!Number.isInteger(item.cantidad) || item.cantidad < 1)) {
      throw new Error("La cantidad de cada insumo es un entero de 1 o más (o vacía, si no se mide).");
    }
  }

  const db = await getDb();
  const ids = [productoId, ...vistos];
  const existentes = await db
    .select({ id: productos.id, archivadoEn: productos.archivadoEn })
    .from(productos)
    .where(inArray(productos.id, ids));
  if (existentes.length !== ids.length) throw new Error("Algún producto de la receta no existe.");
  if (existentes.some((p) => p.archivadoEn)) {
    throw new Error("Hay un producto archivado en la receta.");
  }

  await db.transaction(async (tx) => {
    await tx.delete(recetasItems).where(eq(recetasItems.productoId, productoId));
    if (items.length) {
      await tx.insert(recetasItems).values(
        items.map((i) => ({ productoId, insumoId: i.insumoId, cantidad: i.cantidad })),
      );
    }
  });
}

export type RecetaDeProducto = {
  productoId: string;
  producto: string;
  items: { insumoId: string; insumo: string; cantidad: number | null }[];
};

/** Todas las recetas cargadas: qué gasta cada producto al venderse. */
export async function listarRecetas(): Promise<RecetaDeProducto[]> {
  const db = await getDb();
  const insumo = alias(productos, "insumo");
  const filas = await db
    .select({
      productoId: recetasItems.productoId,
      producto: productos.nombre,
      insumoId: recetasItems.insumoId,
      insumo: insumo.nombre,
      cantidad: recetasItems.cantidad,
    })
    .from(recetasItems)
    .innerJoin(productos, eq(productos.id, recetasItems.productoId))
    .innerJoin(insumo, eq(insumo.id, recetasItems.insumoId))
    .orderBy(asc(productos.nombre), asc(insumo.nombre));
  const porProducto = new Map<string, RecetaDeProducto>();
  for (const f of filas) {
    const r = porProducto.get(f.productoId) ?? { productoId: f.productoId, producto: f.producto, items: [] };
    r.items.push({ insumoId: f.insumoId, insumo: f.insumo, cantidad: f.cantidad });
    porProducto.set(f.productoId, r);
  }
  return [...porProducto.values()];
}

export type RindeDeInsumo = {
  insumoId: string;
  insumo: string;
  /** qué productos lo gastan y cuánto cada uno (null = no se mide) */
  usadoPor: { productoId: string; producto: string; cantidad: number | null }[];
  /** existencia actual; null si no se mide por unidad o no se sabe */
  hay: number | null;
  /** lo descontado por ventas en el período (sólo si se mide por unidad) */
  descontadasEnElPeriodo: number | null;
  /** unidades vendidas de los productos que lo usan, en el período */
  vendidosEnElPeriodo: number;
  /** una fila por compra, en orden; la última está en curso */
  compras: TramoDeRinde[];
};

/**
 * Cuánto rindió cada compra de cada insumo que esté en alguna receta: de una
 * compra a la siguiente, cuántos productos se vendieron. Con eso, el costo por
 * pancho de un aderezo (que no se descuenta por unidad) sale de dividir. La
 * cuenta pura vive en `src/lib/rinde.ts`.
 *
 * `desde` (AAAA-MM-DD) recorta: sólo compras con esa fecha de factura o
 * posterior, y ventas posteriores a la primera de ellas.
 */
export async function rindeDeInsumos(desde?: string): Promise<RindeDeInsumo[]> {
  if (desde != null && !/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
    throw new Error("`desde` va como AAAA-MM-DD.");
  }
  const recetas = await listarRecetas();
  if (!recetas.length) return [];

  const insumos = new Map<
    string,
    { nombre: string; usadoPor: RindeDeInsumo["usadoPor"] }
  >();
  for (const r of recetas) {
    for (const i of r.items) {
      const actual = insumos.get(i.insumoId) ?? { nombre: i.insumo, usadoPor: [] };
      actual.usadoPor.push({ productoId: r.productoId, producto: r.producto, cantidad: i.cantidad });
      insumos.set(i.insumoId, actual);
    }
  }
  const idsInsumos = [...insumos.keys()];
  const idsVendidos = [...new Set(recetas.map((r) => r.productoId))];

  const db = await getDb();
  const [renglones, ventasDeUsuarios, { porRaiz }] = await Promise.all([
    db
      .select({
        compraId: compras.id,
        productoId: comprasItems.productoId,
        cantidad: comprasItems.cantidad,
        unidadesPorBulto: comprasItems.unidadesPorBulto,
        unidad: comprasItems.unidad,
        importeCentavos: comprasItems.importeCentavos,
        descuentoCentavos: comprasItems.descuentoCentavos,
        enBlanco: compras.enBlanco,
        fecha: compras.fecha,
        creadoEn: compras.creadoEn,
      })
      .from(comprasItems)
      .innerJoin(compras, eq(compras.id, comprasItems.compraId))
      .where(and(isNull(compras.anuladoEn), inArray(comprasItems.productoId, idsInsumos))),
    db
      .select({ productoId: ventasItems.productoId, cantidad: ventasItems.cantidad, en: ventas.creadoEn })
      .from(ventasItems)
      .innerJoin(ventas, eq(ventas.id, ventasItems.ventaId))
      .where(and(isNull(ventas.anuladoEn), inArray(ventasItems.productoId, idsVendidos))),
    leerExistencias(),
  ]);

  const salida: RindeDeInsumo[] = [];
  for (const [insumoId, info] of insumos) {
    // Un renglón por compra y por insumo: si el mismo insumo está dos veces en
    // la factura, se suman unidades y costo (null si a alguno le falta importe).
    const porCompra = new Map<string, CompraDeInsumo>();
    for (const r of renglones.filter((x) => x.productoId === insumoId)) {
      if (desde && r.fecha < desde) continue;
      const neto = netoDelRenglon(r);
      const costo = neto != null ? costoConIva(neto, r.enBlanco) : null;
      const previo = porCompra.get(r.compraId);
      if (!previo) {
        porCompra.set(r.compraId, {
          compraId: r.compraId,
          fecha: r.fecha,
          creadoEn: r.creadoEn,
          unidades: unidadesDelRenglon(r),
          costoCentavos: costo,
        });
      } else {
        previo.unidades += unidadesDelRenglon(r);
        previo.costoCentavos =
          previo.costoCentavos != null && costo != null ? previo.costoCentavos + costo : null;
      }
    }

    const usuarios = new Map(info.usadoPor.map((u) => [u.productoId, u.cantidad]));
    const tramos = calcularRinde([...porCompra.values()], ventasDeUsuarios.map((v) => ({
      productoId: v.productoId!,
      cantidad: v.cantidad,
      en: v.en,
    })), usuarios);

    const medido = info.usadoPor.some((u) => u.cantidad != null);
    const vendidosEnElPeriodo = tramos.reduce((t, x) => t + x.vendidos, 0);
    salida.push({
      insumoId,
      insumo: info.nombre,
      usadoPor: info.usadoPor,
      hay: medido ? (porRaiz.get(insumoId)?.hay ?? null) : null,
      descontadasEnElPeriodo: medido
        ? tramos.reduce((t, x) => t + (x.descontadas ?? 0), 0)
        : null,
      vendidosEnElPeriodo,
      compras: tramos,
    });
  }
  return salida.sort((a, b) => a.insumo.localeCompare(b.insumo, "es"));
}
