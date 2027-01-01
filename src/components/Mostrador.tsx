"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  altaPorCodigo,
  cobrarConQr,
  cobrarPorTransferencia,
  darPorCobrada,
  revisarTransferencia,
  editarProducto,
  guardarVenta,
  identificarCodigo,
  soltarCobroQr,
} from "@/app/acciones";
import type { CandidatoEan, Parecido } from "@/lib/buscar-ean";
import EsperaDeCobro, {
  IconoTransferencia,
  type Espera,
} from "@/components/EsperaDeCobro";
import SelectorNombre from "@/components/SelectorNombre";
import { useFlechas } from "@/components/useFlechas";
import Boton from "@/components/ui/Boton";
import RepartoDePago, {
  mediosUsados,
  montoDe,
  montosVacios,
  sumarMontos,
  type MontosPorMedio,
} from "@/components/RepartoDePago";
import {
  agregar,
  aItemsDeVenta,
  cambiarCantidad,
  conRecargo,
  gananciaDelCarrito,
  grupoDePromo,
  agruparCarrito,
  cambiarCombo,
  sumarUnidad,
  conRecargoPosnet,
  descontar,
  recargoPosnet,
  type Combo,
  totalDelCarrito,
  unidadesDelCarrito,
  type RenglonCarrito,
} from "@/lib/carrito";
import { AVISO_TARDANZA, conLimiteDeTiempo } from "@/lib/espera";
import { normalizarNombre } from "@/lib/nombres";
import { repartirPago, type MedioPago } from "@/lib/negocio";
import { centavosAPesos, formatearCentavos, parsearMonto } from "@/lib/plata";
import { normalizarCodigo, pareceCodigoDeBarras } from "@/lib/codigos";
import type { ProductoVendible } from "@/lib/stock";
import NombreProducto from "@/components/NombreProducto";
import { TIPOS_DE_COMBO, ahorroDelCombo, tipoDeCombo, tonoDelNombre } from "@/lib/ahorro-combo";
import { partirNombre } from "@/lib/nombre-visible";
import { agruparPorMarca, columnasPorFormato } from "@/lib/orden-productos";
import { buscarProductos, indexar } from "@/lib/buscar-productos";

/**
 * En el mostrador se cobra en efectivo o por Mercado Pago. Banco se sacó
 * (Agus, 11/12): las transferencias entran al alias de MP. Sigue existiendo
 * como medio en las compras y los gastos.
 */
const MEDIOS_DEL_MOSTRADOR = ["efectivo", "mercadopago"] as const;

/** Cuántas sugerencias se dibujan mientras se escribe. */
const MAXIMO = 16;

/**
 * Lo máximo que puede valer UN renglón cobrado como monto suelto: $1.000.000.
 *
 * No es el tope de la venta ni del carrito, es el de un renglón solo. Está
 * holgado a propósito —un cartón de cigarrillos no llega ni cerca— porque su
 * trabajo no es ajustar el precio sino cortar lo absurdo.
 */
const TOPE_SUELTO = 100_000_000;

/** La hora de ahora, para el reloj de una espera. Se llama en un evento. */
const ahoraMs = () => Date.now();

function IconoQr() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
      <path d="M14.5 14.5h3v3h-3zM20.5 14.5v3M17.5 20.5h3" />
    </svg>
  );
}

/**
 * La foto del envase, o un cuadrito con la inicial.
 *
 * El hueco se dibuja SIEMPRE, con foto o sin ella: si apareciera sólo cuando
 * hay imagen, las filas se correrían de a una y la lista dejaría de ser una
 * columna que se puede barrer con la vista, que es justo para lo que sirve.
 *
 * Va con `<img>` y no con el `<Image>` de Next porque son URLs de la CDN del
 * supermercado de donde salió cada producto: optimizarlas obligaría a declarar
 * esos dominios y a proxear fotos ajenas por nuestro servidor.
 */
/**
 * Una sección de la grilla rápida: título con aire y una grilla que se adapta
 * al ancho (3 por fila en el celu, tarjetas de ~180 px en la compu).
 */
function FilaRapida({ titulo, combos = false, children }: { titulo: string; combos?: boolean; children: React.ReactNode }) {
  return (
    <section data-rubro={titulo} className="scroll-mt-28 pt-1">
      <h3 className="mb-2 px-1 text-[0.95rem] font-semibold tracking-tight text-tinta">{titulo}</h3>
      <div
        className={
          "grid gap-2.5 escritorio:gap-3 " +
          (combos
            ? "grid-cols-2 escritorio:grid-cols-[repeat(auto-fill,minmax(var(--ancho-combo,13rem),1fr))]"
            : "grid-cols-3 escritorio:grid-cols-[repeat(auto-fill,minmax(var(--ancho-producto,10.5rem),1fr))]")
        }
      >
        {children}
      </div>
    </section>
  );
}

/** La foto, o la del rubro atenuada, o la inicial en un color suave del nombre. */
function FotoGrande({
  nombre,
  imagen,
  rubro,
}: {
  nombre: string;
  imagen?: string | null;
  rubro?: string | null;
}) {
  if (imagen) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={imagen} alt="" loading="lazy" className="h-full w-full object-contain p-2" />
    );
  }
  if (rubro) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={rubro} alt="" loading="lazy" className="h-full w-full object-contain p-4 opacity-40" />
    );
  }
  const tono = tonoDelNombre(nombre);
  return (
    <span
      className="flex h-full w-full items-center justify-center text-4xl font-semibold"
      style={{
        backgroundColor: `hsl(${tono} 45% 92%)`,
        color: `hsl(${tono} 35% 40%)`,
      }}
    >
      {nombre.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** Un producto a un toque: foto grande arriba; marca, nombre, tamaño y precio abajo. */
function BotonRapido({
  nombre,
  marca,
  precio,
  imagen,
  imagenRubro,
  alTocar,
}: {
  nombre: string;
  marca?: string | null;
  precio: number;
  imagen?: string | null;
  imagenRubro?: string | null;
  alTocar: () => void;
}) {
  const partido = partirNombre(nombre, marca ?? null);
  /*
   * Todas las tarjetas miden lo mismo y cada cosa tiene su lugar fijo, tenga o
   * no marca, tamaño o foto: foto cuadrada, línea de marca, nombre en dos
   * líneas, línea de tamaño y el precio siempre al pie.
   */
  return (
    <button
      type="button"
      onClick={alTocar}
      className="relative flex min-w-0 flex-col overflow-hidden rounded-[1.35rem] border border-white/80 bg-white/70 text-left shadow-[inset_0_1px_0_#fff,0_3px_12px_rgb(40_8_20/0.09)] transition-[transform,background-color] duration-150 active:scale-[0.95] escritorio:hover:bg-white/90"
    >
      <span className="m-1.5 mb-0 block aspect-[1.15] shrink-0 overflow-hidden rounded-2xl bg-white">
        <FotoGrande nombre={nombre} imagen={imagen} rubro={imagenRubro} />
      </span>
      <span className="flex flex-1 flex-col px-2.5 pb-2.5 pt-1.5 escritorio:px-3.5 escritorio:pb-3.5">
        <span className="block h-3 truncate text-[10px] font-medium uppercase leading-3 tracking-wider text-tinta-suave">
          {partido.marca}
        </span>
        <span className="mt-1 line-clamp-2 block h-[2.4em] text-[0.8125rem] font-semibold leading-[1.2] tracking-tight escritorio:text-[0.9375rem]">
          {partido.nombre}
        </span>
        <span className="mt-1.5 block h-5">
          {partido.tamano && (
            <span className="inline-block max-w-full truncate rounded-full bg-papel-hondo px-2 py-0.5 align-top text-[11px] leading-4 text-tinta-suave">
              {partido.tamano}
            </span>
          )}
        </span>
        <span className="cifra mt-auto block pt-1 text-base font-semibold tabular-nums tracking-tight escritorio:text-lg">
          {formatearCentavos(precio)}
        </span>
      </span>
    </button>
  );
}

/** Un combo: las fotos de lo que trae en fila, y abajo el nombre, lo que trae y el precio. De a dos por renglón en el celular. */
function BotonCombo({
  nombre,
  precio,
  fotos,
  trae,
  ahorro,
  alTocar,
}: {
  nombre: string;
  precio: number;
  fotos: string[];
  trae: string;
  ahorro: number | null;
  alTocar: () => void;
}) {
  const vista = fotos.slice(0, 3);
  return (
    <button
      type="button"
      onClick={alTocar}
      className="flex min-w-0 flex-col overflow-hidden rounded-[1.35rem] border border-white/80 bg-white/70 p-1.5 text-left shadow-[inset_0_1px_0_#fff,0_3px_12px_rgb(40_8_20/0.09)] transition-[transform,background-color] duration-150 active:scale-[0.95] escritorio:hover:bg-white/90"
    >
      <span className="flex h-[4.75rem] w-full shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white escritorio:h-28">
        {vista.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={src} alt="" loading="lazy" className="h-full min-w-0 flex-1 object-contain px-1 py-1.5 mix-blend-multiply" />
        ))}
        {vista.length === 0 && <span className="text-xs font-semibold uppercase text-tinta-suave">Combo</span>}
      </span>
      <span className="flex min-w-0 flex-1 flex-col px-1.5 pb-1 pt-1.5">
        <span className="line-clamp-2 text-[0.9375rem] font-semibold leading-tight tracking-tight">{nombre}</span>
        <span className="mt-0.5 line-clamp-2 text-xs leading-tight text-tinta-suave">{trae}</span>
        <span className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-1.5">
          <span className="cifra text-lg font-bold leading-none tracking-tight escritorio:text-xl">{formatearCentavos(precio)}</span>
          {ahorro != null && <span className="text-xs font-semibold text-pago">Ahorrás {formatearCentavos(ahorro)}</span>}
        </span>
      </span>
    </button>
  );
}

