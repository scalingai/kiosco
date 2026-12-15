import Link from "next/link";
import type { DiaDeCaja, PlataEnElNegocio } from "@/lib/bitacora";
import { formatearCentavos } from "@/lib/plata";

/*
 * El calendario de la caja, como el de un diario de trading: cada día dice lo
 * que entró (verde) y lo que salió (rojo), y el color de la celda es el neto.
 * Al costado, el total de la semana. Reemplaza a las barras de «Día por día»
 * (pedido de Agus, 15/12): las barras decían cuánto se vendió, no cuánta plata
 * quedó.
 *
 * Acá el verde y el rojo SÍ significan plata que entró y que salió, que es lo
 * que significan en toda la app.
 */

const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MES = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

/** $384.066 → «$384k», $1.250.000 → «$1,25M»: lo que entra en una celda de celular. */
function corto(centavos: number): string {
  const pesos = Math.abs(centavos) / 100;
  if (pesos >= 1_000_000) return `$${(pesos / 1_000_000).toFixed(pesos >= 10_000_000 ? 1 : 2).replace(".", ",")}M`;
  if (pesos >= 1_000) return `$${Math.round(pesos / 1_000)}k`;
  return `$${Math.round(pesos)}`;
}

function conSigno(centavos: number, corta = false): string {
  const s = centavos > 0 ? "+" : centavos < 0 ? "−" : "";
  return s + (corta ? corto(centavos) : formatearCentavos(Math.abs(centavos)));
}

/** Al peso: los centavos de un total grande son ruido. */
const alPeso = (centavos: number) => formatearCentavos(Math.round(centavos / 100) * 100);

const tonoNeto = (n: number) => (n > 0 ? "text-pago" : n < 0 ? "text-deuda" : "text-tinta-suave");

/** Las semanas (lunes a domingo) que cubren el mes de `mes` (`AAAA-MM`). */
function semanasDelMes(mes: string): (string | null)[][] {
  const [a, m] = mes.split("-").map(Number);
  const primero = new Date(Date.UTC(a, m - 1, 1));
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const hueco = (primero.getUTCDay() + 6) % 7; // lunes = 0
  const celdas: (string | null)[] = Array(hueco).fill(null);
  for (let d = 1; d <= dias; d++) celdas.push(`${mes}-${String(d).padStart(2, "0")}`);
  while (celdas.length % 7) celdas.push(null);
  const semanas: (string | null)[][] = [];
  for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7));
  return semanas;
}

function Dato({
  etiqueta,
  valor,
  tono = "text-tinta",
  pie,
  ancho = "",
}: {
  etiqueta: string;
  valor: string;
  tono?: string;
  pie?: string;
  ancho?: string;
}) {
  return (
    <div className={`min-w-0 ${ancho} rounded-control border border-linea bg-papel/60 px-3 py-2`}>
      <p className="text-[0.7rem] text-tinta-suave">{etiqueta}</p>
      <p className={`cifra truncate text-base font-semibold escritorio:text-lg ${tono}`}>{valor}</p>
      {pie && <p className="text-[0.65rem] leading-tight text-tinta-suave">{pie}</p>}
    </div>
  );
}

