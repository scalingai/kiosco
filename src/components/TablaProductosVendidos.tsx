"use client";

import { useMemo, useState } from "react";
import Campo from "@/components/ui/Campo";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import type { ProductoVendido } from "@/lib/analisis";
import {
  gananciaPorUnidad,
  porcentajeArribaDelCosto,
} from "@/lib/analisis-cuentas";
import { normalizarNombre } from "@/lib/nombres";
import { formatearCentavos } from "@/lib/plata";

type Fila = ProductoVendido & {
  pct: number | null;
  porUnidad: number | null;
  /** días de stock al ritmo del período; null = no se sabe */
  dura: number | null;
  tendencia: number | null;
};

function Tendencia({ ahora, antes }: { ahora: number; antes: number | null }) {
  if (antes == null) return <Nada />;
  if (antes === 0) return <span className="text-pago">nuevo</span>;
  const p = Math.round(((ahora - antes) / antes) * 100);
  if (p === 0) return <span className="text-tinta-suave">igual</span>;
  return (
    <span className={p > 0 ? "text-pago" : "text-deuda"}>
      {p > 0 ? "▲" : "▼"} {Math.abs(p)}%
    </span>
  );
}

const pct = (n: number) => `${Math.round(n)}%`;

/**
 * «Lo más vendido»: todos los productos, ordenables tocando el encabezado,
 * con filtro por rubro y buscador. Las filas llegan calculadas del servidor;
 * acá sólo se ordena y se filtra. Lo que no se sabe es null y va siempre al
 * final, sea cual sea el sentido del orden.
 */
