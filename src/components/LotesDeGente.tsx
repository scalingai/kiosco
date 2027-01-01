import type { ReactNode } from "react";
import Filas from "@/components/Filas";
import { fechaLarga } from "@/lib/fechas";
import { fijoPorDia, type GananciaLimpia, type PorPagar } from "@/lib/compromisos";
import { horarioDe, type DemandaEsperada, type LoteDeHoy, type ResumenDeLote } from "@/lib/lotes-cuentas";
import { formatearCentavos } from "@/lib/plata";

/* Los bloques del Inicio que salieron del pedido del 01/01: lotes, ganancia, pagos y demanda. */

const alPeso = (c: number) => `${c < 0 ? "−" : ""}${formatearCentavos(Math.round(Math.abs(c) / 100) * 100)}`;
const COMO = { paso: "ya pasó", ahora: "ahora", falta: "falta" } as const;

/** Cada lote del día: la barra es lo cobrado, la rayita lo que se esperaba. */
export function LotesDelDia({ lotes, raro }: { lotes: LoteDeHoy[]; raro?: string }) {
  const tope = Math.max(1, ...lotes.flatMap((l) => [l.cobradoCentavos, l.esperadoCentavos ?? 0]));
  return (
    <div className="py-1">
      <ul className="divide-y divide-linea">
        {lotes.map((l) => (
          <li key={l.lote.id} className="py-2.5" aria-current={l.estado === "ahora" ? "time" : undefined}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium">
                {l.lote.nombre}
                {l.estado === "ahora" && <span className="ml-2 rounded-full bg-acento px-2 py-0.5 text-[0.65rem] font-semibold text-white">ahora</span>}
              </span>
              <span className="cifra shrink-0 font-semibold">{l.estado === "falta" ? "—" : alPeso(l.cobradoCentavos)}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-xs text-tinta-suave">
              <span>{horarioDe(l.lote)} · {l.lote.motivo}</span>
              <span className="cifra-suelta">
                {l.estado !== "falta" && `${l.ventas} ${l.ventas === 1 ? "venta" : "ventas"}`}
                {!!l.esperadoCentavos && `${l.estado === "falta" ? "se esperan" : " · suele hacer"} ${alPeso(l.esperadoCentavos)}`}
              </span>
            </div>
            <span aria-hidden className="relative mt-1.5 block h-1.5 rounded-full bg-tinta/10">
              <span
                className={"crece-x absolute inset-y-0 left-0 rounded-full " + (l.estado === "ahora" ? "bg-acento" : "bg-tinta/60")}
                style={{ width: `${(l.cobradoCentavos / tope) * 100}%` }}
              />
              {!!l.esperadoCentavos && (
                <span className="absolute -inset-y-0.5 w-0.5 rounded bg-tinta" style={{ left: `calc(${(l.esperadoCentavos / tope) * 100}% - 2px)` }} />
              )}
            </span>
            <span className="sr-only">{COMO[l.estado]}</span>
          </li>
        ))}
      </ul>
      {raro && <p className="pb-2 text-xs text-tinta-suave">Hoy es {raro}: no se parece a ningún otro día, así que no digo cuánto se espera.</p>}
    </div>
  );
}

