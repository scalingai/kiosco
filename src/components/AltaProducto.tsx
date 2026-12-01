"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { altaDeProducto } from "@/app/acciones";
import Hoja from "@/components/Hoja";
import SelectorNombre from "@/components/SelectorNombre";
import { codigoValido } from "@/lib/codigos";
import { normalizarNombre } from "@/lib/nombres";
import { formatearCentavos, parsearMonto } from "@/lib/plata";
import type { OpcionCategoria } from "@/lib/stock";

type Existente = { id: string; nombre: string; precioVentaCentavos: number | null };
type Marca = { id: string; nombre: string };

const CAMPO =
  "w-full rounded-xl border border-linea bg-white px-3.5 py-3 text-base outline-none transition-colors focus:border-acento focus:ring-1 focus:ring-acento";

/**
 * Dar de alta un producto a mano.
 *
 * Está armado como las altas de Mercado Libre, porque es la forma que ya
 * conoce cualquiera que tenga el celular en la mano:
 *
 * - **Un solo botón principal** que abre una hoja, y adentro una sola acción
 *   llena ("Crear producto"). Lo demás es texto o botón secundario.
 * - **Una pregunta por bloque, en el orden en que se sabe**: cómo se llama, a
 *   cuánto se vende, de qué rubro es. El código, la marca y el tamaño se
 *   pliegan en "Más datos": casi nunca se tienen a mano al dar de alta y
 *   mostrarlos siempre hacía parecer que eran obligatorios.
 * - **El duplicado se ataja mientras se escribe**, no después: si el nombre ya
 *   está, se dice ahí mismo y el botón no deja crearlo. Si hay parecidos se
 *   muestran, porque "coca 500" y "Coca-Cola 500 ml" son el mismo producto y
 *   dos filas parten su historial de costos en dos (ver CLAUDE.md).
 * - **Al terminar, una confirmación clara** con lo que quedó y "Cargar otro":
 *   cuando entra mercadería nueva se dan de alta varios seguidos.
 *
 * El precio es opcional a propósito: un producto sin precio no vale cero,
 * vale "todavía no sabemos", y la planilla lo muestra así.
 */
