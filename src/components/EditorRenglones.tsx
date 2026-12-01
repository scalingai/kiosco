"use client";

import { useEffect, useRef } from "react";
import {
  contenidoTotal,
  costoConIva,
  costoDeReferencia,
  formatearContenido,
  MARGEN_SUGERIDO_MILESIMAS,
  MILESIMAS,
  precioSugerido,
  renglonVacio,
  renglonesCargados,
  netoDelRenglon,
  totalDelRenglon,
  type ModoPrecio,
  type RenglonBorrador,
} from "@/lib/negocio";
import SelectorNombre from "@/components/SelectorNombre";
import { normalizarNombre } from "@/lib/nombres";
import {
  centavosAPesos,
  formatearCentavos,
  parsearMonto,
} from "@/lib/plata";

type Producto = {
  id: string;
  nombre: string;
  /** lo que hoy dice la góndola; null si nunca se le puso precio */
  precioVentaCentavos: number | null;
  multiplicadorMilesimas: number | null;
};

type Cuentas = {
  total: number;
  costo: { centavos: number; porCada: string } | null;
  real: number | null;
  /** lo que la app propone cobrar, con el multiplicador que haya */
  sugerido: number | null;
  importeCentavos: number | null;
  descuentoCentavos: number | null;
  /** lo que de verdad se pagó por el renglón: importe menos descuento */
  netoCentavos: number | null;
  /** en milésimas: el del renglón, el del producto, o el general */
  multiplicador: number;
  /** lo que ese producto costaba en la góndola hasta hoy */
  precioAnterior: number | null;
};

// Mismo alto que el resto de los campos de la app (40px, ver globals.css).
const CAMPO =
  "min-h-control-m rounded-control border border-linea bg-white px-2 text-sm";

/**
 * Los renglones de la factura del proveedor.
 *
 * La factura ES una tabla, así que en pantalla grande se carga como una tabla:
 * las columnas se leen de arriba abajo y los números quedan alineados, que es
 * como se controla contra el papel. En el celular no entra —seis columnas en
 * 375px no se pueden tocar— y ahí cada renglón se apila. Son los mismos campos.
 */