/** El menos y el más son de dedo: en el mostrador se corrige sin mirar. */
function Cantidad({
  cantidad,
  etiqueta,
  menos,
  mas,
}: {
  cantidad: number;
  etiqueta: string;
  menos: () => void;
  mas: () => void;
}) {
  const boton =
    "grid h-7 w-7 place-items-center rounded-full text-base leading-none text-tinta-suave transition-colors hover:bg-tarjeta hover:text-tinta active:scale-95";
  return (
    <span className="flex shrink-0 items-center rounded-full bg-papel-hondo p-0.5">
      <button type="button" data-menos aria-label={"Uno menos de " + etiqueta} onClick={menos} className={boton}>
        −
      </button>
      <span className="cifra w-6 text-center text-sm font-medium">{cantidad}</span>
      <button type="button" data-mas aria-label={"Uno más de " + etiqueta} onClick={mas} className={boton}>
        +
      </button>
    </span>
  );
}

function Miniatura({
  producto,
}: {
  producto: { nombre: string; imagenUrl?: string | null };
}) {
  if (!producto.imagenUrl) {
    return (
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-papel-hondo text-sm font-medium text-tinta-suave">
        {producto.nombre.trim().charAt(0).toUpperCase() || "?"}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={producto.imagenUrl}
      alt=""
      loading="lazy"
      className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain"
    />
  );
}

/**
 * El mostrador: cobrar una venta producto por producto.
 *
 * Está pensado para una mano sola y un lector de códigos. El lector escribe los
 * dígitos como si fuera un teclado y termina con Enter, así que el campo de
 * arriba hace las dos cosas sin que haya que elegir un modo: si lo que entró es
 * un código que existe, el producto entra al carrito y el campo se limpia solo;
 * si es texto, busca por nombre.
 *
 * El catálogo entero viaja al navegador (ver `listarParaVender`). Escanear
 * resuelve en el acto, sin pedirle nada al servidor, y sigue andando con el
 * wifi caído. En un mostrador eso es la diferencia entre cobrar y esperar.
 */
/*
 * «A nombre de» escondido por ahora (Agus, 07/12: «de momento lo sacaría»).
 * El código queda: la venta sigue aceptando cliente y el asistente lo puede
 * poner. Para volver a mostrarlo, esto en true.
 */
const PEDIR_CLIENTE = false;

export default function Mostrador({
  fecha,
  productos,
  combos = [],
  clientes,
  sucursalConQr,
  alGuardar,
  escaneo,
  esEmpleado = false,
  activa = true,
  media = false,
  qrOcupado = false,
  alUsarQr,
}: {
  fecha: string;
  productos: ProductoVendible[];
  /** los combos vigentes: se arman solos cuando están todas las partes */
  combos?: Combo[];
  /** para poder poner la venta a nombre de alguien que ya existe */
  clientes: { id: string; nombre: string }[];
  /**
   * La sucursal con el QR listo, si hay alguna. Sin esto no se ofrece cobrar
   * así: un botón que lleva a "no está conectado" se aprieta con el cliente
   * esperando y es peor que no tenerlo.
   */
  sucursalConQr: { id: string; nombre: string; alias: string | null } | null;
  alGuardar?: () => void;
  /** un código leído fuera del mostrador; `vez` cambia en cada lectura */
  escaneo?: { codigo: string; vez: number } | null;
  /** el empleado vende: no ve la ganancia ni da de alta productos */
  esEmpleado?: boolean;
  /** la caja que recibe el lector y el teclado, cuando hay dos abiertas */
  activa?: boolean;
  /** ocupa media pantalla: hay otra caja al lado */
  media?: boolean;
  /** la otra caja está esperando que le paguen con el QR, que es uno solo */
  qrOcupado?: boolean;
  /** avisa si ESTA caja está esperando el QR */
  alUsarQr?: (usando: boolean) => void;
}) {
  const router = useRouter();
  const [renglones, setRenglones] = useState<RenglonCarrito[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [montos, setMontos] = useState<MontosPorMedio>(montosVacios());
  const [cliente, setCliente] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [telefono, setTelefono] = useState("");
  /*
   * Lo tecleado en los precios que faltan, mientras se teclea. Va aparte del
   * carrito porque un precio a medio escribir ("1" camino a "1200") no es un
   * precio: metido en el renglón, el primer dígito ya valdría un peso y la
   * fila dejaría de pedir el número justo cuando se estaba poniendo.
   *
   * La llave es la misma con la que el carrito junta renglones iguales, así
   * que sigue al producto aunque se muevan las filas.
   */
  const [precios, setPrecios] = useState<Record<string, string>>({});
  /*
   * Un descuento a toda la venta, en pesos («te lo dejo en $10.000»). No toca
   * el catálogo: se reparte entre los ítems al guardar (`descontar()`).
   */
  const [descuentoTexto, setDescuentoTexto] = useState("");
  const [conDescuento, setConDescuento] = useState(false);
  /*
   * Si el carrito está a precio de transferencia (el cigarrillo tiene dos).
   * No se elige aparte: lo manda el medio de pago (Agus, 22/12).
   */
  const [conTarjeta, setConTarjeta] = useState(false);
  /** se cobra con el posnet: precio de transferencia + 5%, sea lo que sea */
  const [posnet, setPosnet] = useState(false);
  /** la venta que quedó esperando que el cliente escanee */
  const [esperando, setEsperando] = useState<Espera | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  /** un código que se escaneó y no es de ningún producto todavía */
  const [codigoHuerfano, setCodigoHuerfano] = useState<string | null>(null);
  /**
   * Se escaneó algo que también se vende suelto (el atado y el cigarrillo):
   * el lector lee el mismo código para los dos, así que elige quien atiende.
   */
  const [eligiendo, setEligiendo] = useState<{
    entero: ProductoVendible;
    sueltos: ProductoVendible[];
  } | null>(null);
  /** qué dice el catálogo del supermercado que es ese código */
  const [candidato, setCandidato] = useState<CandidatoEan | null>(null);
  /** lo que YA está en el catálogo y podría ser lo mismo, sin el código */
  const [parecidos, setParecidos] = useState<Parecido[]>([]);
  const [buscandoCodigo, setBuscandoCodigo] = useState(false);
  const [guardandoCodigo, setGuardandoCodigo] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  useFlechas(raiz, campo, () => setBusqueda(""), activa);

  // Al pasar de una caja a la otra el cursor va a su buscador, salvo que se
  // haya tocado un campo de adentro.
  const estabaActiva = useRef(activa);
  useEffect(() => {
    const recien = activa && !estabaActiva.current;
    estabaActiva.current = activa;
    if (recien && !raiz.current?.contains(document.activeElement)) campo.current?.focus({ preventScroll: true });
  }, [activa]);

  const avisarQr = useRef(alUsarQr);
  useEffect(() => {
    avisarQr.current = alUsarQr;
  });
  const usandoQr = esperando?.tipo === "qr";
  useEffect(() => {
    if (!usandoQr) return;
    avisarQr.current?.(true);
    return () => avisarQr.current?.(false);
  }, [usandoQr]);

  const totalDeLista = totalDelCarrito(renglones, combos);
  const descuentoPedido = descuentoTexto.trim() ? (parsearMonto(descuentoTexto) ?? 0) : 0;
  const descuento = descuentoPedido > 0 && descuentoPedido < totalDeLista ? descuentoPedido : 0;
  const sinRecargo = totalDeLista - descuento;
  const recargo = posnet ? recargoPosnet(sinRecargo) : 0;
  const total = sinRecargo + recargo;
  const unidades = unidadesDelCarrito(renglones);

  /*
   * En el celular el mostrador es una sola columna: buscador, carrito y
   * cobrar, uno abajo del otro. Con una venta larga el botón de Cobrar (y el
   * medio de pago) quedaba abajo de todo y había que recorrer la lista entera
   * para llegar (D, 16/12). Mientras esa zona no se ve, una barra pegada abajo
   * dice el total y lleva hasta ahí de un toque; cuando la zona aparece, la
   * barra se va, así nunca hay dos botones de cobrar a la vista.
   */
  const zonaCobrar = useRef<HTMLDivElement>(null);
  /* El producto nuevo entra al final de la lista: si la lista tiene scroll
     propio, se la baja para que se vea lo último que se pasó. */
  const listaCarrito = useRef<HTMLUListElement>(null);
  const cuantosRenglones = renglones.length;
  const renglonesAntes = useRef(cuantosRenglones);
  useEffect(() => {
    const lista = listaCarrito.current;
    if (lista && cuantosRenglones > renglonesAntes.current) {
      lista.scrollTop = lista.scrollHeight;
    }
    renglonesAntes.current = cuantosRenglones;
  }, [cuantosRenglones]);
  const [cobrarALaVista, setCobrarALaVista] = useState(true);
  const hayRenglones = renglones.length > 0;
  useEffect(() => {
    const zona = zonaCobrar.current;
    if (!zona || !hayRenglones) return;
    const observador = new IntersectionObserver(([entrada]) =>
      setCobrarALaVista(entrada.isIntersecting),
    );
    observador.observe(zona);
    return () => observador.disconnect();
  }, [hayRenglones]);
  function irACobrar() {
    zonaCobrar.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }
  const gananciaDeLista = gananciaDelCarrito(renglones, combos);
  const ganancia = { ...gananciaDeLista, centavos: gananciaDeLista.centavos - descuento };
  const agrupado = agruparCarrito(renglones, combos);
  const sinPrecio = renglones.filter(
    (r) => r.precioUnitarioCentavos <= 0,
  ).length;

  /** El código de barras es la llave más rápida: se arma una sola vez. */
  const porCodigo = useMemo(() => {
    const mapa = new Map<string, ProductoVendible>();
    for (const p of productos) if (p.codigoBarras) mapa.set(p.codigoBarras, p);
    return mapa;
  }, [productos]);

  /** De cada producto, los que se arman partiéndolo (el suelto del atado). */
  const sueltosDe = useMemo(() => {
    const mapa = new Map<string, ProductoVendible[]>();
    for (const p of productos) {
      if (!p.fraccionDeId) continue;
      mapa.set(p.fraccionDeId, [...(mapa.get(p.fraccionDeId) ?? []), p]);
    }
    return mapa;
  }, [productos]);

  /*
   * Busca por PALABRAS sueltas, no por la frase entera: quien atiende escribe
   * "coca 600" y el producto se llama "Coca-Cola común 600 ml". Pidiendo que
   * el texto aparezca de corrido, esa búsqueda —la natural— no encuentra nada,
   * porque entre "coca" y "600" hay dos palabras más.
   *
   * Tienen que estar TODAS las palabras: cada una que se agrega achica la
   * lista, que es lo que uno espera al seguir escribiendo.
   */
  const indiceBusqueda = useMemo(() => indexar(productos), [productos]);
  const { lista: sugerencias, mejor, aproximado, quisisteDecir } = useMemo(
    () => buscarProductos(indiceBusqueda, busqueda, MAXIMO),
    [indiceBusqueda, busqueda],
  );

  /*
   * Los combos también se buscan («combo», «alemán»): elegir uno mete sus
   * partes al carrito y el precio del combo lo arma solo `totalDelCarrito`.
   * Van ANTES que los productos porque quien escribe «combo» quiere el combo.
   * Hasta 8: «combo 5» son cinco (Coca + cuatro gustos de Manaos) y con 4
   * el último quedaba afuera sin avisar.
   */
  const hayVariasMarcas = useMemo(
    () => new Set(sugerencias.map((p) => p.marca ?? "")).size > 1,
    [sugerencias],
  );
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos]);

  /*
   * En la compu, si lo buscado es de cigarrillos o bebidas, los resultados van
   * en columnas por formato (10/12 · 20 · box 20; chicas · medianas · grandes):
   * se ubica el producto de un vistazo en vez de leer renglón por renglón.
   */
  const columnas = useMemo(() => columnasPorFormato(sugerencias), [sugerencias]);

  /** Un resultado del buscador; el cigarrillo muestra también su precio por MP. */
  const filaSugerencia = (p: ProductoVendible) => (
    <button
      type="button"
      onClick={() => meter(p, true)}
      className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-papel-hondo"
    >
      <Miniatura producto={p} />
      <span className="min-w-0 flex-1">
        <NombreProducto nombre={p.nombre} marca={p.marca} lineas={1} />
      </span>
      <span className="shrink-0 text-right">
        <span className="cifra block text-sm">
          {p.precioVentaCentavos != null ? formatearCentavos(p.precioVentaCentavos) : "sin precio"}
        </span>
        {p.precioOtroMedioCentavos != null && (
          <span className="cifra block text-[11px] text-tinta-suave">
            MP {formatearCentavos(p.precioOtroMedioCentavos)}
          </span>
        )}
      </span>
    </button>
  );
  const combosSugeridos = useMemo(() => {
    const palabras = normalizarNombre(busqueda).split(" ").filter(Boolean);
    if (!palabras.length) return [];
    return combos
      .filter((c) => {
        const donde = normalizarNombre("combo " + c.nombre);
        return palabras.every((palabra) => donde.includes(palabra));
      })
      .filter((c) => c.items.every((i) => porId.has(i.productoId)))
      .slice(0, 8);
  }, [combos, busqueda, porId]);

  function meterCombo(combo: Combo, conservarBusqueda = false) {
    for (const item of combo.items) {
      const producto = porId.get(item.productoId);
      if (!producto) continue;
      for (let i = 0; i < item.cantidad; i++) meter(producto, conservarBusqueda);
    }
  }

  /*
   * Los combos en filas por tipo (panchos, previa, golosinas): mezclados en
   * una sola fila había que leer cada tarjeta para encontrar el que se pedía.
   */
  const combosPorTipo = useMemo(() => {
    const textoDe = (id: string) => {
      const p = porId.get(id);
      return p ? `${p.rubro ?? ""} ${p.marca ?? ""} ${p.nombre}` : "";
    };
    const vendibles = combos.filter((c) => c.items.every((i) => porId.has(i.productoId)));
    return TIPOS_DE_COMBO.map((tipo) => ({
      tipo,
      lista: vendibles.filter((c) => tipoDeCombo(c, textoDe) === tipo),
    })).filter((g) => g.lista.length > 0);
  }, [combos, porId]);

  /*
   * Con el buscador vacío, lo que más se vende a un toque: una fila por rubro,
   * cada una ordenada por lo vendido en 30 días. Es para cobrar sin escribir
   * lo que sale todo el día (la Coca, el atado, el pancho). Sólo entra lo que
   * se vendió y tiene precio: un botón sin precio frena la venta.
   */
  const filasRapidas = useMemo(() => {
    const porRubro = new Map<string, ProductoVendible[]>();
    for (const p of productos) {
      if (!p.vendidas || p.precioVentaCentavos == null) continue;
      const rubro = p.rubro ?? "Otros";
      porRubro.set(rubro, [...(porRubro.get(rubro) ?? []), p]);
    }
    return [...porRubro.entries()]
      .map(([rubro, lista]) => ({
        rubro,
        total: lista.reduce((suma, p) => suma + p.vendidas, 0),
        productos: lista.sort((a, b) => b.vendidas - a.vendidas).slice(0, 24),
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }, [productos]);

  /**
   * Suma un producto al carrito. Tocado desde la lista de resultados, la
   * búsqueda QUEDA: muchas veces se quiere sumar otro de la misma lista (dos
   * gustos, uno más). Con Enter o el lector se limpia, como siempre, porque
   * ahí lo que sigue es escanear o tipear otra cosa.
   */
  function meter(producto: ProductoVendible, conservarBusqueda = false) {
    setRenglones((previo) =>
      agregar(previo, {
        productoId: producto.id,
        descripcion: producto.nombre,
        marca: producto.marca,
        imagenUrl: producto.imagenUrl,
        precioBaseCentavos: producto.precioVentaCentavos ?? 0,
        recargoMilesimas: producto.recargoMilesimas,
        precioOtroMedioCentavos: producto.precioOtroMedioCentavos,
        promoCantidad: producto.promoCantidad,
        promoPrecioCentavos: producto.promoPrecioCentavos,
        promoGrupo: grupoDePromo(producto),
        cantidad: 1,
        // Sin precio cargado entra en cero y la fila pide el número. Frenar la
        // venta porque falta un precio sería dejar de cobrar por un dato que se
        // puede poner en el momento.
        //
        // Si ya se eligió "con tarjeta", el producto entra con el recargo
        // puesto: sumarlo recién al final haría que el precio que se le cantó
        // al cliente no sea el que termina pagando.
        precioUnitarioCentavos: conTarjeta
          ? conRecargo(
              producto.precioVentaCentavos ?? 0,
              producto.recargoMilesimas,
              producto.precioOtroMedioCentavos,
            )
          : (producto.precioVentaCentavos ?? 0),
        costoUnitarioCentavos: producto.costoRealCentavos,
      }),
    );
    if (!conservarBusqueda) setBusqueda("");
    setError(null);
    // Con el dedo el cursor no vuelve solo al buscador: cada toque a un producto
    // abría el teclado y tapaba media pantalla (01/01).
    if (!window.matchMedia("(pointer: coarse)").matches) campo.current?.focus();
  }

  /** Algo que no está en el catálogo: entra con su precio y sin nombre de ficha. */
  function meterSuelto(texto: string) {
    const centavos = parsearMonto(texto);
    if (centavos == null || centavos <= 0) return false;

    /*
     * Un renglón de kiosco no llega al millón de pesos. Un número así no es un
     * precio: es un código mal leído, o un cero de más. El tope es la segunda
     * red —la primera es `pareceCodigoDeBarras` de arriba— y está acá porque
     * cobrar de más no se deshace solo: hay que anular la venta.
     */
    if (centavos > TOPE_SUELTO) {
      setError(
        `${formatearCentavos(centavos)} es demasiado para un renglón. Si es un código de barras, el producto todavía no lo tiene cargado.`,
      );
      return true;
    }
    setRenglones((previo) =>
      agregar(previo, {
        productoId: null,
        descripcion: "Varios",
        cantidad: 1,
        precioUnitarioCentavos: centavos,
        costoUnitarioCentavos: null,
      }),
    );
    setBusqueda("");
    setError(null);
    campo.current?.focus();
    return true;
  }

  function alTeclear(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    // Enter con el buscador vacío no busca nada: antes decía «No encontré ""».
    if (busqueda.trim()) procesar(busqueda.trim());
  }

  function procesar(texto: string) {

    // 1) Un código que existe entra derecho: es el camino del lector y tiene
    //    que ganarle a cualquier otra interpretación.
    const porEscaneo = porCodigo.get(normalizarCodigo(texto));
    if (porEscaneo) {
      // Si también se vende suelto, que elija: no hay cómo adivinar si se
      // lleva el atado o un cigarrillo, y el código es el mismo.
      const sueltos = sueltosDe.get(porEscaneo.id);
      if (sueltos?.length) {
        setBusqueda("");
        setError(null);
        return void setEligiendo({ entero: porEscaneo, sueltos });
      }
      return void meter(porEscaneo);
    }

    /*
     * 2) Un escaneo que no encontró producto TERMINA ACÁ.
     *
     * Antes seguía de largo hasta el monto suelto, y ese era el peor bug que
     * tuvo el mostrador: de los productos con precio cargado, la mayoría no
     * tiene código todavía. Escanear uno de ésos no fallaba — cobraba el
     * código COMO SI FUERA EL PRECIO, y metía un renglón "Varios" de miles de
     * millones de pesos sin que nada avisara.
     *
     * Tampoco se pasa a la búsqueda por nombre: trece dígitos no son el nombre
     * de nada, y si por casualidad matchearan algo, agregaría un producto que
     * nadie pidió.
     */
    if (pareceCodigoDeBarras(texto)) {
      olvidarCodigo();
      setCodigoHuerfano(texto);
      setError(null);
      setBusqueda("");
      void preguntarQueEs(texto);
      return;
    }

    // 3) Si hay coincidencia por nombre, la primera.
    if (combosSugeridos.length) return void meterCombo(combosSugeridos[0]);
    if (mejor) return void meter(mejor);

    // 4) Lo que no está cargado se cobra como monto suelto.
    if (meterSuelto(texto)) return;

    setError(
      `No encontré "${texto}". Si es un precio suelto, escribí sólo el número.`,
    );
  }

  /*
   * Un escaneo que llegó de afuera: se leyó con la app en otra pantalla y eso
   * abrió esta hoja. Entra por el mismo camino que si se hubiera escaneado
   * acá, así un código que no existe tampoco se cobra como precio.
   */
  const procesarActual = useRef(procesar);
  useEffect(() => {
    procesarActual.current = procesar;
  });
  const ultimaLectura = useRef(0);
  useEffect(() => {
    // Cada lectura entra una sola vez, corra las veces que corra este efecto.
    if (!escaneo || escaneo.vez === ultimaLectura.current) return;
    ultimaLectura.current = escaneo.vez;
    procesarActual.current(escaneo.codigo);
  }, [escaneo]);


  /**
   * Le pregunta a los catálogos de los supermercados qué producto es ese
   * código. Es sólo una consulta: no da de alta nada hasta que alguien
   * confirme.
   */
  async function preguntarQueEs(codigo: string) {
    if (esEmpleado) return;
    setBuscandoCodigo(true);
    const r = await identificarCodigo(codigo);
    setBuscandoCodigo(false);
    if (!r.ok) return;
    // Si mientras tanto se escaneó otra cosa, esta respuesta ya no sirve.
    if (r.datos.candidato && r.datos.candidato.codigo !== codigo) return;
    setCandidato(r.datos.candidato);
    setParecidos(r.datos.parecidos);
  }

  /** "Es este": lo da de alta con el código pegado y lo mete al carrito. */
  async function altaDelCandidato() {
    if (!candidato) return;

    setGuardandoCodigo(true);
    const r = await altaPorCodigo(candidato);
    setGuardandoCodigo(false);
    if (!r.ok) return setError(r.error);

    // Entra a la venta sin precio: el renglón lo pide. Frenar el cobro para ir
    // a cargar un precio es perder la venta por un dato que se pone acá mismo.
    meter({
      id: r.datos.id,
      nombre: candidato.nombre,
      marca: candidato.marca,
      codigoBarras: candidato.codigo,
      // Recién dado de alta: todavía no tiene rubro ni foto propia, así que
      // no hay nada de respaldo que mostrarle.
      imagenOrigenUrl: null,
      imagenRubroUrl: null,
      imagenUrl: candidato.imagenUrl,
      precioVentaCentavos: null,
      costoRealCentavos: null,
      multiplicadorMilesimas: null,
      recargoMilesimas: null,
      precioOtroMedioCentavos: null,
      promoCantidad: null,
      promoPrecioCentavos: null,
      fraccionDeId: null,
      esInsumo: false,
      vendidas: 0,
      rubro: null,
    });

    olvidarCodigo();
    router.refresh();
  }

  /** Le pega el código escaneado a un producto que YA está en el catálogo. */
  async function adoptarCodigo(producto: ProductoVendible) {
    const codigo = codigoHuerfano;
    if (!codigo) return;

    setGuardandoCodigo(true);
    const r = await editarProducto(producto.id, { codigoBarras: codigo });
    setGuardandoCodigo(false);
    if (!r.ok) return setError(r.error);

    olvidarCodigo();
    meter(producto);
    router.refresh();
  }

  /** Lo mismo, desde la lista de parecidos, que sólo trae el id. */
  async function adoptarPorId(id: string) {
    const producto = productos.find((p) => p.id === id);
    if (producto) return adoptarCodigo(producto);
    // No debería pasar: los parecidos salen del mismo catálogo que `productos`.
    setError("Ese producto ya no está en la lista. Recargá la pantalla.");
  }

  function olvidarCodigo() {
    setCodigoHuerfano(null);
    setCandidato(null);
    setParecidos([]);
  }

  /**
   * Cambia la forma de pago y vuelve a poner los precios de todo el carrito.
   *
   * Se reescribe `precioUnitarioCentavos` en vez de calcularlo al mostrar
   * porque ESE es el número que se guarda: la venta tiene que quedar diciendo
   * lo que de verdad se cobró, no el precio de lista más una regla que hay que
   * volver a aplicar para entenderla.
   */
  function cambiarFormaDePago(tarjeta: boolean) {
    setConTarjeta(tarjeta);
    setRenglones((previo) =>
      previo.map((r) => {
        // El monto suelto y el precio puesto a mano no tienen lista: lo que se
        // tecleó es lo que se cobra, con tarjeta o sin ella.
        if (r.precioBaseCentavos == null) return r;
        return {
          ...r,
          precioUnitarioCentavos: tarjeta
            ? conRecargo(r.precioBaseCentavos, r.recargoMilesimas, r.precioOtroMedioCentavos)
            : r.precioBaseCentavos,
        };
      }),
    );
  }

  /** Posnet: todo a precio de transferencia, y encima el 5%. */
  function elegirPosnet() {
    setError(null);
    setMontos(montosVacios());
    setPosnet(true);
    cambiarFormaDePago(true);
  }

  /**
   * Antes de cobrar por QR o transferencia: si hay productos con otro precio
   * para esos medios y la venta estaba en efectivo, pasa a ese precio y frena.
   * NO cobra en el mismo toque: el total cambió, y hay que cantárselo al
   * cliente antes de que pague. El segundo toque cobra.
   */
  function pasarAPrecioMp(): boolean {
    if (conTarjeta || conRecargoEncima === 0) return false;
    // Sin promo: la promo es del precio en efectivo.
    const nuevo = renglones.reduce(
      (t, r) =>
        t +
        r.cantidad *
          (r.precioBaseCentavos != null
            ? conRecargo(r.precioBaseCentavos, r.recargoMilesimas, r.precioOtroMedioCentavos)
            : r.precioUnitarioCentavos),
      0,
    );
    cambiarFormaDePago(true);
    // El medio elegido acompaña al precio: si no, diría «Efectivo» con el otro.
    setMontos({ ...montosVacios(), mercadopago: String(centavosAPesos(nuevo)) });
    setError(
      `Pasé a precio de transferencia/MP: el total ahora es ${formatearCentavos(nuevo)}. Cantáselo y tocá de nuevo para cobrar.`,
    );
    return true;
  }

  /** Cuántos renglones del carrito cambian de precio con la tarjeta. */
  const conRecargoEncima = renglones.filter(
    (r) =>
      r.precioBaseCentavos != null &&
      conRecargo(r.precioBaseCentavos, r.recargoMilesimas, r.precioOtroMedioCentavos) !==
        r.precioBaseCentavos,
  ).length;

  /** La identidad de un renglón: la misma con la que el carrito deduplica. */
  function llaveDe(renglon: RenglonCarrito): string {
    return renglon.productoId ?? "suelto:" + renglon.descripcion;
  }

  function ponerPrecio(renglon: RenglonCarrito, texto: string) {
    const llave = llaveDe(renglon);
    setPrecios((previo) => ({ ...previo, [llave]: texto }));

    const centavos = texto.trim() ? (parsearMonto(texto) ?? 0) : 0;
    setRenglones((previo) =>
      previo.map((r) =>
        llaveDe(r) === llave ? { ...r, precioUnitarioCentavos: centavos } : r,
      ),
    );
  }

  async function cobrar() {
    setError(null);

    if (!renglones.length) {
      setError("El carrito está vacío.");
      return;
    }
    if (sinPrecio) {
      setError(
        sinPrecio === 1
          ? "Hay un producto sin precio."
          : `Hay ${sinPrecio} productos sin precio.`,
      );
      return;
    }

    /*
     * Con qué pagó sale de lo escrito en los tres campos, sin ningún modo que
     * declarar: uno solo con plata es un pago simple, dos o tres es un reparto,
     * y ninguno es todo en efectivo (lo más común en el mostrador, y por eso el
     * default).
     */
    const usados = mediosUsados(montos);

    /*
     * Todo por Mercado Pago (transferencia, QR del posnet, débito): la venta no
     * se cierra de una, queda ESPERANDO el cobro, como con el botón de
     * Transferencia (pedido de Agus, 15/12). Si el cliente pagó antes de que
     * se cargara la venta, lo encuentra enseguida (mira hasta 5 minutos para
     * atrás); si paga después, aparece solo. Mientras tanto se puede seguir
     * vendiendo. Con un reparto entre dos medios no se espera: es una mezcla.
     */
    if (
      sucursalConQr &&
      usados.length === 1 &&
      usados[0] === "mercadopago" &&
      sumarMontos(montos) === total
    ) {
      await cobrarTransferencia();
      return;
    }

    // Con posnet no se espera nada: el aparato ya dijo si pasó o no, y el débito
    // recién aparece en Mercado Pago ~1 h después (ahí se vincula solo).
    let medio: MedioPago = posnet ? "mercadopago" : (usados[0] ?? "efectivo");
    let reparto;

    if (usados.length) {
      if (sumarMontos(montos) !== total) {
        setError(
          `Los medios suman ${formatearCentavos(sumarMontos(montos))} y la ` +
            `venta es ${formatearCentavos(total)}. Tienen que dar lo mismo.`,
        );
        return;
      }
      if (usados.length > 1) {
        medio = usados.reduce((mayor, m) =>
          montoDe(montos, m) > montoDe(montos, mayor) ? m : mayor,
        );
        try {
          reparto =
            repartirPago(
              usados.map((m) => ({
                medio: m,
                importeCentavos: montoDe(montos, m),
              })),
              total,
            ) ?? undefined;
        } catch (problema) {
          setError(
            problema instanceof Error ? problema.message : "Revisá el reparto.",
          );
          return;
        }
      }
    }

    setGuardando(true);
    const espera = await conLimiteDeTiempo(
      guardarVenta({
        // Sin monto: lo dice el carrito. Mandarlo calculado desde acá sería que
        // la pantalla y el servidor puedan discrepar sobre el mismo total.
        fecha,
        medio,
        items: conRecargoPosnet(descontar(aItemsDeVenta(renglones, combos), descuento), recargo),
        pagos: reparto,
        clienteId,
        // Sólo si es alguien nuevo: con el id ya elegido, mandar el nombre
        // haría que el servidor lo busque de nuevo por texto.
        nombreCliente: clienteId ? null : cliente.trim() || null,
        telefonoCliente: clienteId ? null : telefono.trim() || null,
      }),
    );
    setGuardando(false);

    if (espera.venció) {
      setError(AVISO_TARDANZA);
      return;
    }
    if (!espera.valor.ok) {
      setError(espera.valor.error);
      return;
    }

    setRenglones([]);
    setPrecios({});
    setDescuentoTexto("");
    setConDescuento(false);
    setMontos(montosVacios());
    setBusqueda("");
    setConTarjeta(false);
    setPosnet(false);
    setCliente("");
    setClienteId(null);
    setTelefono("");
    router.refresh();
    alGuardar?.();
  }

  /**
   * Cobra poniéndole el monto al QR impreso del mostrador.
   *
   * La venta se anota pendiente ANTES de hablar con Mercado Pago: si la API no
   * contesta, lo que no se puede perder es la venta. Queda ahí, se ve, y se
   * cobra por otro medio sin volver a cargar el carrito.
   */
  async function cobrarQr() {
    setError(null);

    if (!sucursalConQr) return;
    if (!renglones.length) {
      setError("El carrito está vacío.");
      return;
    }
    if (sinPrecio) {
      setError(
        sinPrecio === 1
          ? "Hay un producto sin precio."
          : `Hay ${sinPrecio} productos sin precio.`,
      );
      return;
    }

    if (pasarAPrecioMp()) return;

    setGuardando(true);
    const espera = await conLimiteDeTiempo(
      cobrarConQr({
        fecha,
        // Lo que entra por QR entra por Mercado Pago: el medio no se pregunta.
        medio: "mercadopago",
        items: descontar(aItemsDeVenta(renglones, combos), descuento),
        sucursalId: sucursalConQr.id,
        clienteId,
        nombreCliente: clienteId ? null : cliente.trim() || null,
        telefonoCliente: clienteId ? null : telefono.trim() || null,
      }),
    );
    setGuardando(false);

    if (espera.venció) {
      setError(AVISO_TARDANZA);
      return;
    }
    if (!espera.valor.ok) {
      setError(espera.valor.error);
      return;
    }

    // El carrito se vacía: la venta ya está anotada y lo que falta pasa del
    // otro lado del mostrador. Dejarlo cargado invitaría a cobrarlo dos veces.
    setEsperando({
      ventaId: espera.valor.datos.ventaId,
      total,
      tipo: "qr",
      desde: ahoraMs(),
    });
    setRenglones([]);
    setPrecios({});
    setDescuentoTexto("");
    setConDescuento(false);
    setMontos(montosVacios());
    setBusqueda("");
    setConTarjeta(false);
    setPosnet(false);
    router.refresh();
  }

  /**
   * Cobra esperando una transferencia al alias de la caja.
   *
   * La venta se anota pendiente y el carrito se vacía, igual que con el QR.
   * Mientras tanto la pantalla le pregunta a Mercado Pago cada pocos segundos
   * si entró un cobro de ESE monto; cuando entra, la venta se marca cobrada y
   * queda a nombre de quien pagó, con los datos que manda Mercado Pago.
   */
  async function cobrarTransferencia() {
    setError(null);
    if (!sucursalConQr) return;
    if (!renglones.length) {
      setError("El carrito está vacío.");
      return;
    }
    if (sinPrecio) {
      setError(
        sinPrecio === 1
          ? "Hay un producto sin precio."
          : `Hay ${sinPrecio} productos sin precio.`,
      );
      return;
    }

    if (pasarAPrecioMp()) return;

    setGuardando(true);
    const espera = await conLimiteDeTiempo(
      cobrarPorTransferencia({
        fecha,
        medio: "mercadopago",
        items: descontar(aItemsDeVenta(renglones, combos), descuento),
        sucursalId: sucursalConQr.id,
        clienteId,
        nombreCliente: clienteId ? null : cliente.trim() || null,
        telefonoCliente: clienteId ? null : telefono.trim() || null,
      }),
    );
    setGuardando(false);

    if (espera.venció) {
      setError(AVISO_TARDANZA);
      return;
    }
    if (!espera.valor.ok) {
      setError(espera.valor.error);
      return;
    }

    setEsperando({
      ventaId: espera.valor.datos.ventaId,
      total: espera.valor.datos.montoCentavos,
      tipo: "transferencia",
      desde: ahoraMs(),
    });
    setRenglones([]);
    setPrecios({});
    setDescuentoTexto("");
    setConDescuento(false);
    setMontos(montosVacios());
    setBusqueda("");
    // La venta siguiente arranca como cualquier otra: en efectivo y sin cliente.
    setConTarjeta(false);
    setPosnet(false);
    setCliente("");
    setClienteId(null);
    setTelefono("");
    router.refresh();
  }

  /*
   * Mientras se espera una transferencia, se le pregunta a Mercado Pago cada
   * segundo los primeros 3 minutos y después cada 4. A los 15 minutos se deja de preguntar sola —nadie tarda tanto
   * parado en el mostrador— y queda un botón para revisar a mano.
   */
  const esperandoId =
    esperando?.tipo === "transferencia" &&
    !esperando.llego &&
    !esperando.cansada
      ? esperando.ventaId
      : null;
  useEffect(() => {
    if (!esperandoId) return;
    const arranque = Date.now();
    let vivo = true;
    let enCurso = false;
    const revisar = async () => {
      if (enCurso) return;
      if (Date.now() - arranque > 15 * 60_000) {
        setEsperando((e) => (e ? { ...e, cansada: true } : e));
        return;
      }
      enCurso = true;
      const r = await revisarTransferencia(esperandoId);
      enCurso = false;
      if (!vivo || !r.ok) return;
      if (r.datos.estado === "cobrada") {
        setEsperando((e) =>
          e
            ? {
                ...e,
                llego: {
                  pagador:
                    r.datos.estado === "cobrada" ? r.datos.pagador : null,
                  cliente:
                    r.datos.estado === "cobrada"
                      ? (r.datos.cliente?.nombre ?? null)
                      : null,
                  nuevo:
                    r.datos.estado === "cobrada"
                      ? !!r.datos.cliente?.nuevo
                      : false,
                },
              }
            : e,
        );
        router.refresh();
      } else if (r.datos.estado === "cancelada") {
        setEsperando(null);
      }
    };
    // Cada segundo los primeros 3 minutos (el cliente está ahí parado) y
    // después cada 4: si no pagó en 3 minutos, ya no hay apuro.
    let id: ReturnType<typeof setTimeout>;
    const ciclo = async () => {
      await revisar();
      if (!vivo) return;
      id = setTimeout(ciclo, Date.now() - arranque < 3 * 60_000 ? 1000 : 4000);
    };
    void ciclo();
    return () => {
      vivo = false;
      clearTimeout(id);
    };
  }, [esperandoId, router]);

  /** El cliente se arrepintió: se saca el monto del QR y se anula la venta. */
  async function yaCobrada(ventaId: string) {
    const resultado = await darPorCobrada(ventaId);
    if (!resultado.ok) setError(resultado.error);
    setEsperando((e) => (e?.ventaId === ventaId ? null : e));
    router.refresh();
  }

  async function soltar(ventaId: string) {
    setEsperando(null);
    const resultado = await soltarCobroQr(ventaId);
    if (!resultado.ok) setError(resultado.error);
    router.refresh();
  }

  const rubros = busqueda.trim() ? [] : [...combosPorTipo.map((g) => g.tipo), ...filasRapidas.map((f) => f.rubro)];

  // En el celular estos envoltorios no existen (`contents`): así el buscador queda
  // pegado arriba en toda la venta, también mirando el carrito.
  const buscador = (
    <div className="contents escritorio:block">
      {/* Queda arriba al bajar: para buscar o cambiar de rubro no hay que volver (Agus, 01/01). */}
      <div className="barra-buscar sticky top-0 z-20 order-first -mx-5 px-5 pb-1 pt-4 escritorio:-top-2 escritorio:order-none escritorio:-mx-3 escritorio:pb-2 escritorio:pt-2 escritorio:px-3">
      {/* A la derecha, en el celular, va la × de la hoja. */}
      <div className="relative mr-14 escritorio:mr-0">
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-tinta-suave" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <input
        ref={campo}
        value={busqueda}
        autoFocus
        enterKeyHint="done"
        aria-label="Escaneá o buscá un producto"
        placeholder="Escaneá o escribí el producto"
        onChange={(e) => {
          setBusqueda(e.target.value);
          // En el celular se puede buscar mirando el carrito: los resultados están arriba.
          const hoja = raiz.current?.closest(".hoja-cuerpo");
          if (hoja && getComputedStyle(raiz.current!).display === "flex") hoja.scrollTop = 0;
        }}
        onKeyDown={alTeclear}
        className="h-12 w-full rounded-full border border-white bg-white/90 pl-11 pr-4 text-base outline-none focus:border-acento/40 focus:ring-2 focus:ring-acento/25 shadow-[inset_0_1px_0_#fff,0_4px_16px_rgb(40_8_20/0.12)]"
      />
      </div>
      {rubros.length > 1 && (
        <div className="-mx-5 mt-2 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] escritorio:mx-0 escritorio:flex-wrap escritorio:px-0">
          {rubros.map((rubro) => (
            <button
              key={rubro}
              type="button"
              data-sin-flecha
              tabIndex={-1}
              // El cursor no se va del buscador: el lector escribe ahí.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => raiz.current?.querySelector(`[data-rubro="${CSS.escape(rubro)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="shrink-0 rounded-full border border-white/80 bg-white/60 px-3 py-1.5 text-sm text-tinta transition-[transform,background-color] hover:bg-white active:scale-95"
            >
              {rubro.replace(/^Combos (de|para) (la )?/, "").replace(/^./, (l) => l.toUpperCase())}
            </button>
          ))}
        </div>
      )}
      </div>
      {/* Sólo en la compu: en el celular no hay flechas. */}
      <p className={"mt-1.5 hidden flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-tinta-suave " + (media ? "" : "escritorio:flex")}>
        {[
          ["↑ ↓ ← →", "elegir"],
          ["Enter", "agregar"],
          ["+ −", "cantidad"],
          ["Supr", "sacar"],
          ["F9", "ir a Cobrar"],
          ["F2", "volver a buscar"],
          ["Esc", "borrar"],
        ].map(([tecla, que]) => (
          <span key={tecla} className="whitespace-nowrap">
            <kbd className="rounded border border-linea bg-tarjeta px-1.5 py-0.5 font-sans text-[11px] font-semibold text-tinta">
              {tecla}
            </kbd>{" "}
            {que}
          </span>
        ))}
      </p>

      {/*
        Un código que no es de nadie. En vez de un error y nada más, acá se le
        asigna a un producto: el escaneo que falló es justo el momento en que
        se sabe qué código tiene esa cosa, con el envase en la mano.
      */}
      {eligiendo && (
        <div className="mt-2 rounded-xl border border-linea bg-tarjeta p-3 shadow-sm">
          <p className="text-sm font-semibold">¿Entero o suelto?</p>
          <div className="mt-2 grid gap-2">
            {[eligiendo.entero, ...eligiendo.sueltos].map((p) => (
              <Boton
                key={p.id}
                variante="secundario"
                tamano="grande"
                ancho
                onClick={() => {
                  meter(p);
                  setEligiendo(null);
                  campo.current?.focus();
                }}
              >
                {p.nombre}
                {p.precioVentaCentavos != null &&
                  ` · ${formatearCentavos(p.precioVentaCentavos)}`}
              </Boton>
            ))}
            <button
              type="button"
              onClick={() => setEligiendo(null)}
              className="text-sm text-tinta-suave"
            >
              Ninguno
            </button>
          </div>
        </div>
      )}

      {codigoHuerfano && (
        <div className="mt-2 rounded-xl border border-linea bg-tarjeta p-3 shadow-sm">
          <p className="font-mono text-[11px] tracking-tight text-tinta-suave">
            {codigoHuerfano}
          </p>

          {buscandoCodigo && (
            <p className="mt-1 text-sm text-tinta-suave">
              Buscando qué producto es…
            </p>
          )}

          {/* Lo encontró: una foto, un nombre y un botón. */}
          {!buscandoCodigo && candidato && (
            <>
              <div className="mt-1 flex items-center gap-3">
                {candidato.imagenUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={candidato.imagenUrl}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-lg bg-white object-contain p-1 ring-1 ring-linea"
                  />
                )}
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-snug">
                    {candidato.nombre}
                  </span>
                  <span className="block text-xs text-tinta-suave">
                    lo reconoció {candidato.fuente}
                  </span>
                </span>
              </div>

              {/*
                ESTO VA ANTES DEL ALTA, a propósito. Si el producto ya está en
                el catálogo sin su código, dar de alta otro parte el historial
                de costos en dos filas que después nadie desarma. Acá la opción
                de arriba es siempre pegarle el código al que ya existe.
              */}
              {parecidos.length > 0 && (
                <div className="mt-2.5 rounded-lg bg-papel-hondo p-2">
                  <p className="text-xs font-semibold">
                    Esto ya lo tenés cargado
                  </p>
                  <ul className="mt-1 space-y-1">
                    {parecidos.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          disabled={guardandoCodigo}
                          onClick={() => void adoptarPorId(p.id)}
                          className="flex w-full items-center gap-2 rounded-md bg-tarjeta px-2 py-1.5 text-left ring-1 ring-linea disabled:opacity-60"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {p.nombre}
                            </span>
                            <span className="block text-[11px] text-tinta-suave">
                              {p.porque}
                              {p.codigoBarras &&
                                " · ojo: ya tiene otro código y se lo cambiás"}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold text-marca">
                            Es este
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={() => void altaDelCandidato()}
                disabled={guardandoCodigo}
                className={`mt-2.5 w-full rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${
                  parecidos.length
                    ? "border border-linea bg-tarjeta text-tinta-suave"
                    : "bg-marca text-white"
                }`}
              >
                {guardandoCodigo
                  ? "Cargando…"
                  : parecidos.length
                    ? "No, es uno nuevo: cargalo"
                    : "Es este, cargalo"}
              </button>
              <p className="mt-1.5 text-center text-[11px] text-tinta-suave">
                Entra sin precio: lo escribís en el carrito.
              </p>
            </>
          )}

          {/* No lo encontró, o no es el que dice: se elige del catálogo. */}
          {esEmpleado && (
            <p className="mt-1 text-sm">
              Ese código no está cargado. Buscalo por nombre o cobralo escribiendo el
              precio, y avisale a Agustín para que lo cargue.
            </p>
          )}
          {!buscandoCodigo && !esEmpleado && (
            <div className="mt-2.5">
              <p className="text-xs text-tinta-suave">
                {candidato
                  ? "¿No es ese? Elegilo de tu catálogo:"
                  : "No lo encontré en ningún catálogo. ¿Cuál es?"}
              </p>
              <div className="mt-1.5">
                <SelectorNombre
                  queEs="producto"
                  valor=""
                  opciones={productos.map((p) => ({
                    id: p.id,
                    nombre: p.nombre,
                    detalle: p.marca ?? undefined,
                  }))}
                  permitirCrear={false}
                  placeholder="Buscalo por nombre"
                  etiquetaAria="Producto al que pertenece el código"
                  alCambiar={(_nombre, id) => {
                    const p = productos.find((x) => x.id === id);
                    if (p) void adoptarCodigo(p);
                  }}
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              olvidarCodigo();
              campo.current?.focus();
            }}
            className="mt-2 text-xs font-medium text-tinta-suave underline"
          >
            Dejarlo para después
          </button>
        </div>
      )}

      {combosSugeridos.length > 0 ||
      (sugerencias.length > 0 && !columnas) ||
      (aproximado && quisisteDecir) ? (
        <ul className="mt-1 overflow-hidden rounded-[1.35rem] border border-white/80 bg-tarjeta shadow-[0_3px_12px_rgb(40_8_20/0.09)]">
          {aproximado && quisisteDecir && (
            <li className="border-b border-linea px-3 py-1.5 text-xs text-tinta-suave">
              ¿Quisiste decir <span className="font-medium text-tinta">{quisisteDecir}</span>?
            </li>
          )}
          {combosSugeridos.map((c) => (
            <li key={`combo-${c.id}`}>
              <button
                type="button"
                onClick={() => meterCombo(c, true)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-papel-hondo"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-papel-hondo text-[10px] font-semibold uppercase text-tinta-suave">
                  Combo
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c.nombre}</span>
                  <span className="block line-clamp-2 text-xs leading-tight text-tinta-suave">
                    {c.items
                      .map((i) => {
                        const nombre = porId.get(i.productoId)?.nombre ?? "";
                        return i.cantidad > 1 ? `${i.cantidad} × ${nombre}` : nombre;
                      })
                      .join(" + ")}
                  </span>
                </span>
                <span className="cifra shrink-0 text-sm">
                  {formatearCentavos(c.precioCentavos)}
                </span>
              </button>
            </li>
          ))}
          {!columnas &&
            sugerencias.map((p, i) => (
              <Fragment key={p.id}>
                {(i === 0 || p.marca !== sugerencias[i - 1].marca) && hayVariasMarcas && (
                  <li className="bg-papel-hondo px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-tinta-suave">
                    {p.marca ?? "Otras"}
                  </li>
                )}
                <li>{filaSugerencia(p)}</li>
              </Fragment>
            ))}
        </ul>
      ) : null}
      {columnas && (
        <div className="mt-2 grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          {columnas.map((col) => (
            <ul
              key={col.titulo}
              className="h-fit overflow-hidden rounded-xl border border-linea bg-tarjeta"
            >
              <li className="bg-papel-hondo px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-tinta-suave">
                {col.titulo}
              </li>
              {col.productos.map((p) => (
                <li key={p.id}>{filaSugerencia(p)}</li>
              ))}
            </ul>
          ))}
        </div>
      )}
      {combosSugeridos.length > 0 || sugerencias.length > 0 ? null : busqueda.trim() ? null : (
        <div className="mt-1 space-y-4">
          {combosPorTipo.map(({ tipo, lista }) => (
            <FilaRapida key={tipo} titulo={tipo} combos>
              {lista.map((c) => (
                  <BotonCombo
                    key={`combo-${c.id}`}
                    nombre={c.nombre.replace(/^combo\s+/i, "")}
                    precio={c.precioCentavos}
                    fotos={c.items.flatMap((i) => {
                      const p = porId.get(i.productoId);
                      const f = p?.imagenUrl ?? p?.imagenOrigenUrl ?? p?.imagenRubroUrl;
                      return f ? [f] : [];
                    })}
                    trae={c.items
                      .map((i) => {
                        const p = porId.get(i.productoId);
                        const partido = p ? partirNombre(p.nombre, p.marca) : null;
                        const n = partido
                          ? [partido.nombre, partido.tamano].filter(Boolean).join(" ")
                          : "";
                        return i.cantidad > 1 ? `${i.cantidad} × ${n}` : n;
                      })
                      .join(" + ")}
                    ahorro={ahorroDelCombo(c, (id) => porId.get(id)?.precioVentaCentavos)}
                    alTocar={() => meterCombo(c)}
                  />
                ))}
            </FilaRapida>
          ))}
          {filasRapidas.map((fila) => (
            <FilaRapida key={fila.rubro} titulo={fila.rubro}>
              {agruparPorMarca(fila.productos).flatMap((g) =>
                g.productos.map((p) => (
                  <BotonRapido
                    key={p.id}
                    nombre={p.nombre}
                    marca={p.marca}
                    precio={p.precioVentaCentavos ?? 0}
                    imagen={p.imagenUrl ?? p.imagenOrigenUrl}
                    imagenRubro={p.imagenRubroUrl}
                    alTocar={() => meter(p)}
                  />
                )),
              )}
            </FilaRapida>
          ))}
          <p className="text-xs text-tinta-suave">
            El lector escribe acá solo: pasá el producto y entra al carrito. Si no
            está cargado, escribí el precio y se cobra como monto suelto.
          </p>
        </div>
      )}
    </div>
  );

  /*
   * El cliente va DEBAJO del buscador y no arriba: ponerlo primero haría que
   * cada venta empiece pidiendo un nombre que casi nunca hace falta, y eso
   * frena lo único que siempre importa, que es cobrar.
   */
  const fichaCliente = (
    <div className="rounded-xl border border-linea bg-tarjeta p-3">
      <p className="text-xs text-tinta-suave">A nombre de (opcional)</p>

      <div className="mt-2">
        <SelectorNombre
          valor={cliente}
          alCambiar={(nombre, id) => {
            setCliente(nombre);
            setClienteId(id);
          }}
          opciones={clientes}
          queEs="Cliente"
          placeholder="Nombre del cliente"
        />
      </div>

      {/* El teléfono sólo si es alguien nuevo: al que ya está cargado se le
          pide desde su ficha, y repetirlo acá invita a dejar dos distintos. */}
      {cliente.trim() && !clienteId && (
        <input
          value={telefono}
          inputMode="tel"
          placeholder="Teléfono (opcional)"
          aria-label="Teléfono del cliente"
          onChange={(e) => setTelefono(e.target.value)}
          className="cifra mt-2 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
        />
      )}

      <p className="mt-2 text-xs text-tinta-suave">
        Ponerle nombre NO lo fía: la venta se cobra igual. Sirve para saber
        quién compró qué.
      </p>
    </div>
  );

  const carrito =
    renglones.length === 0 ? (
      <p className="rounded-xl border border-dashed border-linea px-4 py-10 text-center text-sm text-tinta-suave">
        El carrito está vacío.
        <br />
        Pasá el primer producto por el lector.
      </p>
    ) : (
      /*
       * La lista tiene su propio scroll (D, 16/12): con muchos productos, el
       * total, el medio de pago y Cobrar quedaban abajo de todo y había que
       * bajar la lista entera para llegar. En el celular mide como mucho un
       * 40% de la pantalla; en la compu se lleva lo que sobra de la columna,
       * que ya no pasa del alto de la pantalla, así Cobrar siempre se ve.
       */
      <ul
        ref={listaCarrito}
        className="max-h-[40vh] min-h-0 divide-y divide-linea/70 overflow-y-auto overscroll-contain rounded-superficie border border-linea/70 bg-tarjeta shadow-[0_1px_2px_rgba(0,0,0,0.04)] escritorio:max-h-none escritorio:flex-initial escritorio:shrink"
      >
        {agrupado.combos.map(({ combo, veces, importeCentavos }) => (
          <li
            key={`combo-${combo.id}`}
            data-fila
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-pago/5 px-3 py-2"
          >
            <span className="min-w-0 flex-1 basis-40">
              <span className="block truncate text-[0.9375rem] font-medium leading-tight tracking-tight">
                {combo.nombre}
              </span>
              <span className="mt-0.5 block text-xs leading-tight text-tinta-suave">
                {combo.items.map((it) => (
                  <span key={it.productoId} className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate">
                      {it.cantidad} × {porId.get(it.productoId)?.nombre ?? "producto"}
                    </span>
                    <button
                      type="button"
                      aria-label={"Sumar una unidad suelta de " + (porId.get(it.productoId)?.nombre ?? "producto")}
                      title="Sumar uno suelto"
                      onClick={() => setRenglones((p) => sumarUnidad(p, it.productoId))}
                      className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full border border-linea px-1.5 text-[0.6875rem] font-semibold leading-none text-tinta-suave transition-colors hover:bg-papel-hondo hover:text-tinta"
                    >
                      +1
                    </button>
                  </span>
                ))}
              </span>
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              <Cantidad
                cantidad={veces}
                etiqueta={combo.nombre}
                menos={() => setRenglones((p) => cambiarCombo(p, combo, -1, () => null))}
                mas={() => meterCombo(combo)}
              />
              <span className="cifra w-20 shrink-0 text-right text-[0.9375rem] font-semibold tracking-tight">
                {formatearCentavos(importeCentavos)}
              </span>
              <button
                type="button"
                data-sacar
                aria-label={"Sacar " + combo.nombre}
                onClick={() => setRenglones((p) => cambiarCombo(p, combo, -veces, () => null))}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-base leading-none text-tinta-suave/60 transition-colors hover:bg-papel-hondo hover:text-tinta"
              >
                ×
              </button>
            </span>
          </li>
        ))}
        {agrupado.sueltas.map(({ indice: i, cantidad, importeCentavos, etiqueta }) => {
          const renglon = renglones[i];
          return (
            <li
              key={llaveDe(renglon)}
              data-fila
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2"
            >
              <span className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
                <span className="shrink-0 [&>*]:h-9 [&>*]:w-9">
                  <Miniatura
                    producto={{ nombre: renglon.descripcion, imagenUrl: renglon.imagenUrl }}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <NombreProducto
                    nombre={renglon.descripcion}
                    marca={renglon.marca}
                    enLinea
                  />
                  {/* Un renglón al que se le está escribiendo el precio sigue
                      mostrando el campo: si se cambiara por el texto apenas
                      vale algo, el primer dígito cerraba el campo y "800"
                      había que tipearlo de a una cifra. */}
                  {renglon.precioUnitarioCentavos > 0 && !(llaveDe(renglon) in precios) ? (
                    <button
                      type="button"
                      aria-label={"Cambiar el precio de " + renglon.descripcion}
                      title="Cambiar el precio sólo en esta venta"
                      onClick={() =>
                        setPrecios((previo) => ({
                          ...previo,
                          [llaveDe(renglon)]: String(renglon.precioUnitarioCentavos / 100),
                        }))
                      }
                      className="group flex items-center gap-1 text-left text-xs leading-tight text-tinta-suave transition-colors hover:text-tinta"
                    >
                      <span className="cifra">{formatearCentavos(renglon.precioUnitarioCentavos)}</span>
                      <span>c/u</span>
                      <svg
                        aria-hidden
                        viewBox="0 0 16 16"
                        className="h-3 w-3 opacity-40 transition-opacity group-hover:opacity-80"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M11.5 2.5l2 2L5 13H3v-2z" />
                      </svg>
                      {etiqueta && <span className="ml-1 text-pago">{etiqueta}</span>}
                    </button>
                  ) : (
                    <input
                      value={precios[llaveDe(renglon)] ?? ""}
                      inputMode="decimal"
                      autoFocus
                      placeholder="precio"
                      data-suelta
                      aria-label={"Precio de " + renglon.descripcion}
                      onChange={(e) => ponerPrecio(renglon, e.target.value)}
                      className="cifra mt-0.5 w-24 rounded-lg border border-deuda bg-white px-2 py-0.5 text-xs"
                    />
                  )}
                </span>
              </span>

              {/* Cantidad, importe y sacar van juntos: si el renglón se parte,
                  bajan los tres a la derecha y no queda el precio suelto. */}
              <span className="ml-auto flex shrink-0 items-center gap-1.5">
                <Cantidad
                  cantidad={cantidad}
                  etiqueta={renglon.descripcion}
                  menos={() => setRenglones((p) => cambiarCantidad(p, i, renglon.cantidad - 1))}
                  mas={() => setRenglones((p) => cambiarCantidad(p, i, renglon.cantidad + 1))}
                />
                <span className="cifra w-20 shrink-0 text-right text-[0.9375rem] font-semibold tracking-tight">
                  {formatearCentavos(importeCentavos)}
                </span>
                <button
                  type="button"
                  data-sacar
                  aria-label={"Sacar " + renglon.descripcion}
                  onClick={() =>
                    setRenglones((p) => cambiarCantidad(p, i, renglon.cantidad - cantidad))
                  }
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-base leading-none text-tinta-suave/60 transition-colors hover:bg-papel-hondo hover:text-tinta"
                >
                  ×
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    );

  return (
    /*
     * Dos columnas: a la izquierda lo que se BUSCA, a la derecha lo que se
     * ACUMULA. En una sola columna el carrito empujaba el buscador fuera de la
     * pantalla justo en la venta larga, que es la única donde el carrito sirve.
     * En el celular se apilan, con el buscador arriba porque es donde está la
     * mano.
     */
    /*
     * `grid-cols-1` y `min-w-0` explícitos: sin ellos, en el celular la
     * columna se estiraba al ancho del renglón más largo del carrito y la hoja
     * entera se corría de costado.
     */
    /*
     * En la compu Vender ocupa la pantalla entera: la izquierda (buscar y lo
     * más vendido) se lleva lo que sobra y el carrito queda a la derecha con
     * ancho fijo y pegado arriba, siempre a la vista mientras se toca.
     */
    <div
      ref={raiz}
      className={
        "flex flex-col gap-3 escritorio:grid escritorio:gap-4 " +
        (media
          ? "media-caja escritorio:grid-cols-[minmax(0,1fr)_minmax(19rem,46%)]"
          : "escritorio:grid-cols-[minmax(0,1fr)_32rem] escritorio:gap-8")
      }
    >
      {/*
        Una venta esperando un cobro y nada más en curso: eso es lo único que
        hay que mirar, así que va arriba de todo y a lo ancho, no abajo de un
        carrito vacío.
      */}
      {esperando && renglones.length === 0 && (
        <div className="min-w-0 escritorio:col-span-2">
          <EsperaDeCobro
            espera={esperando}
            alias={sucursalConQr?.alias ?? null}
            compacta={false}
            onCancelar={() => soltar(esperando.ventaId)}
            onSeguirEsperando={() =>
              setEsperando((e) => (e ? { ...e, cansada: false } : e))
            }
            onListo={() => setEsperando(null)}
            onYaCobrada={() => yaCobrada(esperando.ventaId)}
          />
        </div>
      )}

      <div data-zona="buscar" className="contents min-w-0 space-y-3 escritorio:block">
        {buscador}
        {PEDIR_CLIENTE && fichaCliente}
      </div>

      <div data-zona="cobro" className="flex min-w-0 flex-col gap-3 escritorio:sticky escritorio:top-0 escritorio:max-h-[calc(100dvh-7.25rem)] escritorio:self-start">
        {carrito}

        {renglones.length > 0 && (
          <>
            {renglones.length > 0 && (
              <div className="flex items-center justify-end gap-2 px-1 text-sm">
                {conDescuento ? (
                  <>
                    <span className="text-tinta-suave">Descuento $</span>
                    <input
                      value={descuentoTexto}
                      inputMode="decimal"
                      autoFocus
                      placeholder="0"
                      data-suelta
                      aria-label="Descuento a toda la venta"
                      onChange={(e) => setDescuentoTexto(e.target.value)}
                      className="cifra w-24 rounded-lg border border-linea bg-white px-2 py-1 text-right"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setDescuentoTexto("");
                        setConDescuento(false);
                      }}
                      className="text-xs text-tinta-suave underline"
                    >
                      sacar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConDescuento(true)}
                    className="text-xs text-tinta-suave underline"
                  >
                    + Descuento
                  </button>
                )}
              </div>
            )}
            {descuentoPedido > 0 && descuento === 0 && (
              <p className="px-1 text-right text-xs text-deuda">
                El descuento tiene que ser menor que el total.
              </p>
            )}

            <div className="rounded-xl bg-papel-hondo px-4 py-3">
              {descuento > 0 && (
                <p className="cifra text-right text-xs text-tinta-suave">
                  <span className="line-through">{formatearCentavos(totalDeLista)}</span>{" "}
                  − {formatearCentavos(descuento)} de descuento
                </p>
              )}
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-tinta-suave">
                  {unidades === 1 ? "1 producto" : `${unidades} productos`}
                </span>
                <span className="cifra text-3xl font-medium text-pago">
                  {formatearCentavos(total)}
                </span>
              </div>
              {recargo > 0 && (
                <p className="cifra text-right text-xs text-tinta-suave">
                  {formatearCentavos(sinRecargo)} + {formatearCentavos(recargo)} de posnet
                </p>
              )}
              {!esEmpleado && ganancia.centavos > 0 && (
                <p className="mt-1 text-right text-xs text-tinta-suave">
                  deja{" "}
                  <span className="cifra">
                    {formatearCentavos(ganancia.centavos)}
                  </span>
                  {/* Con un renglón sin costo, lo que se puede calcular es
                      MENOS que lo real: decirlo evita leerlo como el final. */}
                  {!ganancia.completa && " (de lo que tiene costo cargado)"}
                </p>
              )}
            </div>

            <RepartoDePago
              montos={montos}
              alCambiar={(nuevos) => {
                setMontos(nuevos);
                setPosnet(false);
                // Un solo medio elegido abajo manda también el precio de arriba:
                // Mercado Pago o Banco es precio de transferencia, efectivo es
                // precio de efectivo. Con dos medios no se toca (es una mezcla).
                const usados = mediosUsados(nuevos);
                const soloOtro = usados.length === 1 && usados[0] !== "efectivo";
                const soloEfectivo = usados.length === 0;
                if (soloOtro && !conTarjeta) cambiarFormaDePago(true);
                if (soloEfectivo && conTarjeta) cambiarFormaDePago(false);
              }}
              totalCentavos={total}
              conVuelto
              medios={MEDIOS_DEL_MOSTRADOR}
              posnet={{ activo: posnet, detalle: "+5%", elegir: elegirPosnet }}
              conLogos
            />
          </>
        )}

        {error && (
          <p className="rounded-lg bg-deuda-tenue px-3 py-2 text-sm text-deuda">
            {error}
          </p>
        )}

        {/*
          Una venta esperando y otra en curso: la espera se achica a una franja
          arriba y sigue revisando sola. Esperar no frena la cola.
        */}
        {esperando && renglones.length > 0 && (
          <EsperaDeCobro
            espera={esperando}
            alias={sucursalConQr?.alias ?? null}
            compacta
            onCancelar={() => soltar(esperando.ventaId)}
            onSeguirEsperando={() =>
              setEsperando((e) => (e ? { ...e, cansada: false } : e))
            }
            onListo={() => setEsperando(null)}
            onYaCobrada={() => yaCobrada(esperando.ventaId)}
          />
        )}

        {esperando && renglones.length === 0 ? null : (
          <div ref={zonaCobrar} data-cobrar-zona className="space-y-3">
            <Boton
              data-cobrar
              tamano="grande"
              ancho
              onClick={cobrar}
              cargando={guardando}
              disabled={renglones.length === 0}
            >
              {guardando
                ? "Cobrando…"
                : total > 0
                  ? `Cobrar ${formatearCentavos(total)}`
                  : "Cobrar"}
            </Boton>

            {/*
              QR y transferencia sólo aparecen si ESTA sucursal está conectada
              a Mercado Pago. Un botón que lleva a "no está conectado" es peor
              que no tenerlo: se aprieta con el cliente esperando. Van lado a
              lado y por debajo del principal: son la otra forma de cobrar, no
              la primera.
            */}
            {sucursalConQr && !posnet && (
              <div className="grid grid-cols-2 gap-2">
                <Boton
                  variante="secundario"
                  tamano="grande"
                  icono={<IconoQr />}
                  onClick={cobrarQr}
                  // Poner otro monto en el QR le borraría el cobro a la otra caja.
                  disabled={guardando || qrOcupado || renglones.length === 0}
                >
                  {qrOcupado ? "QR en uso" : "QR"}
                </Boton>
                <Boton
                  variante="secundario"
                  tamano="grande"
                  icono={<IconoTransferencia />}
                  onClick={cobrarTransferencia}
                  disabled={guardando || renglones.length === 0}
                >
                  Transferencia
                </Boton>
              </div>
            )}
          </div>
        )}
      </div>

      {hayRenglones && !cobrarALaVista && (
        <div className="sticky bottom-0 z-10 -mx-1 escritorio:hidden">
          <button
            type="button"
            onClick={irACobrar}
            className="flex min-h-control-g w-full items-center justify-between gap-3 rounded-full bg-acento py-1.5 pl-5 pr-2 text-white shadow-lg"
          >
            <span className="text-sm">
              {unidades === 1 ? "1 producto" : `${unidades} productos`}
            </span>
            <span className="flex items-center gap-2">
              <span className="cifra text-lg font-semibold">
                {formatearCentavos(total)}
              </span>
              <span className="flex items-center gap-1 rounded-full bg-white/20 px-3 py-1.5 text-sm font-medium">
                Cobrar
                <svg
                  viewBox="0 0 16 16"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />
                </svg>
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