export default function AltaProducto({
  existentes,
  categorias,
  marcas,
}: {
  existentes: Existente[];
  categorias: OpcionCategoria[];
  marcas: Marca[];
}) {
  const router = useRouter();
  const [abierta, setAbierta] = useState(false);
  const [nombre, setNombre] = useState("");
  const [precio, setPrecio] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [masDatos, setMasDatos] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [marca, setMarca] = useState("");
  const [contenido, setContenido] = useState("");
  const [unidad, setUnidad] = useState<"ml" | "gr">("ml");
  const [error, setError] = useState<string | null>(null);
  const [creado, setCreado] = useState<{
    nombre: string;
    precio: number | null;
    desarchivado: boolean;
  } | null>(null);
  const [pendiente, empezar] = useTransition();
  const campoNombre = useRef<HTMLInputElement>(null);

  /* ── Lo que ya está en el catálogo ───────────────────────────────────── */

  const limpio = normalizarNombre(nombre);
  const igual = limpio
    ? existentes.find((p) => normalizarNombre(p.nombre) === limpio)
    : undefined;
  const parecidos = useMemo(() => {
    if (igual || limpio.length < 3) return [];
    const palabras = limpio.split(" ").filter((p) => p.length >= 2);
    return existentes
      .filter((p) => {
        const suyo = normalizarNombre(p.nombre);
        return palabras.every((palabra) => suyo.includes(palabra));
      })
      .slice(0, 4);
  }, [existentes, limpio, igual]);

  /* ── Validaciones al vuelo ───────────────────────────────────────────── */

  const precioCentavos = precio.trim() ? parsearMonto(precio) : null;
  const precioMal = precio.trim() !== "" && (precioCentavos == null || precioCentavos <= 0);
  const soloDigitos = codigo.replace(/\s/g, "");
  const codigoMal = soloDigitos !== "" && !codigoValido(soloDigitos);
  const contenidoNumero = contenido.trim() ? Number(contenido.replace(",", ".")) : null;
  const contenidoMal =
    contenido.trim() !== "" &&
    (contenidoNumero == null || !Number.isFinite(contenidoNumero) || contenidoNumero <= 0);

  const puedeCrear =
    limpio.length > 0 && !igual && !precioMal && !codigoMal && !contenidoMal && !pendiente;

  /** Las subcategorías agrupadas por su rubro grande, como en la ficha. */
  const grupos = useMemo(() => {
    const mapa = new Map<string, OpcionCategoria[]>();
    for (const c of categorias) {
      const lista = mapa.get(c.padre) ?? [];
      lista.push(c);
      mapa.set(c.padre, lista);
    }
    return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b, "es"));
  }, [categorias]);

  function limpiar() {
    setNombre("");
    setPrecio("");
    setCodigo("");
    setMarca("");
    setContenido("");
    setMasDatos(false);
    setError(null);
    setCreado(null);
    // El rubro se queda: cuando entra mercadería se dan de alta varios del
    // mismo rubro seguidos.
  }

  function cerrar() {
    setAbierta(false);
    limpiar();
    setCategoriaId("");
  }

  function crear(evento: React.FormEvent) {
    evento.preventDefault();
    if (!puedeCrear) return;
    setError(null);
    empezar(async () => {
      const resultado = await altaDeProducto(nombre, {
        precioVentaCentavos: precioCentavos ?? undefined,
        categoriaId: categoriaId || undefined,
        codigoBarras: soloDigitos || undefined,
        marca: marca.trim() || undefined,
        ...(contenidoNumero != null && !contenidoMal
          ? { contenido: Math.round(contenidoNumero), contenidoUnidad: unidad }
          : {}),
      });
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      setCreado({
        nombre: resultado.datos.nombre,
        precio: precioCentavos,
        desarchivado: resultado.datos.desarchivado,
      });
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierta(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-acento px-4 py-2 text-sm font-medium text-white shadow-sm transition-transform active:scale-[0.98]"
      >
        <span aria-hidden className="text-lg leading-none">
          +
        </span>
        Nuevo producto
      </button>

      <Hoja abierta={abierta} titulo="Nuevo producto" onCerrar={cerrar}>
        {creado ? (
          /* ── Listo ──────────────────────────────────────────────────── */
          <div className="flex flex-col items-center py-6 text-center">
            <span
              aria-hidden
              className="flex h-14 w-14 items-center justify-center rounded-full bg-pago-tenue text-2xl text-pago"
            >
              ✓
            </span>
            <p role="status" className="mt-3 text-lg font-semibold">
              {creado.desarchivado ? "Volvió a la lista" : "Listo, quedó en Stock"}
            </p>
            <p className="mt-1 text-sm text-tinta-suave">
              «{creado.nombre}»{" "}
              {creado.precio != null
                ? `a ${formatearCentavos(creado.precio)}`
                : "todavía sin precio: lo ponés en la planilla cuando lo sepas"}
            </p>
            <div className="mt-6 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  limpiar();
                  // Después del render: antes el campo todavía no existe.
                  setTimeout(() => campoNombre.current?.focus(), 0);
                }}
                className="rounded-full bg-acento px-6 py-3 text-sm font-medium text-white"
              >
                Cargar otro
              </button>
              <button
                type="button"
                onClick={cerrar}
                className="rounded-full px-6 py-3 text-sm font-medium text-acento"
              >
                Listo
              </button>
            </div>
          </div>
        ) : (
          /* ── El formulario ───────────────────────────────────────────── */
          <form onSubmit={crear} className="space-y-5">
            <div>
              <label htmlFor="alta-nombre" className="text-base font-semibold">
                ¿Cómo se llama?
              </label>
              <input
                id="alta-nombre"
                ref={campoNombre}
                value={nombre}
                autoFocus
                autoComplete="off"
                enterKeyHint="next"
                placeholder="Ej: Alfajor Jorgito triple"
                onChange={(e) => {
                  setNombre(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  // Enter pasa al precio en vez de crear con medio formulario.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    document.getElementById("alta-precio")?.focus();
                  }
                }}
                aria-invalid={!!igual}
                className={"mt-2 " + CAMPO + (igual ? " border-deuda" : "")}
              />
              {igual ? (
                <p className="mt-2 rounded-xl bg-deuda-tenue px-3.5 py-2.5 text-sm text-deuda">
                  Ya está en Stock como <b>«{igual.nombre}»</b>
                  {igual.precioVentaCentavos != null &&
                    ` a ${formatearCentavos(igual.precioVentaCentavos)}`}
                  . Para cambiarle algo, tocalo en la planilla.
                </p>
              ) : parecidos.length > 0 ? (
                <div className="mt-2 rounded-xl border border-linea bg-tarjeta px-3.5 py-2.5">
                  <p className="text-xs text-tinta-suave">
                    ¿No será alguno de estos? Ya están cargados:
                  </p>
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {parecidos.map((p) => (
                      <li key={p.id} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">{p.nombre}</span>
                        <span className="cifra shrink-0 text-tinta-suave">
                          {p.precioVentaCentavos != null
                            ? formatearCentavos(p.precioVentaCentavos)
                            : "sin precio"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="alta-precio" className="text-base font-semibold">
                ¿A cuánto lo vendés?{" "}
                <span className="text-sm font-normal text-tinta-suave">
                  opcional
                </span>
              </label>
              <div
                className={
                  "mt-2 flex items-center rounded-xl border bg-white px-3.5 focus-within:border-acento focus-within:ring-1 focus-within:ring-acento " +
                  (precioMal ? "border-deuda" : "border-linea")
                }
              >
                <span className="cifra text-lg text-tinta-suave">$</span>
                <input
                  id="alta-precio"
                  value={precio}
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoComplete="off"
                  placeholder="0"
                  onChange={(e) => setPrecio(e.target.value)}
                  className="cifra w-full bg-transparent px-2 py-3 text-2xl font-medium outline-none"
                />
              </div>
              <p className={"mt-1.5 text-xs " + (precioMal ? "text-deuda" : "text-tinta-suave")}>
                {precioMal
                  ? "Ese precio no se entiende."
                  : "Si no lo sabés todavía, dejalo: cuando cargues la compra te sugiere uno según el costo."}
              </p>
            </div>

            <div>
              <label htmlFor="alta-rubro" className="text-base font-semibold">
                Rubro{" "}
                <span className="text-sm font-normal text-tinta-suave">opcional</span>
              </label>
              <select
                id="alta-rubro"
                value={categoriaId}
                onChange={(e) => setCategoriaId(e.target.value)}
                className={"mt-2 " + CAMPO}
              >
                <option value="">Sin rubro por ahora</option>
                {grupos.map(([padre, hijas]) => (
                  <optgroup key={padre} label={padre}>
                    {hijas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {/* Lo que casi nunca se tiene a mano al dar de alta: plegado. */}
            {!masDatos ? (
              <button
                type="button"
                onClick={() => setMasDatos(true)}
                className="flex w-full items-center justify-between rounded-xl border border-dashed border-linea-fuerte px-3.5 py-3 text-sm text-acento"
              >
                <span>Agregar código de barras, marca o tamaño</span>
                <span aria-hidden>›</span>
              </button>
            ) : (
              <fieldset className="space-y-4 rounded-xl border border-linea bg-tarjeta p-3.5">
                <legend className="px-1 text-sm font-semibold">Más datos</legend>

                <div>
                  <label htmlFor="alta-codigo" className="text-sm">
                    Código de barras
                  </label>
                  <input
                    id="alta-codigo"
                    value={codigo}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="los números debajo de las barras"
                    onChange={(e) => setCodigo(e.target.value)}
                    className={"mt-1.5 cifra " + CAMPO + (codigoMal ? " border-deuda" : "")}
                  />
                  {soloDigitos && (
                    <p className={"mt-1.5 text-xs " + (codigoMal ? "text-deuda" : "text-pago")}>
                      {codigoMal
                        ? "No cierra: falta o sobra un número, o hay uno cambiado. Un código mal cargado trae otro producto al escanear."
                        : "✓ Código válido"}
                    </p>
                  )}
                </div>

                <div>
                  <span className="text-sm">Marca</span>
                  <div className="mt-1.5">
                    <SelectorNombre
                      valor={marca}
                      alCambiar={(texto) => setMarca(texto)}
                      opciones={marcas}
                      queEs="Marca"
                      placeholder="Ej: Arcor"
                      etiquetaAria="Marca"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="alta-contenido" className="text-sm">
                    Tamaño del envase
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id="alta-contenido"
                      value={contenido}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="500"
                      onChange={(e) => setContenido(e.target.value)}
                      className={"cifra " + CAMPO + (contenidoMal ? " border-deuda" : "")}
                    />
                    <div className="inline-flex shrink-0 rounded-xl bg-papel-hondo p-1">
                      {(["ml", "gr"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          aria-pressed={unidad === u}
                          onClick={() => setUnidad(u)}
                          className={
                            "rounded-lg px-4 text-sm " +
                            (unidad === u
                              ? "bg-tarjeta font-medium text-tinta shadow-sm"
                              : "text-tinta-suave")
                          }
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </fieldset>
            )}

            {error && (
              <p role="alert" className="rounded-xl bg-deuda-tenue px-3.5 py-2.5 text-sm text-deuda">
                {error}
              </p>
            )}

            {/* La acción, pegada abajo: se alcanza con el pulgar sin scrollear. */}
            <div className="sticky bottom-0 -mx-5 -mb-4 border-t border-linea bg-papel px-5 py-3">
              <button
                type="submit"
                disabled={!puedeCrear}
                className="w-full rounded-full bg-acento px-5 py-3.5 text-base font-medium text-white transition-opacity disabled:opacity-40"
              >
                {pendiente ? "Creando…" : "Crear producto"}
              </button>
            </div>
          </form>
        )}
      </Hoja>
    </>
  );
}
