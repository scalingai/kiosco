import type { Metadata } from "next";
import CabeceraVentas from "@/components/CabeceraVentas";
import BotonCargarCobro from "@/components/BotonCargarCobro";
import FormSucursal from "@/components/FormSucursal";
import Planilla from "@/components/Planilla";
import TarjetaSucursal from "@/components/TarjetaSucursal";
import Tabla, { Nada, type Columna } from "@/components/Tabla";
import Tira from "@/components/Tira";
import Aviso from "@/components/ui/Aviso";
import type { CobroLeido } from "@/lib/conciliacion";
import { leerConciliacionDia, type VentaCruzada } from "@/lib/conciliacion-dia";
import { leerFecha, leerPeriodo, resolverRango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { listarSucursales } from "@/lib/sucursales";
import { contarDeudores } from "@/lib/ventas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mercado Pago — El Osito" };

function uno(valor: string | string[] | undefined): string | undefined {
  return Array.isArray(valor) ? valor[0] : valor;
}

const HORA = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });

const colCobro: Columna<CobroLeido>[] = [
  { clave: "hora", titulo: "Hora", ancho: "w-24", celda: (c) => <span className="cifra">{HORA.format(c.fechaEn)}</span> },
  { clave: "quien", titulo: "Quién pagó", ancho: "min-w-40", celda: (c) => c.pagadorNombre ?? <Nada /> },
  {
    clave: "tipo",
    titulo: "Cómo",
    celda: (c) => (c.referenciaExterna ? "QR" : c.tipo === "money_transfer" || c.medio === "account_money" ? "Transferencia" : (c.medio ?? <Nada />)),
  },
  {
    clave: "monto",
    titulo: "Monto",
    numerica: true,
    celda: (c) => formatearCentavos(c.montoCentavos),
    total: (cs) => formatearCentavos(cs.reduce((t, c) => t + c.montoCentavos, 0)),
  },
];

const colVenta: Columna<VentaCruzada>[] = [
  { clave: "hora", titulo: "Hora", ancho: "w-24", celda: (v) => <span className="cifra">{HORA.format(v.cuando)}</span> },
  { clave: "detalle", titulo: "Detalle", ancho: "min-w-48", celda: (v) => v.detalle ?? <Nada /> },
  {
    clave: "monto",
    titulo: "Por MP / banco",
    numerica: true,
    celda: (v) => formatearCentavos(v.montoCentavos),
    total: (vs) => formatearCentavos(vs.reduce((t, v) => t + v.montoCentavos, 0)),
  },
];

type Par = { venta: VentaCruzada; cobro: CobroLeido };

const colPar: Columna<Par>[] = [
  { clave: "hora", titulo: "Venta", ancho: "w-24", celda: (p) => <span className="cifra">{HORA.format(p.venta.cuando)}</span> },
  { clave: "detalle", titulo: "Detalle", ancho: "min-w-48", celda: (p) => p.venta.detalle ?? <Nada /> },
  { clave: "cobro", titulo: "Cobro", ancho: "w-24", celda: (p) => <span className="cifra">{HORA.format(p.cobro.fechaEn)}</span> },
  { clave: "quien", titulo: "Quién pagó", celda: (p) => p.cobro.pagadorNombre ?? <Nada /> },
  { clave: "monto", titulo: "Monto", numerica: true, celda: (p) => formatearCentavos(p.venta.montoCentavos) },
];

/**
 * Lo que entró a Mercado Pago contra lo que se cargó como cobrado por MP o
 * banco, día por día. Las dos listas de abajo son lo que hay que mirar: plata
 * que entró sin venta (no se cargó, o se cargó como efectivo) y ventas que
 * dicen MP sin que se vea la plata.
 */