export default function CalendarioCaja({
  mes,
  dias,
  plata,
  hoy,
}: {
  /** `AAAA-MM` */
  mes: string;
  dias: DiaDeCaja[];
  plata: PlataEnElNegocio;
  hoy: string;
}) {
  const porFecha = new Map(dias.map((d) => [d.fecha, d]));
  const entro = dias.reduce((t, d) => t + d.entro, 0);
  const salio = dias.reduce((t, d) => t + d.salio, 0);
  const mercaderiaDelMes = dias.reduce((t, d) => t + d.enMercaderia, 0);
  const neto = entro - salio;
  const conMovimiento = dias.filter((d) => d.entro || d.salio);
  const positivos = conMovimiento.filter((d) => d.entro > d.salio).length;
  const largo = MES.format(new Date(`${mes}-01T12:00:00Z`));
  const titulo = largo.charAt(0).toUpperCase() + largo.slice(1);
  const nombreMes = largo.split(" ")[0];
  const { efectivo, mercadopago, banco } = plata.deberiaHaberPorMedio;

  return (
    <div className="space-y-3 py-3">
      <div className="grid grid-cols-2 gap-2 escritorio:grid-cols-5">
        <Dato
          etiqueta="Deberíamos tener"
          ancho="col-span-2 escritorio:col-span-1"
          valor={alPeso(plata.deberiaHaber)}
          tono={plata.deberiaHaber < 0 ? "text-deuda" : "text-tinta"}
          pie={`Efvo ${corto(efectivo)} · MP ${corto(mercadopago)}${banco ? ` · Banco ${corto(banco)}` : ""}`}
        />
        <Dato
          etiqueta="En mercadería"
          valor={alPeso(plata.mercaderia)}
          pie={
            plata.sinCosto
              ? `a costo · ${plata.sinCosto} sin costo no suman`
              : "a costo, lo que hay hoy"
          }
        />
        <Dato etiqueta={`Entró en ${nombreMes}`} valor={alPeso(entro)} tono="text-pago" />
        <Dato
          etiqueta={`Salió en ${nombreMes}`}
          valor={alPeso(salio)}
          tono="text-deuda"
          pie={mercaderiaDelMes ? `${corto(mercaderiaDelMes)} en mercadería` : undefined}
        />
        <Dato
          etiqueta="Neto del mes"
          valor={conSigno(Math.round(neto / 100) * 100)}
          tono={tonoNeto(neto)}
          pie={conMovimiento.length ? `${positivos} de ${conMovimiento.length} días en verde` : undefined}
        />
      </div>

      <div>
        <p className="mb-1 text-xs font-medium text-tinta">{titulo}</p>
        <div className="grid grid-cols-7 gap-1 escritorio:grid-cols-[repeat(7,minmax(0,1fr))_7.5rem]">
          {SEMANA.map((d) => (
            <p key={d} className="text-center text-[0.65rem] text-tinta-suave">
              {d}
            </p>
          ))}
          <p className="hidden text-center text-[0.65rem] text-tinta-suave escritorio:block">Semana</p>

          {semanasDelMes(mes).map((semana, i) => {
            const deLaSemana = semana.map((f) => (f ? porFecha.get(f) : undefined)).filter(Boolean) as DiaDeCaja[];
            const sEntro = deLaSemana.reduce((t, d) => t + d.entro, 0);
            const sSalio = deLaSemana.reduce((t, d) => t + d.salio, 0);
            return [
              ...semana.map((fecha, j) => {
                if (!fecha) return <span key={`v${i}-${j}`} />;
                const d = porFecha.get(fecha);
                const n = d ? d.entro - d.salio : 0;
                const futuro = fecha > hoy;
                const fondo = !d
                  ? "bg-papel/40"
                  : n > 0
                    ? "bg-pago-tenue"
                    : n < 0
                      ? "bg-deuda-tenue"
                      : "bg-papel";
                return (
                  <Link
                    key={fecha}
                    href={`/finanzas?periodo=dia&fecha=${fecha}`}
                    title={
                      d
                        ? `Entró ${formatearCentavos(d.entro)} · Salió ${formatearCentavos(d.salio)}`
                        : undefined
                    }
                    className={`flex min-h-14 min-w-0 flex-col rounded-control border p-1 escritorio:min-h-20 escritorio:p-1.5 ${fondo} ${
                      fecha === hoy ? "border-tinta" : "border-linea"
                    } ${futuro ? "pointer-events-none opacity-40" : "hover:border-linea-fuerte"}`}
                  >
                    <span className="cifra text-[0.65rem] text-tinta-suave">{Number(fecha.slice(8))}</span>
                    {d && (
                      <>
                        <span className={`cifra mt-auto truncate text-[0.6rem] font-semibold tracking-tight escritorio:hidden ${tonoNeto(n)}`}>
                          {conSigno(n, true).replace("$", "")}
                        </span>
                        <span className={`cifra mt-auto hidden truncate text-sm font-semibold escritorio:block ${tonoNeto(n)}`}>
                          {conSigno(n, true)}
                        </span>
                        <span className="cifra hidden truncate text-[0.65rem] text-pago escritorio:block">
                          ▲ {formatearCentavos(d.entro)}
                        </span>
                        {d.salio > 0 && (
                          <span className="cifra hidden truncate text-[0.65rem] text-deuda escritorio:block">
                            ▼ {formatearCentavos(d.salio)}
                          </span>
                        )}
                      </>
                    )}
                  </Link>
                );
              }),
              <div
                key={`s${i}`}
                className="hidden min-w-0 flex-col justify-center rounded-control border border-linea bg-papel/60 px-2 escritorio:flex"
              >
                {deLaSemana.length ? (
                  <>
                    <span className={`cifra truncate text-sm font-semibold ${tonoNeto(sEntro - sSalio)}`}>
                      {conSigno(sEntro - sSalio, true)}
                    </span>
                    <span className="cifra truncate text-[0.65rem] text-pago">▲ {corto(sEntro)}</span>
                    <span className="cifra truncate text-[0.65rem] text-deuda">▼ {corto(sSalio)}</span>
                  </>
                ) : (
                  <span className="text-xs text-tinta-suave">—</span>
                )}
              </div>,
            ];
          })}
        </div>
      </div>

      <p className="text-xs text-tinta-suave">
        Entra lo cobrado (ventas y fiado). Sale lo pagado a proveedores, los
        gastos y los retiros. La inversión de los socios no cuenta, y una compra
        que pagó un socio de su bolsillo tampoco. «Deberíamos tener» es todo lo
        que entró menos todo lo que salió desde que abrimos: comparalo con lo
        que hay en el cajón y en Mercado Pago. Tocá un día para ver el detalle.
      </p>
    </div>
  );
}
