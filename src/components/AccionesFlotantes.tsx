"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import FormCompra from "@/components/FormCompra";
import Menu from "@/components/Menu";
import Mostrador from "@/components/Mostrador";
import { guardarMovimientos } from "@/app/acciones";
import EditorItems from "@/components/EditorItems";
import FormMovimiento from "@/components/FormMovimiento";
import Hoja from "@/components/Hoja";
import SelectorNombre from "@/components/SelectorNombre";
import { AVISO_TARDANZA, conLimiteDeTiempo } from "@/lib/espera";
import { pareceCodigoDeBarras } from "@/lib/codigos";
import { hoyLocal } from "@/lib/fechas";
import type { ProductoVendible } from "@/lib/stock";
import type { Combo } from "@/lib/carrito";
import {
  aItemsAGuardar,
  itemsCargados,
  MontoInvalido,
  sumarItems,
  type ItemBorrador,
  type MovimientoAGuardar,
} from "@/lib/movimiento";
import { centavosAPesos, formatearCentavos, parsearMonto } from "@/lib/plata";

type Candidato = { id: string; nombre: string };

/** Lo que se edita en pantalla: todo texto hasta que se confirma. */
type Borrador = {
  clienteId: string | null;
  nombre: string;
  tipo: "fiado" | "pago";
  /** vacío significa "usá la suma de los ítems" */
  total: string;
  items: ItemBorrador[];
  nota: string;
};

type Estado = "quieto" | "grabando" | "procesando" | "revisando" | "guardando";

function totalEfectivo(b: Borrador): { centavos: number; declarado: boolean } {
  if (b.total.trim()) {
    return { centavos: parsearMonto(b.total) ?? 0, declarado: true };
  }
  try {
    return { centavos: sumarItems(aItemsAGuardar(b.items)), declarado: false };
  } catch {
    return { centavos: 0, declarado: false };
  }
}

/** La misma condición que la variante `escritorio` de globals.css. */
const esCompu = () =>
  window.matchMedia("(min-width: 1280px), (min-width: 768px) and (orientation: landscape)").matches;

/** El buscador de la caja que recibe el teclado. */
const buscadorActivo = () =>
  document.querySelector<HTMLInputElement>(
    '.hoja-capa:not([data-saliendo]) .hoja-panel:not([data-inactivo]) input[aria-label="Escaneá o buscá un producto"]',
  );