export default async function Conciliacion({
  searchParams,
}: PageProps<"/ventas/conciliacion">) {
  const params = await searchParams;
  const rango = resolverRango(leerPeriodo(uno(params.periodo)), leerFecha(uno(params.fecha)));
  const [deben, locales] = await Promise.all([contarDeudores(), listarSucursales()]);
  const sinConectar = locales.filter((l) => !l.conectada);

  // Conectar la cuenta vive acá y no en una entrada más del menú: es donde
  // uno viene a buscarla cuando la conciliación dice que no hay cuenta.
  const conexion =
    locales.length === 0 ? (
      <Planilla titulo="Conectá Mercado Pago">
        <p className="mb-3 text-sm text-tinta-suave">
          Primero poné el nombre del local; después aparece el botón para conectar la cuenta.
        </p>
        <div className="pb-3">
          <FormSucursal />
        </div>
      </Planilla>
    ) : sinConectar.length > 0 ? (
      <ul className="space-y-3">
        {sinConectar.map((l) => (
          <li key={l.id}>
            <TarjetaSucursal sucursal={l} />
          </li>
        ))}
      </ul>
    ) : null;

  if (rango.periodo !== "dia") {
    return (
      <div className="space-y-3">
        <CabeceraVentas rango={rango} activa="/ventas/conciliacion" deben={deben} />
        {conexion}
        <Aviso>La conciliación se hace día por día: elegí «Día» arriba.</Aviso>
      </div>
    );
  }

  const c = await leerConciliacionDia(rango);
  const diferencia = c.entroCentavos - c.cargadoCentavos;

  return (
    <div className="space-y-3">
      <CabeceraVentas rango={rango} activa="/ventas/conciliacion" deben={deben} />

      {conexion}
      {c.errores.map((e) => (
        <Aviso key={e} tono="error">No se pudo leer Mercado Pago — {e}</Aviso>
      ))}

      <Tira
        datos={[
          { etiqueta: "Entró a Mercado Pago", valor: formatearCentavos(c.entroCentavos) },
          { etiqueta: "Cargado como MP / banco", valor: formatearCentavos(c.cargadoCentavos) },
          { etiqueta: "Cruzadas", valor: c.pareadas.length, tono: "pago" },
          {
            etiqueta: "Para revisar",
            valor: c.cobrosSinVenta.length + c.ventasSinCobro.length,
            tono: c.cobrosSinVenta.length + c.ventasSinCobro.length > 0 ? "deuda" : "suave",
          },
        ]}
        destacado={{
          etiqueta: "Diferencia",
          valor: `${diferencia > 0 ? "+" : diferencia < 0 ? "−" : ""}${formatearCentavos(Math.abs(diferencia))}`,
          pie: diferencia === 0 ? "cierra justo" : diferencia > 0 ? "entró más de lo cargado" : "se cargó más de lo que entró",
          tono: diferencia === 0 ? "pago" : "deuda",
        }}
      />

      {c.posibles.size > 0 && (
        <Aviso>
          {c.posibles.size} de los cobros sin venta tienen una venta en efectivo del mismo monto a
          la misma hora: seguramente se cobraron por transferencia y se cargaron como efectivo. Se
          corrigen desde la solapa Ventas, tocando la venta y cambiando el medio. Los demás, si no se
          anotaron, se cargan con «Cargar como venta».
        </Aviso>
      )}

      <Planilla titulo={`Entró y no hay venta (${c.cobrosSinVenta.length})`}>
        <Tabla
          columnas={[
            ...colCobro,
            {
              clave: "posible",
              titulo: "¿Será esta venta en efectivo?",
              ancho: "min-w-56",
              celda: (x) => {
                const v = c.posibles.get(x.mpId);
                return v ? (
                  <span>
                    <span className="cifra">{HORA.format(v.cuando)}</span> · {v.detalle ?? "venta suelta"}
                  </span>
                ) : (
                  <Nada />
                );
              },
            },
            {
              clave: "cargar",
              titulo: "",
              ancho: "w-36",
              // Si hay una venta en efectivo sospechosa, primero se corrige esa:
              // cargar otra duplicaría la venta.
              celda: (x) => (c.posibles.has(x.mpId) ? <Nada /> : <BotonCargarCobro mpId={x.mpId} />),
            },
          ]}
          filas={c.cobrosSinVenta}
          claveDe={(x) => x.mpId}
          vacio="Todo lo que entró tiene su venta."
        />
      </Planilla>

      <Planilla titulo={`Dice MP / banco y no se ve la plata (${c.ventasSinCobro.length})`}>
        <Tabla
          columnas={colVenta}
          filas={c.ventasSinCobro}
          claveDe={(x) => x.id}
          vacio="Todas las ventas por MP o banco tienen su cobro."
        />
      </Planilla>

      <Planilla titulo={`Cruzadas (${c.pareadas.length})`}>
        <Tabla
          columnas={colPar}
          filas={c.pareadas}
          claveDe={(p) => p.venta.id}
          vacio="Nada cruzado todavía."
        />
      </Planilla>

      <p className="text-xs text-tinta-suave">
        Se cruza por monto exacto y hora (media hora de margen), nunca por nombre. Una venta
        repartida entre efectivo y MP se compara por la parte de MP / banco. Las cuentas de
        banco que no son de Mercado Pago no se ven acá.
      </p>
    </div>
  );
}