export default function EditorRenglones({
  renglones,
  onCambio,
  productos,
  enBlanco,
}: {
  renglones: RenglonBorrador[];
  onCambio: (renglones: RenglonBorrador[]) => void;
  /** los que ya existen, para no crear "coca cola" al lado de "Coca-Cola" */
  productos: Producto[];
  /** con factura el costo real es el importe por 1,21 */
  enBlanco: boolean;
}) {
  function editar(indice: number, cambio: Partial<RenglonBorrador>) {
    onCambio(renglones.map((r, n) => (n === indice ? { ...r, ...cambio } : r)));
  }

  function sacar(indice: number) {
    const quedan = renglones.filter((_, n) => n !== indice);
    onCambio(quedan.length ? quedan : [renglonVacio()]);
  }

  /*
   * El teclado. Una factura de treinta renglones se carga con Enter, no con
   * el dedo: Enter pasa al próximo campo que importa (producto → bultos →
   * trae → precio → venta) y desde la venta abre el renglón siguiente con el
   * foco en el producto.
   *
   * Sin esto, Enter MANDABA LA COMPRA ENTERA: en el teclado numérico del
   * celular la tecla de abajo a la derecha es "Ir", y se tocaba buscando pasar
   * al campo de al lado. La compra salía con la mitad de los renglones.
   *
   * El descuento, el multiplicador y el "por bulto / total" quedan fuera del
   * recorrido a propósito: se usan en un renglón de cada diez y pasar por
   * ellos en los otros nueve es tocar Enter de más. Se llega con Tab o tocando.
   */
  const raiz = useRef<HTMLDivElement>(null);
  const focoPendiente = useRef<{ indice: number; enTabla: boolean } | null>(
    null,
  );

  // Después de agregar un renglón, el foco va a su producto. Tiene que ser
  // después del render: antes el input todavía no existe.
  useEffect(() => {
    const pendiente = focoPendiente.current;
    if (!pendiente || !raiz.current) return;
    focoPendiente.current = null;
    enfocarRenglon(pendiente.indice, pendiente.enTabla);
  });

  /** La tabla y las tarjetas están las dos en el DOM; se enfoca la que se ve. */
  function enfocarRenglon(indice: number, enTabla: boolean) {
    const fila = raiz.current?.querySelector<HTMLElement>(
      `${enTabla ? "tr" : "li"}[data-renglon="${indice}"]`,
    );
    fila?.querySelector<HTMLInputElement>("input")?.focus();
  }

  function agregarRenglon(enTabla: boolean) {
    focoPendiente.current = { indice: renglones.length, enTabla };
    onCambio([...renglones, renglonVacio()]);
  }

  function alTeclear(evento: React.KeyboardEvent<HTMLDivElement>) {
    // El selector de producto usa el Enter para elegir de su lista: si ya lo
    // atendió, no es nuestro.
    if (evento.key !== "Enter" || evento.defaultPrevented) return;
    const campo = evento.target as HTMLElement;
    if (campo.tagName !== "INPUT") return;
    const fila = campo.closest<HTMLElement>("[data-renglon]");
    if (!fila) return;
    evento.preventDefault();

    const pasos = [
      ...fila.querySelectorAll<HTMLInputElement>("input[data-paso]"),
    ];
    const siguiente = pasos.find(
      (p) =>
        campo.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    if (siguiente) {
      siguiente.focus();
      siguiente.select();
      return;
    }

    const indice = Number(fila.dataset.renglon);
    const enTabla = fila.tagName === "TR";
    if (indice + 1 < renglones.length) {
      enfocarRenglon(indice + 1, enTabla);
      return;
    }
    // En el último renglón vacío, Enter no agrega otro vacío más: la factura
    // se terminó, y apilar renglones en blanco no ayuda a nadie.
    const actual = renglones[indice];
    if (!actual.descripcion.trim() && !actual.importe.trim()) return;
    agregarRenglon(enTabla);
  }

  /*
   * El último multiplicador tecleado en esta factura. Se lee de los renglones
   * y no de un estado aparte: así no hay dos verdades que puedan discrepar.
   */
  const ultimoUsado = (() => {
    for (let i = renglones.length - 1; i >= 0; i--) {
      const escrito = renglones[i].multiplicador.trim();
      if (!escrito) continue;
      const numero = Number(escrito.replace(",", "."));
      if (Number.isFinite(numero) && numero >= 1 && numero <= 10) {
        return Math.round(numero * MILESIMAS);
      }
    }
    return null;
  })();

  /** Lo mismo que hace el servidor, pero con lo tipeado, para mostrarlo al vuelo. */
  function cuentas(renglon: RenglonBorrador): Cuentas {
    const cantidad = Number(renglon.cantidad) || 1;
    const porBulto = Number(renglon.unidadesPorBulto) || 1;
    const escrito = renglon.importe.trim()
      ? parsearMonto(renglon.importe)
      : null;
    // Lo que se guarda es el total; si el precio vino por bulto, se multiplica.
    const importeCentavos = totalDelRenglon(escrito, cantidad, renglon.modo);
    const descuentoCentavos = renglon.descuento.trim()
      ? parsearMonto(renglon.descuento)
      : null;
    const costo = costoDeReferencia({
      cantidad,
      unidadesPorBulto: porBulto,
      // Al proveedor se le compran unidades; los ml del envase son del producto.
      unidad: "un",
      importeCentavos,
      descuentoCentavos,
    });
    // El costo de la factura no es lo que sale: en blanco hay que sumarle IVA.
    const real = costo ? costoConIva(costo.centavos, enBlanco) : null;
    const producto = productoDe(renglon.descripcion);
    const multiplicador = multiplicadorDe(renglon, producto);
    return {
      total: contenidoTotal(cantidad, porBulto),
      costo,
      real,
      sugerido: real != null ? precioSugerido(real, multiplicador) : null,
      importeCentavos,
      descuentoCentavos,
      netoCentavos: netoDelRenglon({ importeCentavos, descuentoCentavos }),
      multiplicador,
      precioAnterior: producto?.precioVentaCentavos ?? null,
    };
  }

  /** El producto del catálogo que corresponde a lo escrito, si existe. */
  function productoDe(nombre: string): Producto | null {
    const limpio = normalizarNombre(nombre);
    if (!limpio) return null;
    return (
      productos.find((p) => normalizarNombre(p.nombre) === limpio) ?? null
    );
  }

  /**
   * Con qué multiplicador trabajar, en orden: el que escribiste en el renglón,
   * el que ese producto tiene guardado, el último que usaste en esta misma
   * factura, y recién ahí el 1,4 de la casa.
   *
   * El "último usado" está porque una factura suele ser todo del mismo rubro:
   * si arrancaste poniendo 1,3 a las gaseosas, las diez siguientes también van
   * a 1,3 y no tiene sentido escribirlo diez veces.
   */
  function multiplicadorDe(
    renglon: RenglonBorrador,
    producto: Producto | null,
  ): number {
    if (renglon.multiplicador.trim()) {
      const numero = Number(renglon.multiplicador.trim().replace(",", "."));
      if (Number.isFinite(numero) && numero >= 1 && numero <= 10) {
        return Math.round(numero * MILESIMAS);
      }
    }
    if (producto?.multiplicadorMilesimas != null) {
      return producto.multiplicadorMilesimas;
    }
    return ultimoUsado ?? MARGEN_SUGERIDO_MILESIMAS;
  }

  /**
   * Si el nombre tipeado todavía no existe, se avisa. No frena nada —hay que
   * poder comprar algo por primera vez— pero es lo que evita terminar con el
   * mismo producto escrito de tres formas.
   */
  function esNuevo(nombre: string): boolean {
    const limpio = normalizarNombre(nombre);
    if (!limpio) return false;
    return !productos.some((p) => normalizarNombre(p.nombre) === limpio);
  }

  const cargados = renglonesCargados(renglones);
  const sinImporte = cargados.filter((r) => !r.importe.trim()).length;

  /*
   * Los campos se comparten entre la tabla y las tarjetas: un solo lugar donde
   * cambiarlos si mañana hay que agregar una columna.
   *
   * Son funciones que devuelven JSX y NO componentes. Un componente definido
   * adentro del render es un tipo nuevo en cada tecleo, así que React desmonta
   * el input y lo vuelve a montar: se pierde el foco letra por letra y no se
   * puede escribir nada.
   */

  const campoProducto = (i: number) => (
    <SelectorNombre
      valor={renglones[i].descripcion}
      alCambiar={(texto) => {
        /*
         * Al elegir uno que ya existe se traen SU precio y SU multiplicador.
         * Es lo que hace que el renglón muestre "antes valía $2.900" en vez de
         * un campo en blanco: sin el precio viejo no hay con qué comparar.
         */
        const elegido = productoDe(texto);
        editar(i, {
          descripcion: texto,
          ...(elegido?.precioVentaCentavos != null
            ? { precioVenta: String(centavosAPesos(elegido.precioVentaCentavos)) }
            : {}),
          ...(elegido?.multiplicadorMilesimas != null
            ? {
                multiplicador: String(
                  elegido.multiplicadorMilesimas / MILESIMAS,
                ).replace(".", ","),
              }
            : {}),
        });
      }}
      opciones={productos}
      queEs="Producto"
      placeholder="producto"
      etiquetaAria="Producto"
    />
  );

  /**
   * El descuento del renglón. La nota aparece sólo cuando hay un descuento
   * puesto: un campo de texto vacío en cada fila es ruido en una tabla que ya
   * tiene nueve columnas, y esto se usa en una compra de cada diez.
   */
  const campoDescuento = (i: number) => (
    <>
      <input
        value={renglones[i].descuento}
        inputMode="decimal"
        placeholder="—"
        aria-label="Descuento del renglón"
        onChange={(e) => editar(i, { descuento: e.target.value })}
        className={CAMPO + " cifra w-full text-right"}
      />
      {renglones[i].descuento.trim() && (
        <input
          value={renglones[i].descuentoNota}
          placeholder="por qué"
          aria-label="Por qué el descuento"
          onChange={(e) => editar(i, { descuentoNota: e.target.value })}
          className="mt-1 w-full rounded-lg border border-linea bg-white px-2 py-1 text-xs"
        />
      )}
    </>
  );

  const campoMultiplicador = (i: number, c: Cuentas) => (
    <input
      value={renglones[i].multiplicador}
      inputMode="decimal"
      aria-label="Multiplicador del margen"
      placeholder={String(c.multiplicador / MILESIMAS).replace(".", ",")}
      onChange={(e) => editar(i, { multiplicador: e.target.value })}
      className={CAMPO + " cifra w-full text-center"}
    />
  );

  const campoPrecioVenta = (i: number, c: Cuentas) => (
    <input
      value={renglones[i].precioVenta}
      inputMode="decimal"
      aria-label="A cuánto lo vendés"
      data-paso
      enterKeyHint="next"
      /*
       * Primero lo que sugiere el costo de HOY, y si todavía no cargaste el
       * importe, lo que ese producto vale hoy en la góndola. Un "—" no dice
       * nada: el precio anterior es el punto de partida real, porque la mayoría
       * de las veces no se toca.
       */
      placeholder={
        c.sugerido != null
          ? String(centavosAPesos(c.sugerido))
          : c.precioAnterior != null
            ? String(centavosAPesos(c.precioAnterior))
            : "—"
      }
      onChange={(e) => editar(i, { precioVenta: e.target.value })}
      className={CAMPO + " cifra w-full text-right"}
    />
  );

  /**
   * Qué cambia respecto de lo que ese producto valía hasta hoy.
   *
   * Es el aviso que pidió Agus: el precio de venta puede cambiar entre una
   * compra y la otra, y si nadie lo dice se cambia sin querer. Muestra la
   * diferencia contra la góndola, no contra el sugerido.
   */
  const avisoDeCambio = (i: number, c: Cuentas) => {
    const escrito = renglones[i].precioVenta.trim();
    if (!escrito || c.precioAnterior == null) return null;
    const nuevo = parsearMonto(escrito);
    if (nuevo == null || nuevo === c.precioAnterior) return null;

    const diferencia = nuevo - c.precioAnterior;
    const porciento = Math.round((diferencia / c.precioAnterior) * 100);
    return (
      <span className="block text-right text-xs text-deuda">
        antes {formatearCentavos(c.precioAnterior)} ({diferencia > 0 ? "+" : "−"}
        {Math.abs(porciento)}%)
      </span>
    );
  };

  /**
   * Debajo del precio de venta: qué va a pasar con lo que hay escrito.
   *
   * El campo vacío muestra el sugerido como placeholder, y un placeholder se
   * confunde con un valor: parecía que el precio ya estaba puesto y no lo
   * estaba. Ahora lo dice —"queda en $X" o "sin precio"— y el sugerido se
   * pone con un toque en vez de tipearlo.
   */
  const ayudaPrecio = (i: number, c: Cuentas) => {
    if (renglones[i].precioVenta.trim()) return avisoDeCambio(i, c);
    const usarSugerido =
      c.sugerido != null && c.sugerido !== c.precioAnterior ? (
        <button
          type="button"
          onClick={() =>
            editar(i, { precioVenta: String(centavosAPesos(c.sugerido!)) })
          }
          className="text-acento underline underline-offset-2"
        >
          usar {formatearCentavos(c.sugerido)}
        </button>
      ) : null;
    return (
      <span className="mt-0.5 flex flex-wrap justify-end gap-x-2 text-right text-[0.7rem] text-tinta-suave">
        <span>
          {c.precioAnterior != null
            ? `queda en ${formatearCentavos(c.precioAnterior)}`
            : renglones[i].descripcion.trim()
              ? "sin precio"
              : null}
        </span>
        {usarSugerido}
      </span>
    );
  };

  /** Un campo con su nombre arriba, chiquito: para las tarjetas del celular. */
  const rotulo = (texto: string, campo: React.ReactNode) => (
    <label className="block min-w-0">
      <span className="mb-0.5 block truncate text-[0.65rem] text-tinta-suave">
        {texto}
      </span>
      {campo}
    </label>
  );

  const campoBultos = (i: number) => (
    <input
      value={renglones[i].cantidad}
      inputMode="numeric"
      aria-label="Cuántos bultos"
      data-paso
      enterKeyHint="next"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => editar(i, { cantidad: e.target.value })}
      className={CAMPO + " cifra w-full text-center"}
    />
  );

  const campoPorBulto = (i: number) => (
    <input
      value={renglones[i].unidadesPorBulto}
      inputMode="numeric"
      aria-label="Cuánto trae cada bulto"
      data-paso
      enterKeyHint="next"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => editar(i, { unidadesPorBulto: e.target.value })}
      className={CAMPO + " cifra w-full text-center"}
    />
  );

  /**
   * Cómo leer el importe. Cuando el bulto trae 1 se dice "por unidad": es lo
   * mismo, pero "por bulto" al lado de un producto suelto se lee como un error.
   */
  const campoModo = (i: number) => (
    <select
      value={renglones[i].modo}
      aria-label="El importe es por bulto o el total"
      onChange={(e) => editar(i, { modo: e.target.value as ModoPrecio })}
      className={CAMPO + " w-full"}
    >
      <option value="bulto">
        {(Number(renglones[i].unidadesPorBulto) || 1) > 1
          ? "por bulto"
          : "por unidad"}
      </option>
      <option value="total">total</option>
    </select>
  );

  const campoImporte = (i: number) => (
    <input
      value={renglones[i].importe}
      inputMode="decimal"
      placeholder={renglones[i].modo === "bulto" ? "precio" : "total"}
      aria-label="Importe del renglón"
      data-paso
      enterKeyHint="next"
      onChange={(e) => editar(i, { importe: e.target.value })}
      className={CAMPO + " cifra w-full text-right"}
    />
  );

  const botonSacar = (i: number) => (
    <button
      type="button"
      onClick={() => sacar(i)}
      aria-label="Sacar este renglón"
      className="rounded-lg px-1.5 py-2 text-lg leading-none text-tinta-suave"
    >
      ×
    </button>
  );

  /**
   * Cuánto sale UNA unidad. El "a cuánto venderlo" ya no vive acá: pasó a ser
   * un campo editable, porque el precio se decide en este momento y mirarlo
   * sin poder tocarlo obligaba a ir a otra pantalla.
   */
  const columnaCosto = (c: Cuentas, renglon: RenglonBorrador) => {
    if (!c.costo || c.real == null) {
      return <span className="text-xs text-tinta-suave">—</span>;
    }
    // Con el precio por bulto, el total del renglón es una multiplicación que
    // el proveedor ya hizo en su papel: mostrarlo es lo que deja controlarlo.
    const multiplica =
      renglon.modo === "bulto" &&
      (Number(renglon.cantidad) || 1) > 1 &&
      c.importeCentavos != null;
    return (
      <span className="block text-right">
        {multiplica && (
          <span className="cifra block text-xs text-tinta-suave">
            total {formatearCentavos(c.importeCentavos!)}
          </span>
        )}
        {c.descuentoCentavos != null && c.netoCentavos != null && (
          <span className="cifra block text-xs text-pago">
            queda {formatearCentavos(c.netoCentavos)}
          </span>
        )}
        <span className="cifra block text-sm">{formatearCentavos(c.real)}</span>
      </span>
    );
  };

  const encabezado = "px-1 pb-1 text-left text-xs font-normal text-tinta-suave";

  return (
    <div ref={raiz} onKeyDown={alTeclear}>
      {/* ── Pantalla grande: la factura tal como está escrita ── */}
      <table className="mt-1 hidden w-full border-collapse sm:table">
        <thead>
          <tr>
            <th className={encabezado}>Producto</th>
            <th className={encabezado + " w-14 text-center"}>Bultos</th>
            <th className={encabezado + " w-16 text-center"}>Trae</th>
            <th className={encabezado + " w-28"}>Precio</th>
            <th className={encabezado + " w-24 text-right"}>Importe</th>
            <th className={encabezado + " w-20 text-right"}>Desc.</th>
            <th className={encabezado + " w-24 text-right"}>
              {enBlanco ? "Costo c/IVA" : "Costo"}
            </th>
            <th
              className={encabezado + " w-14 text-center"}
              title="Por cuánto se multiplica el costo para sugerir el precio"
            >
              Mult.
            </th>
            <th className={encabezado + " w-28 text-right"}>Venta</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {renglones.map((renglon, i) => {
            const c = cuentas(renglon);
            const nuevo = esNuevo(renglon.descripcion);
            return (
              <tr key={i} data-renglon={i} className="align-top">
                <td className="p-1">
                  {campoProducto(i)}
                  {nuevo && (
                    <span className="mt-1 block text-xs text-tinta-suave">
                      Es nuevo: se agrega al stock.
                    </span>
                  )}
                </td>
                <td className="p-1">
                  {campoBultos(i)}
                </td>
                <td className="p-1">
                  {campoPorBulto(i)}
                </td>
                <td className="p-1">
                  {campoModo(i)}
                </td>
                <td className="p-1">
                  {campoImporte(i)}
                </td>
                <td className="p-1">
                  {campoDescuento(i)}
                </td>
                <td className="p-1 pt-3">
                  {columnaCosto(c, renglon)}
                </td>
                <td className="p-1">
                  {campoMultiplicador(i, c)}
                </td>
                <td className="p-1">
                  {campoPrecioVenta(i, c)}
                  {ayudaPrecio(i, c)}
                </td>
                <td className="p-1 text-right">
                  {botonSacar(i)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* ── Celular: los mismos campos, apilados ── */}
      <ul className="mt-1 space-y-2 sm:hidden">
        {renglones.map((renglon, i) => {
          const c = cuentas(renglon);
          const nuevo = esNuevo(renglon.descripcion);
          const porBulto = (Number(renglon.unidadesPorBulto) || 1) > 1;
          return (
            <li
              key={i}
              data-renglon={i}
              className="rounded-xl border border-linea bg-tarjeta px-2.5 py-2"
            >
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  {campoProducto(i)}
                  {nuevo && (
                    <span className="mt-1 block text-xs text-tinta-suave">
                      Es nuevo: se va a agregar al stock. Si ya lo tenías,
                      elegilo de la lista para no duplicarlo.
                    </span>
                  )}
                </span>
                <span className="shrink-0">
                  {botonSacar(i)}
                </span>
              </div>

              {/*
                Cada campo con su rótulo. En la tarjeta no hay encabezado de
                columna arriba, y sin rótulo un "1" y otro "1" uno al lado del
                otro no dicen cuál es el bulto y cuál lo que trae.
              */}
              <div className="mt-2 grid grid-cols-[3.5rem_auto_4rem_minmax(0,1fr)] items-end gap-x-1.5">
                {rotulo("Bultos", campoBultos(i))}
                <span className="pb-2.5 text-xs text-tinta-suave">×</span>
                {rotulo("Trae c/u", campoPorBulto(i))}
                {rotulo("El precio es", campoModo(i))}
              </div>

              <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_6rem] items-start gap-x-1.5">
                {rotulo(
                  renglon.modo === "total"
                    ? "Total del renglón"
                    : porBulto
                      ? "Precio del bulto"
                      : "Precio de la unidad",
                  campoImporte(i),
                )}
                {rotulo("Descuento", campoDescuento(i))}
              </div>

              {/* La cuenta que importa, grande: lo que sale UNA unidad. */}
              <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 rounded-lg bg-papel-hondo px-2 py-1.5 text-xs text-tinta-suave">
                {c.costo && c.real != null ? (
                  <>
                    <span>Cada una sale</span>
                    <span className="cifra text-sm font-medium text-tinta">
                      {formatearCentavos(c.real)}
                    </span>
                    <span>
                      {enBlanco
                        ? `con IVA (factura ${formatearCentavos(c.costo.centavos)})`
                        : "en negro, sin IVA"}
                    </span>
                    <span className="basis-full">
                      {formatearContenido(c.total, "un")}
                      {renglon.modo === "bulto" &&
                        c.importeCentavos != null &&
                        (Number(renglon.cantidad) || 1) > 1 && (
                          <>
                            {" · renglón "}
                            <span className="cifra">
                              {formatearCentavos(c.importeCentavos)}
                            </span>
                          </>
                        )}
                      {c.descuentoCentavos != null && c.netoCentavos != null && (
                        <>
                          {" · con descuento "}
                          <span className="cifra text-pago">
                            {formatearCentavos(c.netoCentavos)}
                          </span>
                        </>
                      )}
                    </span>
                  </>
                ) : (
                  <span>
                    {formatearContenido(c.total, "un")} · poné el precio y te
                    digo a cuánto sale cada una
                  </span>
                )}
              </p>

              {/* El precio se decide con la mercadería en la mano, así que en
                  el celular también tiene que estar acá y no en otra pantalla. */}
              <div className="mt-1.5 grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-x-1.5">
                {rotulo("Mult.", campoMultiplicador(i, c))}
                {rotulo(
                  "Lo vendo a",
                  <>
                    {campoPrecioVenta(i, c)}
                    {ayudaPrecio(i, c)}
                  </>,
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Se toca una vez por renglón de la factura, así que es un botón de
          verdad y no un link de 12px: en el mostrador se aprieta con el pulgar
          y con una caja en la otra mano. */}
      <button
        type="button"
        onClick={() =>
          agregarRenglon(window.matchMedia("(min-width: 640px)").matches)
        }
        className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-linea bg-white px-3.5 py-2 text-sm text-acento transition-colors hover:border-acento hover:bg-papel-hondo"
      >
        <span aria-hidden className="text-base leading-none">
          +
        </span>
        otro producto
      </button>

      {sinImporte > 0 && (
        <p className="mt-2 text-xs text-tinta-suave">
          {sinImporte === 1
            ? "1 renglón sin importe."
            : sinImporte + " renglones sin importe."}{" "}
          Si no ponés el total de la factura, no suman al costo.
        </p>
      )}
    </div>
  );
}
