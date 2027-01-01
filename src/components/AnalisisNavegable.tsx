"use client";

import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Miniatura } from "@/components/FotosVenta";
import Hoja from "@/components/Hoja";
import TablaProductosVendidos from "@/components/TablaProductosVendidos";
import Campo from "@/components/ui/Campo";
import type { Demanda, Dormido, ProductoVendido, RubroVendido } from "@/lib/analisis";
import { completarProducto, ordenarProductos, type Orden, type ProductoCompleto } from "@/lib/analisis-lista";
import { porcentajeArribaDelCosto } from "@/lib/analisis-cuentas";
import { normalizarNombre } from "@/lib/nombres";
import { formatearCentavos } from "@/lib/plata";

/**
 * El cuerpo de Análisis (Agus, 01/01: «más lindo, desarrollado y navegable»).
 * Eran seis tablas una abajo de la otra, que en el celular se cortaban de
 * costado. Ahora se mira UNA pregunta por vez, y todo se toca: un rubro lleva a
 * sus productos y un producto abre su ficha.
 */

export type DeStock = { imagen: string | null; imagenRubro: string | null; hay: number | null };

const PARTES = [
  ["productos", "Productos"],
  ["rubros", "Rubros"],
  ["reponer", "Reponer"],
  ["dormida", "Sin vender"],
  ["horas", "Horarios"],
  ["caja", "Caja"],
] as const;
type Parte = (typeof PARTES)[number][0];

const ORDENES: [Orden, string][] = [
  ["vendido", "Más vendido"],
  ["ganancia", "Más ganancia"],
  ["unidades", "Más unidades"],
  ["menosMargen", "Dejan poco"],
  ["termina", "Se terminan"],
  ["suben", "Suben"],
  ["bajan", "Bajan"],
];