export default function AccionesFlotantes({
  clientes,
  conSalir,
  esEmpleado,
  tareasPendientes = 0,
  productos,
  combos = [],
  proveedores,
  sucursalConQr,
}: {
  clientes: Candidato[];
  conSalir: boolean;
  /** el usuario empleado: vende y nada más */
  esEmpleado: boolean;
  tareasPendientes?: number;
  /** el catálogo entero: lo usa el mostrador para escanear sin ir al servidor */
  productos: ProductoVendible[];
  /** los combos vigentes: el mostrador los arma solo (Fernet + Coca) */
  combos?: Combo[];
  proveedores: { id: string; nombre: string }[];
  /** la sucursal con el QR listo, si hay alguna */
  sucursalConQr: { id: string; nombre: string; alias: string | null } | null;
}) {
  const router = useRouter();
  const ruta = usePathname();

  // Si estás parado en la ficha de alguien, la carga a mano ya viene apuntada
  // a esa persona. Sale de la URL para que esto pueda vivir en el layout.
  const idEnRuta = ruta.startsWith("/cliente/") ? ruta.split("/")[2] : null;
  const clienteFijo = idEnRuta
    ? clientes.find((c) => c.id === idEnRuta)
    : undefined;

  const [estado, setEstado] = useState<Estado>("quieto");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [transcripcion, setTranscripcion] = useState("");
  const [notaId, setNotaId] = useState<string | null>(null);
  const [borradores, setBorradores] = useState<Borrador[]>([]);
  const [manualAbierto, setManualAbierto] = useState(false);
  /*
   * Las cajas abiertas (Agus, 01/01: «caja 1 y caja 2 para hacer dos cuentas al
   * mismo tiempo»). Cada una es un mostrador entero, con su carrito. La segunda
   * es sólo de la compu. El lector y las teclas van a la `activa`.
   */
  const [cajas, setCajas] = useState<number[]>([]);
  const [activa, setActiva] = useState(1);
  const [qrDe, setQrDe] = useState<number | null>(null);
  const ventaAbierta = cajas.length > 0;
  const [escaneo, setEscaneo] = useState<{ codigo: string; vez: number; caja: number } | null>(
    null,
  );

  function abrirVenta() {
    if (cajas.length) return;
    setCajas([1]);
    setActiva(1);
  }
  function abrirOtraCaja() {
    if (cajas.length !== 1) return;
    const nueva = cajas[0] === 1 ? 2 : 1;
    setCajas([1, 2]);
    setActiva(nueva);
  }
  function cerrarCaja(caja: number) {
    const quedan = cajas.filter((c) => c !== caja);
    setCajas(quedan);
    if (quedan.length) setActiva(quedan[0]);
    // Un código ya leído no puede volver a entrar cuando se reabra la caja.
    setEscaneo(null);
  }

  // Lo que escuchan las teclas de afuera, que se enganchan una sola vez.
  const lecturas = useRef(0);
  const alVuelo = useRef({ cajas, activa, abrirOtraCaja });
  useEffect(() => {
    alVuelo.current = { cajas, activa, abrirOtraCaja };
  });

  /** F8: abre la otra caja o pasa de una a la otra, sin soltar el teclado. */
  useEffect(() => {
    if (!ventaAbierta) return;
    function alTeclear(e: KeyboardEvent) {
      if (e.key !== "F8" || e.repeat || !esCompu()) return;
      // Con otra hoja encima (un alta de producto) no se cambia de caja.
      if (document.querySelectorAll(".hoja-capa:not([data-saliendo])").length > 1) return;
      e.preventDefault();
      const ahora = alVuelo.current;
      if (ahora.cajas.length === 1) ahora.abrirOtraCaja();
      else {
        (document.activeElement as HTMLElement | null)?.blur();
        setActiva(ahora.activa === 1 ? 2 : 1);
      }
    }
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [ventaAbierta]);

  /*
   * F2: abre Vender desde cualquier pantalla, con el cursor en el buscador
   * (Agus D, 01/01). Con la venta ya abierta, vuelve el cursor al buscador.
   */
  useEffect(() => {
    function alTeclear(e: KeyboardEvent) {
      if (e.key !== "F2" || e.repeat) return;
      e.preventDefault();
      if (!alVuelo.current.cajas.length) {
        // Con otra hoja abierta (una compra, un alta) no se le encima la venta.
        if (document.querySelector(".hoja-capa:not([data-saliendo])")) return;
        setCajas([1]);
        setActiva(1);
        return;
      }
      buscadorActivo()?.focus();
    }
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, []);

  /*
   * Escanear con la app abierta en cualquier pantalla abre la venta con ese
   * producto adentro. El lector es un teclado que tipea los dígitos muy
   * rápido y aprieta Enter: se junta lo que llega con menos de 50 ms entre
   * tecla y tecla, y si al Enter hay un código, es un escaneo. Una persona no
   * tipea así, y si el foco está en un campo se deja en paz: ahí el escaneo
   * es para ese campo (el mostrador, una compra, una ficha).
   */
  /*
   * El catálogo viaja con el layout, que no se vuelve a pedir al navegar: con
   * la app abierta todo el día, un producto que el asistente dio de alta a la
   * tarde no aparecía en la venta. Al abrirla se pide de nuevo.
   */
  useEffect(() => {
    if (ventaAbierta) router.refresh();
  }, [ventaAbierta, router]);

  useEffect(() => {
    let buffer = "";
    let ultima = 0;
    function alTeclear(e: KeyboardEvent) {
      const destino = e.target as HTMLElement | null;
      if (
        destino?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        buffer = "";
        return;
      }
      const ahora = Date.now();
      if (ahora - ultima > 50) buffer = "";
      ultima = ahora;
      if (e.key === "Enter") {
        const codigo = buffer;
        buffer = "";
        if (!pareceCodigoDeBarras(codigo)) return;
        e.preventDefault();
        const ahora = alVuelo.current;
        const caja = ahora.cajas.length ? ahora.activa : 1;
        if (!ahora.cajas.length) {
          setCajas([1]);
          setActiva(1);
        }
        lecturas.current += 1;
        setEscaneo({ codigo, vez: lecturas.current, caja });
        return;
      }
      if (/^\d$/.test(e.key)) {
        buffer += e.key;
        return;
      }
      buffer = "";
      /*
       * Una letra en cualquier pantalla abre la venta con eso en el buscador
       * (Agus, 07/12: «escribís Malb para vender un Marlboro»; se sacó y lo
       * pidió de vuelta el 01/01). La venta se monta ACÁ MISMO y el cursor pasa
       * al buscador antes de que el navegador escriba la letra: cae sola ahí,
       * con las que sigan. Ctrl, Cmd y Alt quedan para los atajos, y los dígitos
       * para el lector.
       */
      if (!/^\p{L}$/u.test(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      // Con otra ventana abierta (una compra, un alta, el chat) la letra no es para vender.
      const ventanas = document.querySelectorAll("[role='dialog']:not([data-inactivo]):not([inert]):not([aria-hidden='true'])");
      if (ventanas.length > (alVuelo.current.cajas.length ? 1 : 0)) return;
      if (!alVuelo.current.cajas.length) {
        flushSync(() => {
          setCajas([1]);
          setActiva(1);
        });
      }
      const campo = buscadorActivo();
      campo?.focus();
      campo?.setSelectionRange(campo.value.length, campo.value.length);
    }
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, []);
  /*
   * La compra se abre desde la URL (`?nueva=compra`) y no desde un botón del
   * menú, porque dejó de ser una acción global: se carga desde Stock, que es
   * donde estás mirando qué falta. Como el disparador es un parámetro, el que
   * la abre puede ser un `<Link>` común de servidor —no hace falta volver
   * cliente a media pantalla para poner un botón— y además queda un link que
   * se puede guardar.
   */
  const parametros = useSearchParams();
  const compraAbierta = !esEmpleado && parametros.get("nueva") === "compra";

  function cerrarCompra() {
    const p = new URLSearchParams(parametros);
    p.delete("nueva");
    const cola = p.toString();
    // `replace` y no `push`: si apilara, el botón de atrás del celular
    // reabriría la hoja que acabás de cerrar.
    router.replace(cola ? `${ruta}?${cola}` : ruta, { scroll: false });
  }

  // El cartelito de "anotado" se va solo; el de error se queda hasta el próximo intento.
  useEffect(() => {
    if (!aviso) return;
    const id = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(id);
  }, [aviso]);

  function editar(indice: number, cambio: Partial<Borrador>) {
    setBorradores((previo) =>
      previo.map((b, i) => (i === indice ? { ...b, ...cambio } : b)),
    );
  }

  function descartar(indice: number) {
    setBorradores((previo) => previo.filter((_, i) => i !== indice));
  }

  function cerrarRevision() {
    setBorradores([]);
    setTranscripcion("");
    setNotaId(null);
    setEstado("quieto");
  }

  async function confirmar() {
    setError(null);
    const porGuardar: MovimientoAGuardar[] = [];

    for (const b of borradores) {
      if (!b.nombre.trim()) {
        setError("Hay un movimiento sin cliente.");
        return;
      }

      let items;
      try {
        items = b.tipo === "pago" ? [] : aItemsAGuardar(b.items);
      } catch (problema) {
        setError(
          problema instanceof MontoInvalido
            ? problema.message
            : "Revisá los productos de " + b.nombre + ".",
        );
        return;
      }

      let montoCentavos: number | null = null;
      if (b.total.trim()) {
        montoCentavos = parsearMonto(b.total);
        if (montoCentavos == null || montoCentavos <= 0) {
          setError("Revisá el total de " + b.nombre + ".");
          return;
        }
      }

      if (b.tipo === "pago" && montoCentavos == null) {
        setError("El pago de " + b.nombre + " necesita un monto.");
        return;
      }
      if (b.tipo !== "pago" && montoCentavos == null && !items.length) {
        setError(b.nombre + " no tiene ni productos ni total.");
        return;
      }

      porGuardar.push({
        clienteId: b.clienteId ?? undefined,
        nombreCliente: b.clienteId ? undefined : b.nombre.trim(),
        tipo: b.tipo,
        montoCentavos,
        items,
        nota: b.nota,
        fecha: hoyLocal(),
        origen: "audio",
        notaId,
      });
    }

    setEstado("guardando");
    const espera = await conLimiteDeTiempo(guardarMovimientos(porGuardar));
    if (espera.venció) {
      setError(AVISO_TARDANZA);
      setEstado("revisando");
      return;
    }
    const resultado = espera.valor;
    if (!resultado.ok) {
      setError(resultado.error);
      setEstado("revisando");
      return;
    }
    const n = resultado.datos.guardados;
    cerrarRevision();
    setAviso("Anotado: " + n + (n === 1 ? " movimiento." : " movimientos."));
    router.refresh();
  }


  return (
    <>
      {/* Los cartelitos van sobre los botones, no adentro de la hoja: se ven
          aunque la hoja ya se haya cerrado. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 escritorio:bottom-6">
        {error && (
          <p
            role="alert"
            className="pointer-events-auto max-w-md rounded-xl bg-deuda px-4 py-2.5 text-sm text-white shadow-lg"
            onClick={() => setError(null)}
          >
            {error}
          </p>
        )}
        {aviso && !error && (
          <p
            role="status"
            className="max-w-md rounded-xl bg-pago px-4 py-2.5 text-sm text-white shadow-lg"
          >
            {aviso}
          </p>
        )}
      </div>

      <Menu conSalir={conSalir} esEmpleado={esEmpleado} tareasPendientes={tareasPendientes} onNuevaVenta={abrirVenta} />

      {/*
        En el celular el menú es un cajón: «Nueva venta» quedaba a dos toques.
        Acá queda a uno: una burbuja de vidrio como las del chat, en la misma columna
        y abajo de todo, donde llega el pulgar (Agus, 01/01).
        En la compu no hace falta: el botón está siempre a la vista en la
        columna del menú.
      */}
      {!ventaAbierta && (
        <button
          type="button"
          onClick={abrirVenta}
          aria-label="Nueva venta"
          className="vidrio burbuja fixed bottom-5 right-4 z-30 flex size-12 items-center justify-center text-marca transition-[filter,scale] active:scale-95 escritorio:hidden"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className="size-6" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      )}

      {/*
        El micrófono flotante del fiado se sacó (Agus, 01/12: «al pedo»). La
        voz ahora vive en el asistente, que dicta con el mismo Whisper.
      */}

      <Hoja
        abierta={ventaAbierta}
        completa
        titulo="Nueva venta"
        onCerrar={() => cerrarCaja(activa)}
        // En la compu se ve el fondo alrededor: un clic al costado no puede tirar una venta.
        onVelo={() => {
          if (!esCompu()) cerrarCaja(activa);
        }}
        paneles={cajas.map((caja) => ({
          clave: caja,
          titulo: cajas.length > 1 ? `Caja ${caja}` : "Nueva venta",
          sinTitulo: true,
          activo: caja === activa,
          alTocar: () => setActiva(caja),
          onCerrar: () => cerrarCaja(caja),
          acciones:
            cajas.length > 1 ? (
              caja === activa ? (
                <span className="hidden rounded-full bg-pago/15 px-3 py-1.5 text-xs font-semibold text-pago escritorio:block">
                  Activa
                </span>
              ) : (
                <span className="hidden text-xs text-tinta-suave escritorio:block">F8 para pasar acá</span>
              )
            ) : (
              <button
                type="button"
                onClick={abrirOtraCaja}
                className="hidden h-10 items-center gap-2 rounded-full border border-white/80 bg-white/60 px-4 text-sm font-semibold shadow-sm transition-transform active:scale-95 escritorio:flex"
              >
                + Otra caja
                <kbd className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold">F8</kbd>
              </button>
            ),
          contenido: (
            <Mostrador
              fecha={hoyLocal()}
              productos={productos}
              combos={combos}
              clientes={clientes}
              sucursalConQr={sucursalConQr}
              esEmpleado={esEmpleado}
              escaneo={escaneo?.caja === caja ? escaneo : null}
              activa={caja === activa}
              media={cajas.length > 1}
              qrOcupado={qrDe !== null && qrDe !== caja}
              alUsarQr={(usando) => setQrDe((previo) => (usando ? caja : previo === caja ? null : previo))}
              alGuardar={() => {
                cerrarCaja(caja);
                setAviso("Venta cobrada.");
              }}
            />
          ),
        }))}
      />

      <Hoja
        abierta={compraAbierta}
        /* Ancha: adentro hay una factura con nueve columnas. En la angosta el
           producto quedaba en 50px y se leía "proc". */
        ancha
        titulo="Nueva compra"
        onCerrar={cerrarCompra}
      >
        <FormCompra
          fecha={hoyLocal()}
          proveedores={proveedores}
          productos={productos}
          alGuardar={() => {
            cerrarCompra();
            setAviso("Compra anotada.");
          }}
        />
      </Hoja>

      <Hoja
        abierta={estado === "revisando" || estado === "guardando"}
        titulo="Revisar antes de anotar"
        onCerrar={cerrarRevision}
      >
        <p className="text-xs uppercase tracking-[0.16em] text-tinta-suave">
          Se escuchó
        </p>
        <p className="mt-1 text-sm italic text-tinta-suave">{transcripcion}</p>

        <ul className="mt-4 space-y-3">
          {borradores.map((b, i) => {
            const total = totalEfectivo(b);
            const faltanPrecios =
              b.tipo !== "pago" &&
              !total.declarado &&
              itemsCargados(b.items).some((item) => !item.precio.trim());

            return (
              <li
                key={i}
                className="rounded-xl border border-linea bg-tarjeta p-3 sm:p-4"
              >
                <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                  <label className="block">
                    <span className="text-xs text-tinta-suave">Cliente</span>
                    <div className="mt-1">
                      <SelectorNombre
                        valor={b.nombre}
                        alCambiar={(nombre, id) =>
                          editar(i, { nombre, clienteId: id })
                        }
                        opciones={clientes}
                        queEs="Cliente"
                        etiquetaAria="Cliente"
                      />
                    </div>
                    {!b.clienteId && (
                      <span className="mt-1 block text-xs text-deuda">
                        Cliente nuevo — se crea al anotar
                      </span>
                    )}
                  </label>

                  <label className="block">
                    <span className="text-xs text-tinta-suave">Tipo</span>
                    <select
                      value={b.tipo}
                      onChange={(e) =>
                        editar(i, { tipo: e.target.value as "fiado" | "pago" })
                      }
                      className="mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
                    >
                      <option value="fiado">Fiado (debe)</option>
                      <option value="pago">Pago (entrega)</option>
                    </select>
                  </label>
                </div>

                {b.tipo !== "pago" && (
                  <div className="mt-3">
                    <EditorItems
                      items={b.items}
                      onCambio={(items) => editar(i, { items })}
                    />
                  </div>
                )}

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs text-tinta-suave">
                      {b.tipo === "pago" ? "Monto" : "Total"}
                    </span>
                    <input
                      value={b.total}
                      inputMode="decimal"
                      placeholder={
                        total.centavos > 0 && !total.declarado
                          ? String(centavosAPesos(total.centavos))
                          : "opcional"
                      }
                      onChange={(e) => editar(i, { total: e.target.value })}
                      className="cifra mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs text-tinta-suave">Nota</span>
                    <input
                      value={b.nota}
                      placeholder="opcional"
                      onChange={(e) => editar(i, { nota: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="cifra text-sm font-medium">
                    {b.tipo === "pago" ? "Baja " : "Suma "}
                    {formatearCentavos(total.centavos)}
                  </span>
                  <button
                    type="button"
                    onClick={() => descartar(i)}
                    className="rounded-lg border border-linea px-3 py-1.5 text-xs text-tinta-suave"
                  >
                    Sacar
                  </button>
                </div>

                {faltanPrecios && (
                  <p className="mt-2 rounded-lg bg-deuda-tenue px-3 py-2 text-xs text-deuda">
                    Hay productos sin precio y no hay total: se anotan, pero esas
                    líneas no suman a la deuda.
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={confirmar}
            disabled={estado === "guardando" || !borradores.length}
            className="rounded-full bg-acento px-5 py-2.5 text-sm font-medium text-white disabled:opacity-45"
          >
            {estado === "guardando" ? "Anotando…" : "Anotar"}
          </button>
          <button
            type="button"
            onClick={cerrarRevision}
            className="rounded-full border border-linea px-5 py-2.5 text-sm"
          >
            Descartar
          </button>
        </div>
      </Hoja>

      <Hoja
        abierta={manualAbierto}
        titulo={clienteFijo ? "Anotar en " + clienteFijo.nombre : "Cargar a mano"}
        onCerrar={() => setManualAbierto(false)}
      >
        <FormMovimiento
          clientes={clientes}
          clienteFijo={clienteFijo}
          sinTitulo
          alGuardar={() => {
            setManualAbierto(false);
            setAviso("Anotado.");
          }}
        />
      </Hoja>
    </>
  );
}