/** Todos los lotes de la semana, del que más deja por hora al que menos. */
export function TodosLosLotes({ lotes }: { lotes: ResumenDeLote[] }) {
  const xs = lotes.filter((l) => l.dias > 0).sort((a, b) => b.porHoraCentavos - a.porHoraCentavos);
  const tope = Math.max(1, ...xs.map((x) => x.porHoraCentavos));
  if (!xs.length) return <p className="py-3 text-sm text-tinta-suave">Todavía no hay días para comparar.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[0.8125rem] [&_td]:py-1.5 [&_td+td]:pl-3 [&_th]:py-1.5 [&_th]:font-medium [&_th+th]:pl-3">
        <thead className="text-xs text-tinta-suave">
          <tr className="text-right">
            <th className="text-left">Lote</th>
            <th>Cobrado</th>
            <th>Por hora</th>
            <th className="hidden sm:table-cell">Ganancia</th>
            <th className="hidden sm:table-cell">Ventas</th>
            <th className="hidden sm:table-cell">Cada una</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-linea">
          {xs.map((x) => (
            <tr key={x.lote.id} className="text-right align-top">
              <td className="text-left">
                {x.lote.nombre}
                <span className="block text-[0.7rem] text-tinta-suave">{horarioDe(x.lote)} · {x.dias} {x.dias === 1 ? "día" : "días"}</span>
              </td>
              <td className="cifra font-medium">{alPeso(x.cobradoCentavos)}</td>
              <td className="cifra">
                {alPeso(x.porHoraCentavos)}
                <span aria-hidden className="mt-1 block h-1 rounded-full bg-tinta/10">
                  <span className="crece-x ml-auto block h-full rounded-full bg-tinta/60" style={{ width: `${(x.porHoraCentavos / tope) * 100}%` }} />
                </span>
              </td>
              <td className="cifra hidden text-pago sm:table-cell">{alPeso(x.gananciaCentavos)}</td>
              <td className="cifra hidden sm:table-cell">{Math.round(x.ventas)}</td>
              <td className="cifra hidden sm:table-cell">{alPeso(x.ticketCentavos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** De lo cobrado a lo que queda: la resta entera, renglón por renglón. */
export function CuentaDeGanancia({
  g,
  cobradoCentavos,
  conCostoCentavos,
  costoCentavos,
  semana,
}: {
  g: GananciaLimpia;
  cobradoCentavos: number;
  conCostoCentavos: number;
  costoCentavos: number;
  /** los últimos 7 días cerrados */
  semana: GananciaLimpia;
}) {
  const sinCosto = cobradoCentavos - conCostoCentavos;
  const falta = g.empateCentavos != null ? g.empateCentavos - conCostoCentavos : null;
  const renglon = (nombre: string, valor: string, clase = "") => (
    <div className={"flex items-baseline justify-between gap-3 py-1.5 " + clase}>
      <dt>{nombre}</dt>
      <dd className="cifra">{valor}</dd>
    </div>
  );
  return (
    <div className="py-1 text-[0.8125rem]">
      <dl className="divide-y divide-linea">
        {renglon("Vendido con costo cargado", alPeso(conCostoCentavos))}
        {renglon("Lo que costó", `−${alPeso(costoCentavos)}`)}
        {renglon("Dejaron las ventas", alPeso(g.brutaCentavos), "font-semibold")}
        {renglon("Un día de alquiler y contador", `−${alPeso(g.fijoCentavos)}`)}
        {renglon("Otros gastos cargados hoy", g.gastosCentavos ? `−${alPeso(g.gastosCentavos)}` : "—")}
        {renglon("Queda limpio", alPeso(g.limpiaCentavos), "text-base font-semibold " + (g.limpiaCentavos < 0 ? "text-deuda" : "text-pago"))}
      </dl>
      <p className="cifra-suelta pt-1.5 text-xs leading-snug text-tinta-suave">
        {falta != null && (falta > 0 ? `Faltan ${alPeso(falta)} de ventas para cubrir el día. ` : "El día ya está cubierto. ")}
        {sinCosto > 100 && `${alPeso(sinCosto)} se vendieron sin costo cargado y no suman. `}
        En los últimos 7 días quedaron limpios {alPeso(semana.limpiaCentavos)} (las ventas dejaron {alPeso(semana.brutaCentavos)}).
      </p>
    </div>
  );
}

const cuando = (p: PorPagar) => (p.diasHasta < 0 ? `venció hace ${-p.diasHasta} d` : p.diasHasta === 0 ? "hoy" : p.diasHasta === 1 ? "mañana" : `en ${p.diasHasta} días`);

/** Lo que hay que pagar, por fecha. */
export function LoQueHayQuePagar({ pagos, proveedores, reserva, limpioPorDiaCentavos }: { pagos: PorPagar[]; proveedores: { nombre: string; centavos: number }[]; reserva: ReactNode; limpioPorDiaCentavos: number }) {
  const pronto = pagos.filter((p) => p.diasHasta <= 7).reduce((t, p) => t + p.faltaCentavos, 0);
  return (
    <div>
      <Filas
        vacio=""
        filas={[
          ...pagos.map((p) => ({
            clave: p.id,
            nombre: p.nombre,
            pie: p.id === "alquiler" ? reserva : `${fechaLarga(p.vence)}${p.faltaCentavos < p.montoCentavos ? ` · falta de ${alPeso(p.montoCentavos)}` : ""}`,
            valor: alPeso(p.faltaCentavos),
            extra: cuando(p),
            tono: p.diasHasta < 0 ? ("deuda" as const) : ("normal" as const),
          })),
          ...proveedores.map((d) => ({ clave: d.nombre, nombre: d.nombre, pie: "proveedor, a cuenta", valor: d.centavos ? alPeso(d.centavos) : "—", extra: d.centavos ? "sin fecha" : "falta el precio" })),
        ]}
      />
      <p className="cifra-suelta border-t border-linea py-2 text-xs leading-snug text-tinta-suave">
        De acá a 7 días vencen {alPeso(pronto)}. El kiosco viene dejando {alPeso(limpioPorDiaCentavos)} limpios por día, ya descontados los {alPeso(fijoPorDia())} diarios de alquiler y contador.
      </p>
    </div>
  );
}

/** Lo que se va a vender en los próximos días y si alcanza. */
export function QueSeVaAVender({ demanda }: { demanda: DemandaEsperada[] }) {
  return (
    <Filas
      vacio="Todavía no hay días parecidos para calcularlo."
      filas={demanda.map((d) => ({
        clave: d.productoId,
        nombre: d.nombre,
        pie: `sobre todo: ${d.lote}`,
        valor: d.faltan ? `faltan ${d.faltan}` : `${d.unidades} u.`,
        extra: d.hay == null ? "sin contar" : d.faltan ? `van ${d.unidades}, hay ${Math.floor(d.hay)}` : `hay ${Math.floor(d.hay)}`,
        tono: d.faltan ? ("deuda" as const) : ("normal" as const),
      }))}
    />
  );
}