const POR_TANDA = 25;
const alPeso = (c: number) => formatearCentavos(Math.round(c / 100) * 100);
const dias = (n: number) => (n > 60 ? "+60 días" : n < 10 ? `${n.toFixed(1).replace(".", ",")} días` : `${Math.round(n)} días`);
const unidades = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} u.`;

/* La parte abierta sobrevive al cambio de período, que vuelve a cargar la página. */
const CLAVE = "kiosco:analisis-parte";
function escuchar(avisar: () => void) {
  window.addEventListener(CLAVE, avisar);
  return () => window.removeEventListener(CLAVE, avisar);
}
function leerParte(): Parte {
  const guardada = sessionStorage.getItem(CLAVE);
  return PARTES.find(([p]) => p === guardada)?.[0] ?? "productos";
}

const chip = (activo: boolean) =>
  "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs transition-colors " +
  (activo ? "border-tinta bg-tinta font-medium text-white" : "border-linea bg-tarjeta text-tinta");

/** Una fila de chips que se corre de costado: envuelta ocupaba media pantalla. */
function Corredera({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={etiqueta} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
      {children}
    </div>
  );
}

function Bloque({ titulo, ayuda, children }: { titulo: string; ayuda?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden px-4 pb-3 pt-4">
      <h2 className="font-display text-lg leading-tight">{titulo}</h2>
      {ayuda && <p className="mt-0.5 text-xs text-tinta-suave">{ayuda}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-tinta-suave">{children}</p>;
}

function VerMas({ faltan, alTocar }: { faltan: number; alTocar: () => void }) {
  if (faltan <= 0) return null;
  return (
    <button type="button" onClick={alTocar} className="mt-2 min-h-control-m w-full rounded-full border border-linea text-sm font-medium">
      Ver {Math.min(faltan, POR_TANDA)} más
    </button>
  );
}

/** Foto, nombre y a la derecha el número que importa. Todo el renglón se toca. */
function Renglon({
  nombre,
  foto,
  puesto,
  abajo,
  valor,
  valorAbajo,
  tono = "",
  parte,
  alTocar,
}: {
  nombre: string;
  foto?: DeStock;
  puesto?: number;
  abajo: ReactNode;
  valor: ReactNode;
  valorAbajo?: ReactNode;
  tono?: string;
  /** 0 a 1: cuánto ocupa al lado del más grande */
  parte?: number;
  alTocar: () => void;
}) {
  return (
    <li className="break-inside-avoid">
      <button type="button" onClick={alTocar} className="flex w-full items-center gap-3 py-2.5 text-left active:bg-papel-hondo/60">
        {puesto != null && <span className="cifra w-5 shrink-0 text-right text-xs text-tinta-suave">{puesto}</span>}
        {foto && <Miniatura item={{ descripcion: nombre, imagen: foto.imagen, imagenRubro: foto.imagenRubro }} tamano="h-11 w-11" />}
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium leading-snug">{nombre}</span>
          <span className="block truncate text-xs text-tinta-suave">{abajo}</span>
          {parte != null && (
            <span aria-hidden className="mt-1.5 block h-1 rounded-full bg-papel-hondo">
              <span className="block h-full rounded-full bg-tinta/60" style={{ width: `${Math.min(100, Math.max(1.5, parte * 100))}%` }} />
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className={"cifra block text-sm font-semibold " + tono}>{valor}</span>
          {valorAbajo && <span className="cifra block text-xs text-tinta-suave">{valorAbajo}</span>}
        </span>
      </button>
    </li>
  );
}

const SEMANAS = ["hace 4", "hace 3", "la pasada", "ésta"];
function Semanas({ semanas, grande = false }: { semanas: number[]; grande?: boolean }) {
  const max = Math.max(1, ...semanas);
  const alto = grande ? 90 : 22;
  return (
    <span className={"flex items-end " + (grande ? "gap-3" : "gap-1")} role="img" aria-label={`Últimas 4 semanas: ${semanas.join(", ")}`}>
      {semanas.map((n, i) => (
        <span key={i} className={"flex flex-col items-center " + (grande ? "flex-1" : "")}>
          {grande && <span className="cifra text-sm font-semibold">{n}</span>}
          <span
            className={"block rounded-t-[3px] " + (i === 3 ? "bg-acento " : "bg-tinta/55 ") + (grande ? "mt-1 w-full" : "w-2.5")}
            style={{ height: Math.max(2, (n / max) * alto) }}
          />
          {grande && <span className="mt-1 text-[0.7rem] text-tinta-suave">{SEMANAS[i]}</span>}
        </span>
      ))}
    </span>
  );
}

function Dato({ etiqueta, valor, pie, tono = "" }: { etiqueta: string; valor: ReactNode; pie?: ReactNode; tono?: string }) {
  return (
    <div className="rounded-superficie bg-papel-hondo/60 px-3 py-2.5">
      <p className="text-xs text-tinta-suave">{etiqueta}</p>
      <p className={"cifra text-xl font-bold leading-tight tracking-tight " + tono}>{valor}</p>
      {pie && <p className="mt-0.5 text-[0.7rem] leading-tight text-tinta-suave">{pie}</p>}
    </div>
  );
}

type Elegido = { productoId: string | null; clave: string; nombre: string };

export default function AnalisisNavegable({
  productos,
  rubros,
  dormidos,
  ritmo,
  deStock,
  diasDelRango,
  titulo,
  horas,
  caja,
}: {
  productos: ProductoVendido[];
  rubros: RubroVendido[];
  dormidos: Dormido[];
  ritmo: Demanda[];
  /** foto y stock de cada producto del catálogo, por id */
  deStock: Record<string, DeStock>;
  diasDelRango: number;
  /** el período, para los subtítulos */
  titulo: string;
  horas: ReactNode;
  caja: ReactNode;
}) {
  const parte = useSyncExternalStore(escuchar, leerParte, () => "productos" as Parte);
  const inicio = useRef<HTMLDivElement>(null);
  const [orden, setOrden] = useState<Orden>("vendido");
  const [rubro, setRubro] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [cuantos, setCuantos] = useState(POR_TANDA);
  const [elegido, setElegido] = useState<Elegido | null>(null);

  function irA(p: Parte) {
    sessionStorage.setItem(CLAVE, p);
    window.dispatchEvent(new Event(CLAVE));
    setCuantos(POR_TANDA);
    // Si venías de abajo de una lista larga, la nueva arranca desde arriba.
    const nodo = inicio.current;
    if (nodo && nodo.getBoundingClientRect().top < 0) nodo.scrollIntoView();
  }

  const completos = useMemo(() => productos.map((p) => completarProducto(p, diasDelRango)), [productos, diasDelRango]);
  const visibles = useMemo(() => {
    const q = normalizarNombre(busqueda);
    return ordenarProductos(
      completos.filter((p) => (!rubro || p.rubro === rubro) && (!q || normalizarNombre(p.nombre).includes(q))),
      orden,
    );
  }, [completos, rubro, busqueda, orden]);

  const totalVendido = rubros.reduce((t, r) => t + r.vendidoCentavos, 0);
  const sinFoto: DeStock = { imagen: null, imagenRubro: null, hay: null };
  const stockDe = (id: string | null) => (id ? deStock[id] : undefined) ?? sinFoto;
  const mayor = (valor: (p: ProductoCompleto) => number) => Math.max(1, ...visibles.map(valor));
  const topeVendido = mayor((p) => p.vendidoCentavos);
  const topeGanancia = mayor((p) => p.gananciaCentavos ?? 0);
  const topeUnidades = mayor((p) => p.unidades);

  /** El número de la derecha es el del orden elegido. */
  function lado(p: ProductoCompleto): Pick<Parameters<typeof Renglon>[0], "valor" | "valorAbajo" | "tono" | "parte"> {
    const sobreCosto = p.pct != null ? `${Math.round(p.pct)}% s/ costo` : "sin costo";
    switch (orden) {
      case "ganancia":
        return { valor: alPeso(p.gananciaCentavos!), valorAbajo: sobreCosto, tono: p.gananciaCentavos! < 0 ? "text-deuda" : "text-pago", parte: p.gananciaCentavos! / topeGanancia };
      case "unidades":
        return { valor: unidades(p.unidades), valorAbajo: alPeso(p.vendidoCentavos), parte: p.unidades / topeUnidades };
      case "menosMargen":
        return { valor: `${Math.round(p.pct!)}%`, valorAbajo: "arriba del costo", tono: p.pct! < 15 ? "text-deuda" : "" };
      case "termina":
        return { valor: p.hay! <= 0 ? "No hay" : dias(p.dura!), valorAbajo: p.hay! > 0 ? `quedan ${unidades(p.hay!)}` : undefined, tono: p.dura! < 2 ? "text-deuda" : "" };
      case "suben":
      case "bajan":
        return {
          valor: `${p.tendencia! > 0 ? "▲" : "▼"} ${Math.abs(Math.round(p.tendencia! * 100))}%`,
          valorAbajo: `${p.unidadesAntes} → ${p.unidades}`,
          tono: p.tendencia! > 0 ? "text-pago" : "text-deuda",
        };
      default:
        return { valor: alPeso(p.vendidoCentavos), valorAbajo: unidades(p.unidades), parte: p.vendidoCentavos / topeVendido };
    }
  }

  const parado = dormidos.reduce((t, d) => t + (d.paradaCentavos ?? 0), 0);
  const sinCosto = dormidos.filter((d) => d.paradaCentavos == null).length;
  const aReponer = ritmo.slice(0, 60);

  return (
    // El alto mínimo es para que pasar a una parte corta no haga saltar la página.
    <div ref={inicio} className="min-h-[calc(100dvh-4rem)] scroll-mt-16 space-y-3 escritorio:min-h-0">
      <nav
        aria-label="Partes del análisis"
        className="vidrio sticky top-16 z-30 flex gap-0.5 overflow-x-auto rounded-full! p-1 [scrollbar-width:none] escritorio:top-2 escritorio:w-fit"
      >
        {PARTES.map(([p, nombre]) => (
          <button
            key={p}
            type="button"
            aria-pressed={parte === p}
            onClick={(e) => {
              irA(p);
              e.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
            }}
            className={"min-h-control-c shrink-0 rounded-full px-3.5 text-sm transition-colors " + (parte === p ? "bg-white font-medium text-tinta shadow-sm" : "text-tinta/80")}
          >
            {nombre}
          </button>
        ))}
      </nav>

      {parte === "productos" && (
        <Bloque titulo={rubro ?? "Lo que se vendió"} ayuda={`${titulo} · ${visibles.length} ${visibles.length === 1 ? "producto" : "productos"}`}>
          <div className="sm:hidden">
            <div className="space-y-2.5">
              <Campo tamano="medio" type="search" placeholder="Buscar producto…" aria-label="Buscar producto" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setCuantos(POR_TANDA); }} />
              <Corredera etiqueta="Ordenar">
                {ORDENES.map(([o, nombre]) => (
                  <button key={o} type="button" aria-pressed={orden === o} className={chip(orden === o)} onClick={() => { setOrden(o); setCuantos(POR_TANDA); }}>
                    {nombre}
                  </button>
                ))}
              </Corredera>
              <Corredera etiqueta="Filtrar por rubro">
                {[null, ...rubros.map((r) => r.rubro)].map((r) => (
                  <button key={r ?? "todos"} type="button" aria-pressed={rubro === r} className={chip(rubro === r)} onClick={() => { setRubro(rubro === r ? null : r); setCuantos(POR_TANDA); }}>
                    {r ?? "Todos los rubros"}
                  </button>
                ))}
              </Corredera>
            </div>
            {visibles.length === 0 ? (
              <Vacio>No hay productos para mostrar así.</Vacio>
            ) : (
              <ol className="mt-2 divide-y divide-linea/70">
                {visibles.slice(0, cuantos).map((p, n) => (
                  <Renglon key={p.clave} puesto={n + 1} nombre={p.nombre} foto={stockDe(p.productoId)} abajo={p.rubro} {...lado(p)} alTocar={() => setElegido(p)} />
                ))}
              </ol>
            )}
            <VerMas faltan={visibles.length - cuantos} alTocar={() => setCuantos((c) => c + POR_TANDA)} />
          </div>
          {/* En la compu entra la planilla entera, con todas las columnas a la vista. */}
          <div className="hidden sm:block">
            <TablaProductosVendidos key={rubro ?? ""} rubroInicial={rubro} productos={productos} diasDelRango={diasDelRango} alElegir={setElegido} />
          </div>
        </Bloque>
      )}

      {parte === "rubros" && (
        <Bloque titulo="Qué rubros mueven la plata" ayuda={`${titulo} · tocá uno para ver sus productos`}>
          {rubros.length === 0 ? (
            <Vacio>No se vendió nada con detalle de productos en este período.</Vacio>
          ) : (
            <ol className="divide-y divide-linea/70 lg:columns-2 lg:gap-10">
              {rubros.map((r) => {
                const p = porcentajeArribaDelCosto(r.gananciaCentavos, r.costoCentavos);
                const peso = totalVendido > 0 ? r.vendidoCentavos / totalVendido : 0;
                return (
                  <Renglon
                    key={r.rubro}
                    nombre={r.rubro}
                    abajo={`${unidades(r.unidades)} · ${peso < 0.01 ? "menos del 1" : Math.round(peso * 100)}% de lo vendido`}
                    valor={alPeso(r.vendidoCentavos)}
                    valorAbajo={
                      r.gananciaCentavos != null ? (
                        <span className={r.gananciaCentavos < 0 ? "text-deuda" : "text-pago"}>
                          deja {alPeso(r.gananciaCentavos)}
                          {p != null && ` · ${Math.round(p)}%`}
                        </span>
                      ) : (
                        "sin costo cargado"
                      )
                    }
                    parte={r.vendidoCentavos / Math.max(1, rubros[0].vendidoCentavos)}
                    alTocar={() => {
                      setRubro(r.rubro);
                      setBusqueda("");
                      irA("productos");
                    }}
                  />
                );
              })}
            </ol>
          )}
        </Bloque>
      )}

      {parte === "reponer" && (
        <Bloque titulo="A qué ritmo sale" ayuda="Promedio de las últimas 4 semanas, sin importar el período de arriba. La barrita roja es esta semana.">
          {aReponer.length === 0 ? (
            <Vacio>Todavía no hay ventas en las últimas cuatro semanas.</Vacio>
          ) : (
            <ol className="divide-y divide-linea/70 lg:columns-2 lg:gap-10">
              {aReponer.slice(0, cuantos).map((d) => {
                const s = stockDe(d.productoId);
                return (
                  <Renglon
                    key={d.productoId}
                    nombre={d.nombre}
                    foto={s}
                    abajo={
                      <>
                        {d.diasConVenta < 4 ? "pocos datos" : `${d.porSemana >= 10 ? Math.round(d.porSemana) : d.porSemana.toFixed(1).replace(".", ",")} por semana`}
                        {" · "}
                        {s.hay == null ? "stock sin contar" : s.hay < 0 ? <span className="text-deuda">falta un conteo</span> : `quedan ${unidades(s.hay)}`}
                      </>
                    }
                    valor={<Semanas semanas={d.semanas} />}
                    alTocar={() => setElegido({ productoId: d.productoId, clave: d.productoId, nombre: d.nombre })}
                  />
                );
              })}
            </ol>
          )}
          <VerMas faltan={aReponer.length - cuantos} alTocar={() => setCuantos((c) => c + POR_TANDA)} />
        </Bloque>
      )}

      {parte === "dormida" && (
        <Bloque
          titulo={`${alPeso(parado)} sin moverse`}
          ayuda={`${dormidos.length} productos con stock y sin vender en 14 días${sinCosto ? ` · ${sinCosto} sin costo no suman` : ""}`}
        >
          {dormidos.length === 0 ? (
            <Vacio>Nada parado: todo lo que hay se vendió en los últimos 14 días.</Vacio>
          ) : (
            <ol className="divide-y divide-linea/70 lg:columns-2 lg:gap-10">
              {dormidos.slice(0, cuantos).map((d) => (
                <Renglon
                  key={d.id}
                  nombre={d.nombre}
                  foto={stockDe(d.id)}
                  abajo={d.rubro}
                  valor={d.paradaCentavos != null ? alPeso(d.paradaCentavos) : "—"}
                  valorAbajo={d.costoCentavos != null ? `${unidades(d.hay)} × ${alPeso(d.costoCentavos)}` : `${unidades(d.hay)} sin costo`}
                  parte={d.paradaCentavos != null ? d.paradaCentavos / Math.max(1, dormidos[0].paradaCentavos ?? 1) : undefined}
                  alTocar={() => setElegido({ productoId: d.id, clave: d.id, nombre: d.nombre })}
                />
              ))}
            </ol>
          )}
          <VerMas faltan={dormidos.length - cuantos} alTocar={() => setCuantos((c) => c + POR_TANDA)} />
        </Bloque>
      )}

      {parte === "horas" && (
        <Bloque titulo="Cuándo viene la gente" ayuda={titulo}>
          {horas}
        </Bloque>
      )}

      {parte === "caja" && (
        <Bloque titulo="Lo que entró y salió cada día">{caja}</Bloque>
      )}

      <Hoja abierta={elegido !== null} titulo={elegido?.nombre ?? ""} onCerrar={() => setElegido(null)}>
        {elegido && (
          <Ficha
            elegido={elegido}
            vendido={completos.find((p) => p.clave === elegido.clave)}
            puesto={productos.findIndex((p) => p.clave === elegido.clave) + 1}
            totalVendido={totalVendido}
            ritmo={ritmo.find((d) => d.productoId === elegido.productoId)}
            stock={stockDe(elegido.productoId)}
            titulo={titulo}
          />
        )}
      </Hoja>
    </div>
  );
}

/** Todo lo que se sabe de un producto, sin salir de la lista. */
function Ficha({
  elegido,
  vendido: p,
  puesto,
  totalVendido,
  ritmo,
  stock,
  titulo,
}: {
  elegido: Elegido;
  vendido?: ProductoCompleto;
  puesto: number;
  totalVendido: number;
  ritmo?: Demanda;
  stock: DeStock;
  titulo: string;
}) {
  const peso = p && totalVendido > 0 ? (p.vendidoCentavos / totalVendido) * 100 : 0;
  return (
    <div className="space-y-4 pb-2">
      <div className="flex items-center gap-4">
        <Miniatura item={{ descripcion: elegido.nombre, imagen: stock.imagen, imagenRubro: stock.imagenRubro }} tamano="h-24 w-24" />
        <div className="min-w-0">
          <p className="text-xs text-tinta-suave">{titulo}</p>
          <p className="cifra text-3xl font-bold leading-tight tracking-tight">{p ? alPeso(p.vendidoCentavos) : "Sin ventas"}</p>
          {p && (
            <p className="text-xs text-tinta-suave">
              Puesto {puesto} · {peso < 1 ? "menos del 1" : Math.round(peso)}% de lo vendido
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {p && (
          <>
            <Dato
              etiqueta="Vendidas"
              valor={p.unidades}
              pie={
                p.unidadesAntes == null ? undefined : p.tendencia == null ? "antes, ninguna" : `${p.tendencia > 0 ? "▲" : p.tendencia < 0 ? "▼" : "igual,"} ${Math.abs(Math.round(p.tendencia * 100))}% · antes ${p.unidadesAntes}`
              }
            />
            <Dato
              etiqueta="Ganancia"
              valor={p.gananciaCentavos != null ? alPeso(p.gananciaCentavos) : "—"}
              tono={p.gananciaCentavos == null ? "" : p.gananciaCentavos < 0 ? "text-deuda" : "text-pago"}
              pie={
                p.gananciaCentavos == null
                  ? "falta el costo"
                  : p.unidadesConCosto < p.unidades
                    ? `sobre ${p.unidadesConCosto} con costo`
                    : p.pct != null
                      ? `${Math.round(p.pct)}% arriba del costo`
                      : undefined
              }
            />
            <Dato etiqueta="Deja cada una" valor={p.porUnidad != null ? alPeso(p.porUnidad) : "—"} pie="lo que queda después del costo" />
          </>
        )}
        <Dato
          etiqueta="Quedan"
          valor={stock.hay ?? "—"}
          tono={stock.hay != null && stock.hay <= 0 ? "text-deuda" : ""}
          pie={stock.hay == null ? "nunca se contó" : stock.hay < 0 ? "falta un conteo" : p?.dura != null ? `alcanza para ${dias(p.dura)}` : undefined}
        />
      </div>

      {ritmo && (
        <div>
          <p className="mb-2 text-sm font-medium">Unidades por semana</p>
          <Semanas semanas={ritmo.semanas} grande />
        </div>
      )}
    </div>
  );
}
