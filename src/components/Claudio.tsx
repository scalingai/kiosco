"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  anularVentaDelDia,
  cobrarPorTransferencia,
  guardarVenta,
  revisarTransferencia,
} from "@/app/acciones";
import Boton from "@/components/ui/Boton";
import { buscarProductos, indexar } from "@/lib/buscar-productos";
import {
  agregar,
  aItemsDeVenta,
  cambiarCantidad,
  conRecargo,
  conRecargoPosnet,
  grupoDePromo,
  recargoPosnet,
  totalDelCarrito,
  type Combo,
  type RenglonCarrito,
} from "@/lib/carrito";
import {
  charlaVacia,
  limpiar,
  nombreHablado,
  pesosHablados,
  turno,
  type Charla,
  type Paso,
} from "@/lib/claudio";
import { AVISO_TARDANZA, conLimiteDeTiempo } from "@/lib/espera";
import { hoyLocal } from "@/lib/fechas";
import { hayMicrofono, Oido, puedeEsperarLlamado, type EstadoOido } from "@/lib/oido";
import { formatearCentavos } from "@/lib/plata";
import { preguntarAlAsistente } from "@/lib/preguntar-asistente";
import type { ProductoVendible } from "@/lib/stock";

/**
 * «Claudio, anotá la venta de un Speed chiquito en efectivo» (26/12, pedido de
 * Agus). En la compu queda escuchando hasta que lo nombran; en el celular se
 * toca el botón. Repite lo que entendió y sólo anota con un «dale».
 *
 * Arma su PROPIA venta, aparte del carrito del mostrador: mientras uno escanea
 * para un cliente, el otro puede dictar la de otro sin que se mezclen.
 */

const GUARDADO = "claudio-voz";
const MEDIO = { efectivo: "en efectivo", mercadopago: "por Mercado Pago", posnet: "con posnet" } as const;
/** cuántas veces repregunta antes de soltar la venta sin anotar */
const INTENTOS = 2;

type Vendible = ProductoVendible & { combo?: Combo };
type Venta = { renglones: RenglonCarrito[]; combos: Combo[]; recargo: number; total: number };

const nadaQueEscuchar = () => () => {};

/** Los productos dichos, como renglones de carrito: mismos precios, promos y combos que el mostrador. */
function armarVenta(charla: Charla<Vendible>, porId: Map<string, Vendible>, combos: Combo[]): Venta {
  const otroMedio = charla.medio === "mercadopago" || charla.medio === "posnet";
  let renglones: RenglonCarrito[] = [];
  const meter = (p: Vendible, cantidad: number) => {
    const base = p.precioVentaCentavos ?? 0;
    const previa = renglones.find((r) => r.productoId === p.id)?.cantidad ?? 0;
    if (!previa) {
      renglones = agregar(renglones, {
        productoId: p.id,
        descripcion: p.nombre,
        marca: p.marca,
        imagenUrl: p.imagenUrl,
        precioBaseCentavos: base,
        recargoMilesimas: p.recargoMilesimas,
        precioOtroMedioCentavos: p.precioOtroMedioCentavos,
        promoCantidad: p.promoCantidad,
        promoPrecioCentavos: p.promoPrecioCentavos,
        promoGrupo: grupoDePromo(p),
        cantidad: 1,
        precioUnitarioCentavos: otroMedio ? conRecargo(base, p.recargoMilesimas, p.precioOtroMedioCentavos) : base,
        costoUnitarioCentavos: p.costoRealCentavos,
      });
    }
    const i = renglones.findIndex((r) => r.productoId === p.id);
    renglones = cambiarCantidad(renglones, i, previa + cantidad);
  };
  for (const l of charla.lineas) {
    if (!l.producto.combo) meter(l.producto, l.cantidad);
    else for (const it of l.producto.combo.items) {
      const parte = porId.get(it.productoId);
      if (parte) meter(parte, it.cantidad * l.cantidad);
    }
  }
  const sinRecargo = totalDelCarrito(renglones, combos);
  const recargo = charla.medio === "posnet" ? recargoPosnet(sinRecargo) : 0;
  return { renglones, combos, recargo, total: sinRecargo + recargo };
}