export default function TablaProductosVendidos({
  productos,
  diasDelRango,
  rubroInicial = null,
  alElegir,
}: {
  productos: ProductoVendido[];
  diasDelRango: number;
  /** viene de tocar un rubro */
  rubroInicial?: string | null;
  /** tocar una fila abre la ficha del producto */
  alElegir?: (fila: ProductoVendido) => void;
}) {
  const [orden, setOrden] = useState<{ clave: string; desc: boolean }>({
    clave: "vendido",
    desc: true,
  });
  const [rubro, setRubro] = useState<string | null>(rubroInicial);
  const [busqueda, setBusqueda] = useState("");

  const filas: Fila[] = useMemo(
    () =>
      productos.map((p) => {
        const ritmo = diasDelRango > 0 ? p.unidades / diasDelRango : 0;
        return {
          ...p,
          pct: porcentajeArribaDelCosto(p.gananciaCentavos, p.costoCentavos),
          porUnidad: gananciaPorUnidad(p.gananciaCentavos, p.unidadesConCosto),
          dura: p.hay != null && p.hay >= 0 && ritmo > 0 ? p.hay / ritmo : null,
          tendencia:
            p.unidadesAntes != null && p.unidadesAntes > 0
              ? (p.unidades - p.unidadesAntes) / p.unidadesAntes
              : null,
        };
      }),
    [productos, diasDelRango],
  );

  const rubros = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of productos) m.set(p.rubro, (m.get(p.rubro) ?? 0) + p.vendidoCentavos);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r);
  }, [productos]);

  const visibles = useMemo(() => {
    const q = normalizarNombre(busqueda);
    const valor = (f: Fila): number | string | null => {
      switch (orden.clave) {
        case "producto": return normalizarNombre(f.nombre);
        case "unidades": return f.unidades;
        case "vendido": return f.vendidoCentavos;
        case "ganancia": return f.gananciaCentavos;
        case "pct": return f.pct;
        case "porUnidad": return f.porUnidad;
        case "hay": return f.hay;
        case "dura": return f.dura;
        case "tendencia": return f.tendencia;
        default: return null;
      }
    };
    return filas
      .filter((f) => (rubro ? f.rubro === rubro : true))
      .filter((f) => (q ? normalizarNombre(f.nombre).includes(q) : true))
      .sort((a, b) => {
        const x = valor(a);
        const y = valor(b);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        const c = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
        return orden.desc ? -c : c;
      });
  }, [filas, rubro, busqueda, orden]);

  // Destacados: sólo productos con costo, sobre todo lo vendido (sin filtros).
  const conCosto = filas.filter((f) => f.gananciaCentavos != null);
  const topGanancia = [...conCosto]
    .sort((a, b) => b.gananciaCentavos! - a.gananciaCentavos!)
    .slice(0, 3);
  const idsTop10 = new Set(
    [...filas].sort((a, b) => b.unidades - a.unidades).slice(0, 10).map((f) => f.clave),
  );
  const pocaGanancia = conCosto
    .filter((f) => idsTop10.has(f.clave) && f.pct != null && f.pct < 15)
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 3);

  const alOrdenar = (clave: string) =>
    setOrden((o) =>
      o.clave === clave ? { clave, desc: !o.desc } : { clave, desc: clave !== "producto" },
    );

  const columnas: Columna<Fila>[] = [
    {
      clave: "producto",
      titulo: "Producto",
      ancho: "min-w-44",
      ordenable: true,
      celda: (p) => (
        <>
          <span className="font-medium">{p.nombre}</span>
          <span className="block text-[0.65rem] text-tinta-suave">{p.rubro}</span>
        </>
      ),
      total: (ps) => (
        <span className="text-xs font-normal text-tinta-suave">
          {ps.length === 1 ? "1 producto" : `${ps.length} productos`}
        </span>
      ),
    },
    {
      clave: "unidades",
      titulo: "Unidades",
      numerica: true,
      ordenable: true,
      celda: (p) => p.unidades,
      total: (ps) => ps.reduce((t, p) => t + p.unidades, 0),
    },
    {
      clave: "vendido",
      titulo: "Vendido",
      ayuda: "a precio de góndola",
      numerica: true,
      ordenable: true,
      celda: (p) => <span className="font-medium">{formatearCentavos(p.vendidoCentavos)}</span>,
      total: (ps) => formatearCentavos(ps.reduce((t, p) => t + p.vendidoCentavos, 0)),
    },
    {
      clave: "ganancia",
      titulo: "Ganancia",
      ayuda: "con el costo al vender",
      numerica: true,
      ordenable: true,
      celda: (p) =>
        p.gananciaCentavos != null ? (
          <span className={p.gananciaCentavos < 0 ? "text-deuda" : "text-pago"}>
            {formatearCentavos(p.gananciaCentavos)}
          </span>
        ) : (
          <Nada />
        ),
      total: (ps) => {
        const con = ps.filter((p) => p.gananciaCentavos != null);
        return con.length ? (
          formatearCentavos(con.reduce((t, p) => t + p.gananciaCentavos!, 0))
        ) : (
          <Nada />
        );
      },
    },
    {
      clave: "pct",
      titulo: "% s/ costo",
      ayuda: "arriba del costo",
      numerica: true,
      ordenable: true,
      celda: (p) =>
        p.pct != null ? (
          <span className={p.pct < 0 ? "text-deuda" : undefined}>{pct(p.pct)}</span>
        ) : (
          <Nada />
        ),
      total: (ps) => {
        const g = ps.filter((p) => p.gananciaCentavos != null);
        const costo = g.reduce((t, p) => t + p.costoCentavos, 0);
        const r = porcentajeArribaDelCosto(
          g.length ? g.reduce((t, p) => t + p.gananciaCentavos!, 0) : null,
          costo,
        );
        return r != null ? pct(r) : <Nada />;
      },
    },
    {
      clave: "porUnidad",
      titulo: "Gan. x unidad",
      numerica: true,
      ordenable: true,
      celda: (p) =>
        p.porUnidad != null ? formatearCentavos(Math.round(p.porUnidad)) : <Nada />,
    },
    {
      clave: "hay",
      titulo: "Hay",
      ayuda: "ahora",
      numerica: true,
      ordenable: true,
      celda: (p) =>
        p.hay == null ? (
          <Nada />
        ) : (
          <span className={p.hay < 0 ? "text-deuda" : undefined}>{p.hay}</span>
        ),
    },
    {
      clave: "dura",
      titulo: "Te dura",
      ayuda: "días, al ritmo del período",
      numerica: true,
      ordenable: true,
      celda: (p) => {
        if (p.dura == null) return <Nada />;
        if (p.dura > 60) return <span className="text-tinta-suave">+60</span>;
        const d = p.dura < 10 ? p.dura.toFixed(1).replace(".", ",") : String(Math.round(p.dura));
        return <span className={p.dura < 2 ? "text-deuda" : undefined}>{d}</span>;
      },
    },
    {
      clave: "tendencia",
      titulo: "vs. antes",
      ayuda: "unidades",
      numerica: true,
      ordenable: true,
      celda: (p) => <Tendencia ahora={p.unidades} antes={p.unidadesAntes} />,
    },
  ];

  const chip = (activo: boolean) =>
    "rounded-full border px-2.5 py-1 text-xs transition-colors " +
    (activo
      ? "border-tinta bg-tinta font-medium text-white"
      : "border-linea bg-tarjeta text-tinta hover:border-tinta-suave");

  const linea = (
    titulo: string,
    lista: Fila[],
    detalle: (f: Fila) => string,
    vacio = "Ninguno con costo cargado.",
  ) => (
    <div className="min-w-0 flex-1">
      <p className="text-[0.65rem] uppercase tracking-wider text-tinta-suave">{titulo}</p>
      {lista.length ? (
        <ul className="mt-0.5 space-y-0.5 text-xs">
          {lista.map((f) => (
            <li key={f.clave} className="flex justify-between gap-2">
              <span className="truncate font-medium">{f.nombre}</span>
              <span className="cifra whitespace-nowrap text-tinta-suave">{detalle(f)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-xs text-tinta-suave">{vacio}</p>
      )}
    </div>
  );

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-col gap-3 rounded-lg bg-papel-hondo/50 px-3 py-2 sm:flex-row sm:gap-6">
        {linea("Los que más plata dejan", topGanancia, (f) =>
          formatearCentavos(f.gananciaCentavos!),
        )}
        {linea(
          "Mucho volumen, poca ganancia",
          pocaGanancia,
          (f) => `${f.unidades} u · ${pct(f.pct!)} s/ costo`,
          "Ninguno: lo que más se vende deja más de 15% arriba del costo.",
        )}
      </div>

      <Campo
        tamano="chico"
        type="search"
        placeholder="Buscar producto…"
        aria-label="Buscar producto"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por rubro">
        <button type="button" className={chip(rubro === null)} onClick={() => setRubro(null)}>
          Todos
        </button>
        {rubros.map((r) => (
          <button
            key={r}
            type="button"
            className={chip(rubro === r)}
            onClick={() => setRubro(rubro === r ? null : r)}
          >
            {r}
          </button>
        ))}
      </div>

      <Tabla
        columnas={columnas}
        filas={visibles}
        claveDe={(p) => p.clave}
        cabeceraFija
        alClickearFila={alElegir}
        orden={orden}
        alOrdenar={alOrdenar}
        vacio="No hay productos que coincidan."
      />
    </div>
  );
}