const enumerar = (xs: string[], y = "y") =>
  xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${y} ${xs[xs.length - 1]}`;

export default function Claudio({
  productos,
  combos,
  sucursalConQr,
  ventaAbierta,
}: {
  productos: ProductoVendible[];
  combos: Combo[];
  sucursalConQr: { id: string } | null;
  /** con la hoja de Vender abierta, en el celular el botón taparía el carrito */
  ventaAbierta: boolean;
}) {
  const router = useRouter();
  const enNavegador = useSyncExternalStore(nadaQueEscuchar, () => true, () => false);
  const [estado, setEstado] = useState<EstadoOido>("apagado");
  const [parcial, setParcial] = useState("");
  const [dicho, setDicho] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<Charla<Vendible>>(charlaVacia);
  const [enCharla, setEnCharla] = useState(false);
  /** preguntas que está pensando el asistente */
  const [pensando, setPensando] = useState(0);

  /*
   * La charla corre fuera de React (el micrófono y la voz tienen sus tiempos):
   * lo que necesita del último render lo lee de acá.
   */
  const datos = useRef({ productos, combos, sucursalConQr });
  useEffect(() => {
    datos.current = { productos, combos, sucursalConQr };
  });

  const motor = useRef<ReturnType<typeof crearMotor> | null>(null);

  function crearMotor() {
    let charla = charlaVacia<Vendible>();
    let intentos = 0;
    /** cambia al cancelar o apagar: lo que quedó a medias no sigue */
    let vez = 0;
    /** mientras se guarda no se acepta nada: un segundo «dale» la anotaría dos veces */
    let guardando = false;
    let ultima: { id: string; total: number; en: number } | null = null;
    let indice: { de: ProductoVendible[]; con: Combo[]; productos: ReturnType<typeof indexar<Vendible>>; combos: ReturnType<typeof indexar<Vendible>>; porId: Map<string, Vendible> } | null = null;

    const catalogo = () => {
      const { productos: de, combos: con } = datos.current;
      if (indice?.de === de && indice.con === con) return indice;
      const vendibles: Vendible[] = de.filter((p) => !p.esInsumo);
      const porId = new Map(vendibles.map((p) => [p.id, p]));
      const deCombo = con
        .filter((c) => c.items.length && c.items.every((i) => porId.has(i.productoId)))
        .map((c): Vendible => ({
          ...porId.get(c.items[0].productoId)!,
          id: `combo:${c.id}`,
          nombre: /^combo/i.test(c.nombre) ? c.nombre : `Combo ${c.nombre}`,
          marca: null,
          precioVentaCentavos: c.precioCentavos,
          precioOtroMedioCentavos: null,
          vendidas: 0,
          combo: c,
        }));
      indice = { de, con, productos: indexar(vendibles), combos: indexar(deCombo), porId };
      return indice;
    };

    /**
     * El buscador del mostrador, más exigente: «rico» está adentro de
     * «Federico», y a quien tipea se le muestra igual, pero a quien habla no se
     * le puede vender un vino por eso. Cada palabra tiene que arrancar una.
     */
    const buscar = (texto: string) => {
      const cat = catalogo();
      const r = buscarProductos(/\bcombo/.test(texto) ? cat.combos : cat.productos, texto, 16);
      if (r.aproximado) return r;
      const palabras = limpiar(texto).split(" ").filter((p) => !/\d/.test(p));
      return {
        ...r,
        lista: r.lista.filter((p) => {
          const donde = ` ${limpiar(`${p.nombre} ${p.marca ?? ""}`)}`;
          return palabras.every((x) => donde.includes(` ${x}`));
        }),
      };
    };

    const poner = (c: Charla<Vendible>) => {
      charla = c;
      setVista(c);
    };
    const venta = () => armarVenta(charla, catalogo().porId, datos.current.combos);

    const terminar = () => {
      poner(charlaVacia());
      intentos = 0;
      setEnCharla(false);
      setParcial("");
      oido.esperarLlamado();
    };
    const decir = async (texto: string) => {
      const mia = vez;
      setDicho(texto);
      await oido.decir(texto);
      return mia === vez;
    };
    const decirYEscuchar = async (texto: string) => {
      if (await decir(texto)) oido.escucharTurno();
    };
    const decirYTerminar = async (texto: string) => {
      if (await decir(texto)) terminar();
    };

    const resumen = () => {
      const lineas = charla.lineas.map(
        (l) => (l.cantidad > 1 ? `${l.cantidad} ` : "") + nombreHablado(l.producto.nombre),
      );
      const ojo = charla.sinEntender.length ? ` Ojo, esto no lo entendí: ${charla.sinEntender.join(" ")}.` : "";
      return { texto: enumerar(lineas), ojo, total: pesosHablados(venta().total) };
    };

    async function guardar() {
      const v = venta();
      const { sucursalConQr: sucursal } = datos.current;
      const medio = charla.medio;
      if (!medio || !v.renglones.length) return decirYTerminar("No llegué a armar la venta. No anoté nada.");
      const items = aItemsDeVenta(v.renglones, v.combos);
      const esperaPago = medio === "mercadopago" && !!sucursal;
      guardando = true;
      // La charla se vacía ANTES de guardar: lo que se anota ya está en `items`.
      poner(charlaVacia());
      const r = await conLimiteDeTiempo(
        medio === "mercadopago" && sucursal
          ? cobrarPorTransferencia({ fecha: hoyLocal(), medio: "mercadopago", items, sucursalId: sucursal.id }).then((x) =>
              x.ok ? { ok: true as const, datos: { id: x.datos.ventaId } } : x,
            )
          : guardarVenta({
              fecha: hoyLocal(),
              medio: medio === "efectivo" ? "efectivo" : "mercadopago",
              items: conRecargoPosnet(items, v.recargo),
            }),
      ).finally(() => (guardando = false));
      if (r.venció) {
        setError(AVISO_TARDANZA);
        return decirYTerminar("El sistema tardó mucho. Fijate en Ventas si quedó anotada antes de repetirla.");
      }
      if (!r.valor.ok) {
        setError(r.valor.error);
        return decirYTerminar("No la pude anotar. " + r.valor.error);
      }
      const { id } = r.valor.datos;
      ultima = { id, total: v.total, en: Date.now() };
      router.refresh();
      oido.plim();
      if (esperaPago) void esperarPago(id, v.total);
      return decirYTerminar(
        esperaPago ? `Anotada. Espero los ${pesosHablados(v.total)} por Mercado Pago.` : "Listo, anotada.",
      );
    }

    /** Mira si entró la plata y avisa. Si no llega, la venta queda esperando en Ventas como siempre. */
    async function esperarPago(ventaId: string, total: number) {
      const hasta = Date.now() + 10 * 60_000;
      while (Date.now() < hasta) {
        await new Promise((s) => setTimeout(s, 4000));
        const r = await revisarTransferencia(ventaId).catch(() => null);
        if (!r?.ok || r.datos.estado === "esperando") continue;
        router.refresh();
        // Sólo si nadie le está hablando: no se interrumpe una venta para avisar otra.
        if (r.datos.estado === "cobrada" && charla.fase === "nada" && !oido.ocupado) {
          setEnCharla(true);
          await decirYTerminar(`Entró el pago de ${pesosHablados(total)}.`);
        }
        return;
      }
    }

    async function contarElDia() {
      try {
        const r = await fetch("/api/widget", { cache: "no-store" });
        const d = (await r.json()) as { facturacionCentavos?: number; ventas?: number };
        if (typeof d.facturacionCentavos !== "number") throw new Error();
        return decirYTerminar(`Hoy van ${pesosHablados(d.facturacionCentavos)}, en ${d.ventas ?? 0} ventas.`);
      } catch {
        return decirYTerminar("No pude ver las ventas de hoy.");
      }
    }

    /**
     * Lo contesta el asistente. Puede tardar, así que no se lo espera con el
     * micrófono tomado: mientras piensa se puede seguir vendiendo, y la
     * respuesta se dice cuando nadie está hablando.
     */
    async function preguntar(pregunta: string) {
      await decirYTerminar("Dejame ver.");
      setPensando((n) => n + 1);
      const respuesta = await preguntarAlAsistente(pregunta).then(
        (t) => t ?? "Está tardando. Cuando termine, la respuesta queda en el chat.",
        () => "No pude hablar con el asistente.",
      );
      setPensando((n) => n - 1);
      for (let i = 0; i < 120 && (charla.fase !== "nada" || guardando || oido.ocupado); i++) {
        await new Promise((ok) => setTimeout(ok, 500));
      }
      // Si mientras tanto lo apagaron, la respuesta queda en el chat y no se dice.
      if (motor.current?.oido !== oido || (puedeEsperarLlamado() && !oido.prendido)) return;
      setEnCharla(true);
      await decirYTerminar(respuesta);
    }

    let loDicho = "";
    function hacer(paso: Paso<Vendible>): unknown {
      if (paso.que !== "noEntendi") intentos = 0;
      switch (paso.que) {
        case "cual": {
          const nombres = paso.duda.opciones.slice(0, 3).map((p) => nombreHablado(p.nombre));
          const mas = paso.duda.opciones.length > 3 ? ", u otra" : "";
          return decirYEscuchar(`¿Cuál? ${enumerar(nombres, "o")}${mas}?`.replace("??", "?"));
        }
        case "medio":
        case "confirmar": {
          const sinPrecio = charla.lineas.find((l) => !l.producto.precioVentaCentavos);
          if (sinPrecio) return decirYTerminar(`${nombreHablado(sinPrecio.producto.nombre)} no tiene precio cargado. No anoté nada.`);
          const { texto, ojo, total } = resumen();
          return decirYEscuchar(
            paso.que === "medio"
              ? `${texto}: ${total}.${ojo} ¿Efectivo o Mercado Pago?`
              : `${texto}: ${total} ${MEDIO[charla.medio!]}.${ojo} ¿La anoto?`,
          );
        }
        case "guardar":
          return guardar();
        case "cancelar":
          return decirYTerminar("Listo, no anoté nada.");
        case "precio": {
          const partes = paso.productos.slice(0, 3).map((p) => {
            if (!p.precioVentaCentavos) return `${nombreHablado(p.nombre)} no tiene precio`;
            const otro = p.precioOtroMedioCentavos;
            return `${nombreHablado(p.nombre)}, ${pesosHablados(p.precioVentaCentavos)}${otro ? `, o ${pesosHablados(otro)} por Mercado Pago` : ""}`;
          });
          return decirYTerminar(partes.join(". ") + ".");
        }
        case "vendido":
          return contarElDia();
        case "pedirAnular":
          if (!ultima || Date.now() - ultima.en > 15 * 60_000) {
            return decirYTerminar("No tengo ninguna venta reciente mía para anular. Hacelo desde Ventas.");
          }
          return decirYEscuchar(`¿Anulo la última que anoté, de ${pesosHablados(ultima.total)}?`);
        case "anular": {
          const cual = ultima;
          if (!cual) return terminar();
          return anularVentaDelDia(cual.id).then((r) => {
            if (r.ok) ultima = null;
            else setError(r.error);
            router.refresh();
            return decirYTerminar(r.ok ? "Anulada." : "No la pude anular. Fijate en Ventas.");
          });
        }
        case "apagar":
          return decir("Me apago. Para prenderme, tocá el botón.").then(() => {
            localStorage.removeItem(GUARDADO);
            poner(charlaVacia());
            oido.apagar();
          });
        case "agente":
          return preguntar(loDicho);
        case "ayuda":
          return decirYEscuchar("Decime.");
        case "noEncontre":
          return decirYTerminar(`No encontré ${paso.dicho || "ese producto"}. No anoté nada.`);
        case "noEntendi":
          if (++intentos > INTENTOS) return decirYTerminar("No te entendí. No anoté nada.");
          return decirYEscuchar(
            charla.fase === "medio"
              ? "¿Efectivo o Mercado Pago?"
              : charla.fase === "confirmar"
                ? "¿La anoto? Decime dale, o no."
                : charla.fase === "cual"
                  ? "No te entendí. ¿Cuál es?"
                  : "No te entendí. ¿Me lo repetís?",
          );
      }
    }

    const oido = new Oido({
      alEstado: (e) => {
        setEstado(e);
        if (e === "oyendo") {
          setEnCharla(true);
          setError(null);
        }
        if (e === "apagado" || e === "esperando") setEnCharla(false);
      },
      alParcial: setParcial,
      alError: setError,
      alTurno: (texto) => {
        // Sin respuesta en medio de una venta: se suelta sin anotar.
        if (texto === null && charla.fase !== "nada") {
          if (++intentos > INTENTOS - 1) return void decirYTerminar("Bueno, no anoté nada.");
          return void hacer({ que: "noEntendi" });
        }
        loDicho = texto ?? "";
        const v = turno(charla, loDicho, buscar);
        poner(v.charla);
        void hacer(v.paso);
      },
    });

    return {
      oido,
      /** el botón Sí / No de la pantalla hace lo mismo que decirlo */
      responder(texto: string) {
        if (guardando) return;
        vez++;
        oido.callar();
        const v = turno(charla, texto, buscar);
        poner(v.charla);
        void hacer(v.paso);
      },
      cortar() {
        if (guardando) return;
        vez++;
        oido.callar();
        terminar();
      },
      apagar() {
        vez++;
        poner(charlaVacia());
        oido.apagar();
      },
    };
  }
  const elMotor = () => (motor.current ??= crearMotor());

  // Si quedó prendido la última vez, se prende solo al abrir la app.
  const prender = useRef(async () => {});
  useEffect(() => {
    prender.current = async () => {
      if (await elMotor().oido.encender()) localStorage.setItem(GUARDADO, "si");
    };
  });
  useEffect(() => {
    if (localStorage.getItem(GUARDADO) === "si" && puedeEsperarLlamado()) void prender.current();
    // El sonido necesita un toque previo en la página: cualquiera sirve.
    const despertar = () => motor.current?.oido.despertarAudio();
    window.addEventListener("pointerdown", despertar);
    window.addEventListener("keydown", despertar);
    return () => {
      window.removeEventListener("pointerdown", despertar);
      window.removeEventListener("keydown", despertar);
      motor.current?.apagar();
      motor.current = null;
    };
  }, []);

  if (!enNavegador || !hayMicrofono()) return null;
  const esperaLlamado = puedeEsperarLlamado();

  async function tocar() {
    const m = elMotor();
    m.oido.despertarAudio();
    setError(null);
    if (enCharla) return m.cortar();
    if (esperaLlamado && estado === "apagado") return void (await prender.current());
    setDicho("");
    m.oido.escucharTurno();
  }
  function apagar() {
    localStorage.removeItem(GUARDADO);
    motor.current?.apagar();
    setError(null);
  }

  const prendido = estado !== "apagado";
  const preguntaSiNo = vista.fase === "confirmar" || vista.fase === "anular";

  return (
    <div
      className={
        "fixed bottom-5 left-4 z-[60] flex max-w-[calc(100vw-2rem)] flex-col items-start gap-2 escritorio:left-28 " +
        (ventaAbierta && !enCharla ? "max-escritorio:hidden" : "")
      }
    >
      {(enCharla || error) && (
        <div role="status" className="w-80 max-w-full rounded-superficie border border-linea bg-tarjeta p-4 shadow-xl">
          {error && <p className="mb-2 text-sm text-deuda">{error}</p>}
          {enCharla && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">
                {estado === "oyendo" ? "Te escucho…" : estado === "hablando" ? "Claudio" : "Un segundo…"}
              </p>
              <p className="mt-1 text-base font-medium leading-snug">
                {estado === "hablando" ? dicho : parcial || (estado === "oyendo" ? "Hablá tranquilo, espero a que termines." : "")}
              </p>
              {vista.lineas.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-linea pt-2 text-sm">
                  {vista.lineas.map((l) => (
                    <li key={l.producto.id} className="flex justify-between gap-3">
                      <span>
                        {l.cantidad} × {l.producto.nombre}
                      </span>
                    </li>
                  ))}
                  <li className="cifra flex justify-between gap-3 pt-1 font-semibold">
                    <span>Total{vista.medio ? ` ${MEDIO[vista.medio]}` : ""}</span>
                    <TotalDeVoz charla={vista} productos={productos} combos={combos} />
                  </li>
                </ul>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {preguntaSiNo && <Boton onClick={() => elMotor().responder("dale")}>Sí, dale</Boton>}
                {vista.fase === "medio" && (
                  <>
                    <Boton onClick={() => elMotor().responder("efectivo")}>Efectivo</Boton>
                    <Boton variante="secundario" onClick={() => elMotor().responder("mercado pago")}>Mercado Pago</Boton>
                  </>
                )}
                {estado === "oyendo" && !preguntaSiNo && vista.fase !== "medio" && (
                  <Boton variante="secundario" onClick={() => elMotor().oido.terminarTurno()}>Listo</Boton>
                )}
                <Boton variante="texto" onClick={() => elMotor().cortar()}>Cancelar</Boton>
              </div>
            </>
          )}
        </div>
      )}
      <div className="flex items-center gap-1 rounded-full border border-linea bg-tarjeta p-1 shadow-lg">
        <button
          type="button"
          onClick={() => void tocar()}
          title={prendido ? "Decí «Claudio…» o tocá para hablarle" : "Anotar ventas hablando"}
          className="flex min-h-control-m items-center gap-2 rounded-full px-3 text-sm font-medium hover:bg-papel-hondo"
        >
          <span
            aria-hidden
            className={
              "h-2.5 w-2.5 rounded-full " +
              (estado === "oyendo"
                ? "bg-acento [animation:pulso-grabando_1.2s_ease-in-out_infinite]"
                : prendido
                  ? "bg-pago"
                  : "bg-linea-fuerte")
            }
          />
          {estado === "oyendo" ? "Escuchando" : pensando > 0 ? "Pensando la respuesta…" : prendido ? "Claudio te escucha" : esperaLlamado ? "Prender a Claudio" : "Claudio"}
        </button>
        {prendido && esperaLlamado && (
          <button
            type="button"
            onClick={apagar}
            aria-label="Apagar el micrófono de Claudio"
            className="min-h-control-m rounded-full px-3 text-xs text-tinta-suave hover:bg-papel-hondo"
          >
            Apagar
          </button>
        )}
      </div>
    </div>
  );
}

function TotalDeVoz({ charla, productos, combos }: { charla: Charla<Vendible>; productos: ProductoVendible[]; combos: Combo[] }) {
  const porId = new Map<string, Vendible>(productos.map((p) => [p.id, p]));
  return <span>{formatearCentavos(armarVenta(charla, porId, combos).total)}</span>;
}
