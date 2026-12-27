import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import BarraPeriodo from "@/components/BarraPeriodo";
import CabeceraInicio from "@/components/CabeceraInicio";
import Discreto from "@/components/Discreto";
import Filas from "@/components/Filas";
import { BarrasPorDia, CarreraDelDia } from "@/components/GraficosInicio";
import { MapaDeHoras } from "@/components/GraficosVentas";
import Planilla from "@/components/Planilla";
import RefrescarSolo from "@/components/RefrescarSolo";
import Tira from "@/components/Tira";
import { demanda, plataDormida, porHora, productosVendidos, rangoAnterior, resumen, ventasPorRubro } from "@/lib/analisis";
import { porcentajeArribaDelCosto } from "@/lib/analisis-cuentas";
import { plataEnElNegocio } from "@/lib/bitacora";
import { deudaProveedores } from "@/lib/caja";
import { listarClientes } from "@/lib/consultas";
import { diasDesde, fechaLarga, hoyLocal } from "@/lib/fechas";
import { haceCuanto } from "@/lib/hace";
import { ETIQUETA_MEDIO, MEDIOS } from "@/lib/negocio";
import { listarPedidos } from "@/lib/pedidos";
import { leerFecha, leerPeriodo, resolverRango, type Rango } from "@/lib/periodo";
import { formatearCentavos } from "@/lib/plata";
import { listarStock } from "@/lib/stock";
import { cobradoPorHora, diasConGanancia, horaDeJornada, seLlevanJuntos, ventasPorTamano } from "@/lib/tablero";
import {
  acumularJornada,
  cambio,
  conclusiones,
  conSignoPorciento,
  DIA_LARGO,
  diaDeSemana,
  porTerminarse,
  porTurno,
  promedioPorDiaDeSemana,
  proyectarMes,
  rellenarDias,
  subenYBajan,
  sumarDias,
} from "@/lib/tablero-cuentas";
import { contarPendientes } from "@/lib/tareas";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "El Osito" };

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const alPeso = (centavos: number) => formatearCentavos(Math.round(centavos / 100) * 100);
const mayuscula = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * El período anterior, cortado a la misma altura: el 10 del mes se compara con
 * los primeros 10 días del mes pasado. Contra el mes entero, cualquier mes en
 * curso parece malo hasta el último día.
 */
function anteriorParejo(rango: Rango, hoy: string): Rango | null {
  const antes = rangoAnterior(rango);
  if (!antes?.desde || !rango.desde || !rango.esActual || rango.periodo === "dia") return antes;
  const pasaron = Math.round((Date.parse(hoy) - Date.parse(rango.desde)) / 86_400_000);
  const hasta = sumarDias(antes.desde, pasaron);
  return { ...antes, hasta: antes.hasta && hasta > antes.hasta ? antes.hasta : hasta };
}

function VerMas({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="underline-offset-4 hover:text-tinta hover:underline">
      {children} →
    </Link>
  );
}

/**
 * El Inicio: el tablero de análisis (Agus, 26/12: «una página de análisis
 * profundo con mucha data»). Dos mitades: arriba HOY, siempre hoy, contra el
 * mismo día de la semana pasada; abajo el período que se elige.
 *
 * Los bloques son resúmenes: la planilla completa de cada cosa sigue en su
 * sección y el título del bloque lleva hasta ahí.
 */
export default async function Inicio({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const hoy = hoyLocal();
  const rango = resolverRango(leerPeriodo(uno(params.periodo) ?? "mes"), leerFecha(uno(params.fecha)));
  const antes = anteriorParejo(rango, hoy);
  const haceUnaSemana = sumarDias(hoy, -7);

  const [
    deHoy, horasDeHoy, dias, r, rAntes, celdas, productos, rubros, tamanos, juntos,
    ritmo, stock, dormidos, plata, deudas, clientes, pedidos, tareasPendientes,
  ] = await Promise.all([
    resumen(resolverRango("dia", hoy)),
    cobradoPorHora([hoy, haceUnaSemana]),
    // Ocho semanas: para el promedio de cada día y la proyección.
    diasConGanancia(sumarDias(hoy, -55), hoy),
    resumen(rango),
    antes ? resumen(antes) : Promise.resolve(null),
    porHora(rango),
    productosVendidos(rango),
    ventasPorRubro(rango),
    ventasPorTamano(rango),
    seLlevanJuntos(rango),
    demanda(hoy),
    listarStock(),
    plataDormida(hoy),
    plataEnElNegocio(hoy),
    deudaProveedores(),
    listarClientes(),
    listarPedidos(60),
    contarPendientes(),
  ]);

  /* ── Hoy ─────────────────────────────────────────────────────────────── */

  const { indice, avance } = horaDeJornada();
  const acumuladoHoy = acumularJornada(horasDeHoy.get(hoy)!);
  const acumuladoAntes = acumularJornada(horasDeHoy.get(haceUnaSemana)!);
  const cerroAntes = acumuladoAntes[23];
  // A esta hora, contando la fracción: a las 21:50 no es lo mismo que a las 21.
  const previo = indice > 0 ? acumuladoAntes[indice - 1] : 0;
  const antesAEstaHora = cerroAntes > 0 ? Math.round(previo + (acumuladoAntes[indice] - previo) * avance) : null;
  const diaNombre = DIA_LARGO[diaDeSemana(hoy)];
  const contraAntes = cambio(deHoy.cobradoCentavos, antesAEstaHora);
  const gananciaHoy = deHoy.conCostoCentavos - deHoy.costoCentavos;

  const fiado = clientes.reduce((t, c) => t + Math.max(c.saldoCentavos, 0), 0);
  const deudores = clientes.filter((c) => c.saldoCentavos > 0).length;
  const aProveedores = deudas.reduce((t, d) => t + d.totalCentavos, 0);
  const nuevos = pedidos.filter((p) => p.estado === "nuevo").sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime());

  /* ── La historia ─────────────────────────────────────────────────────── */

  const abiertos = dias.filter((d) => d.cobradoCentavos > 0 && d.fecha < hoy);
  const primerDia = dias.reduce((m, d) => (d.fecha < m ? d.fecha : m), hoy);
  const desdeBarras = [primerDia, sumarDias(hoy, -29)].sort()[1];
  const barras = rellenarDias(dias, desdeBarras, hoy, { ventas: 0, cobradoCentavos: 0, gananciaCentavos: 0 });
  const abiertosEnBarras = abiertos.filter((d) => d.fecha >= desdeBarras);
  // Al peso: los centavos de un promedio son ruido.
  const promedio = abiertosEnBarras.length
    ? Math.round(abiertosEnBarras.reduce((t, d) => t + d.cobradoCentavos, 0) / abiertosEnBarras.length / 100) * 100
    : 0;
  const porDia = promedioPorDiaDeSemana(dias, hoy);
  const mejorDia = Math.max(1, ...porDia.map((d) => d.promedioCentavos));
  const proyeccion = proyectarMes(dias, hoy);

  /* ── El período ──────────────────────────────────────────────────────── */

  const contra = rango.periodo === "dia" ? "la semana pasada" : rango.esActual ? "a esta altura del anterior" : "el anterior";
  const variacion = (ahora: number, base: number | null | undefined) => {
    const p = cambio(ahora, base);
    return p == null ? undefined : `${conSignoPorciento(p)} vs. ${contra}`;
  };
  const ganancia = r.conCostoCentavos - r.costoCentavos;
  const gananciaAntes = rAntes ? rAntes.conCostoCentavos - rAntes.costoCentavos : null;
  const sobreCosto = porcentajeArribaDelCosto(ganancia, r.costoCentavos);
  const cobertura = r.cobradoCentavos ? Math.min(100, Math.round((r.conCostoCentavos / r.cobradoCentavos) * 100)) : 0;
  const ticket = r.ventas ? r.cobradoCentavos / r.ventas : 0;
  const ticketAntes = rAntes?.ventas ? rAntes.cobradoCentavos / rAntes.ventas : null;
  const unidades = productos.reduce((t, p) => t + p.unidades, 0);
  const turnos = porTurno(celdas);
  const totalTurnos = Math.max(1, turnos.reduce((t, x) => t + x.cobradoCentavos, 0));
  const totalProductos = Math.max(1, productos.reduce((t, p) => t + p.vendidoCentavos, 0));
  const porPlata = productos.slice(0, 10);
  const porGanancia = productos
    .filter((p) => (p.gananciaCentavos ?? 0) > 0)
    .sort((a, b) => b.gananciaCentavos! - a.gananciaCentavos!)
    .slice(0, 10);
  const parteDeLosDiez = Math.round((porPlata.reduce((t, p) => t + p.vendidoCentavos, 0) / totalProductos) * 100);
  const ventasConTamano = Math.max(1, tamanos.reduce((t, x) => t + x.ventas, 0));
  const totalTamanos = Math.max(1, tamanos.reduce((t, x) => t + x.cobradoCentavos, 0));

  /* ── La mercadería ───────────────────────────────────────────────────── */

  const movimientos = subenYBajan(ritmo);
  const terminan = porTerminarse(ritmo, new Map(stock.map((f) => [f.id, f.fraccion ? null : f.hay])));
  const dormida = dormidos.reduce((t, d) => t + (d.paradaCentavos ?? 0), 0);

  const frases = conclusiones({
    hoy,
    hoyCentavos: deHoy.cobradoCentavos,
    semanaPasadaAEstaHora: antesAEstaHora,
    porDia,
    proyeccion,
    turnos,
    productos,
    movimientos,
    terminan,
    dormidaCentavos: dormida,
    mercaderiaCentavos: plata.mercaderia,
    plata: alPeso,
  });

  const enCuanto = (d: number) => (d < 1 ? "hoy" : `${d.toFixed(1).replace(".", ",")} días`);

  return (
    <div className="ancho-completo space-y-3">
      <CabeceraInicio activa="/" pendientes={tareasPendientes}>
        <p className="text-sm text-tinta-suave max-sm:hidden">{fechaLarga(hoy)}</p>
      </CabeceraInicio>
      <RefrescarSolo cadaMs={120_000} />

      {/* Lo único urgente de toda la app: hay alguien esperando. */}
      {nuevos.length > 0 && (
        <Link href="/pedidos" role="status" className="flex items-center gap-2 rounded-xl bg-deuda-tenue px-4 py-2 text-sm text-deuda">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-deuda" />
          {nuevos.length === 1 ? "Hay 1 pedido de la tienda sin atender" : `Hay ${nuevos.length} pedidos de la tienda sin atender`}
          {" · "}el más viejo llegó {haceCuanto(nuevos[0].creadoEn)}
        </Link>
      )}

      <Discreto>
        <Tira
          datos={[
            { etiqueta: "Ventas hoy", valor: deHoy.ventas, pie: deHoy.ventas ? `${alPeso(deHoy.cobradoCentavos / deHoy.ventas)} cada una` : "ninguna todavía", href: "/ventas" },
            {
              etiqueta: "Ganancia hoy",
              valor: deHoy.conCostoCentavos ? alPeso(gananciaHoy) : "—",
              tono: gananciaHoy < 0 ? "deuda" : deHoy.conCostoCentavos ? "pago" : "suave",
              pie: deHoy.conCostoCentavos ? "de lo que tiene costo" : "sin costos todavía",
            },
            {
              etiqueta: `${mayuscula(diaNombre)} pasado`,
              valor: cerroAntes ? alPeso(cerroAntes) : "—",
              tono: "suave",
              pie: antesAEstaHora != null ? `a esta hora iba ${alPeso(antesAEstaHora)}` : "sin ventas ese día",
            },
            { etiqueta: "Nos deben", valor: formatearCentavos(fiado), pie: deudores ? `${deudores} ${deudores === 1 ? "cliente" : "clientes"}` : "nadie debe", tono: "suave", href: "/fiado" },
            { etiqueta: "Debemos", valor: alPeso(aProveedores), pie: deudas.length ? `${deudas.length} ${deudas.length === 1 ? "proveedor" : "proveedores"}` : "todo pago", tono: aProveedores ? "deuda" : "suave", href: "/compras?por=estado&impagas=1" },
          ]}
          destacado={{
            etiqueta: "Cobrado hoy",
            valor: alPeso(deHoy.cobradoCentavos),
            pie: contraAntes != null && contraAntes <= 300 ? `${conSignoPorciento(contraAntes)} que el ${diaNombre} pasado a esta hora` : undefined,
          }}
        />

        <div className="grid grid-cols-1 gap-3 [&_section]:h-full lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Planilla titulo="Hoy, hora por hora" derecha={`contra el ${diaNombre} pasado`}>
              <div className="py-2">
                <CarreraDelDia hoy={acumuladoHoy} antes={acumuladoAntes} horaActual={indice} nombreAntes={`${diaNombre} pasado`} />
              </div>
            </Planilla>
          </div>
          <div className="lg:col-span-5">
            <Planilla titulo="Lo que dicen los números">
              {frases.length ? (
                <ul className="space-y-1.5 py-2.5 text-[0.8125rem] leading-snug">
                  {frases.map((f) => (
                    <li key={f.texto} className="flex gap-2">
                      <span aria-hidden className={"w-3 shrink-0 text-center font-semibold " + (f.tono === "bien" ? "text-pago" : f.tono === "ojo" ? "text-deuda" : "text-tinta-suave")}>
                        {f.tono === "bien" ? "↑" : f.tono === "ojo" ? "!" : "·"}
                      </span>
                      <span className="cifra-suelta">{f.texto}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-3 text-sm text-tinta-suave">Todavía hay pocas ventas para sacar conclusiones.</p>
              )}
            </Planilla>
          </div>

          <div className="lg:col-span-8">
            <Planilla titulo="Día por día" derecha="los últimos 30 días">
              <div className="py-2">
                <BarrasPorDia dias={barras} promedioCentavos={promedio} hoy={hoy} />
              </div>
            </Planilla>
          </div>
          <div className="lg:col-span-4">
            <Planilla titulo="Promedio de cada día" derecha="8 semanas, días abiertos">
              <Filas
                vacio="Sin historia todavía."
                filas={porDia.map((d) => ({
                  clave: String(d.dia),
                  nombre: mayuscula(DIA_LARGO[d.dia]),
                  valor: d.dias ? alPeso(d.promedioCentavos) : "—",
                  parte: d.promedioCentavos / mejorDia,
                }))}
              />
            </Planilla>
          </div>
        </div>

        {/* De acá para abajo manda el período. */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-linea pb-1.5 pt-1">
          <h2 className="text-sm font-semibold">{rango.titulo} en detalle</h2>
          <BarraPeriodo rango={rango} base="/" />
        </div>

        <Tira
          datos={[
            { etiqueta: "Ganancia", valor: r.conCostoCentavos ? alPeso(ganancia) : "—", tono: ganancia < 0 ? "deuda" : "pago", pie: variacion(ganancia, gananciaAntes) ?? `sobre el ${cobertura}% de lo vendido` },
            { etiqueta: "Arriba del costo", valor: sobreCosto != null ? `${Math.round(sobreCosto)}%` : "—", pie: "de lo que tiene costo" },
            { etiqueta: "Ventas", valor: r.ventas, pie: variacion(r.ventas, rAntes?.ventas) },
            { etiqueta: "Ticket promedio", valor: alPeso(ticket), pie: variacion(ticket, ticketAntes) },
            { etiqueta: "Productos por venta", valor: r.ventas ? (unidades / r.ventas).toFixed(1).replace(".", ",") : "—", pie: `${Math.round(unidades)} unidades` },
            ...(proyeccion && rango.periodo === "mes" && rango.esActual
              ? [{ etiqueta: "El mes cerraría en", valor: alPeso(proyeccion.proyectadoCentavos), pie: `faltan ${proyeccion.faltan} días, al promedio` }]
              : []),
          ]}
          destacado={{ etiqueta: "Cobrado", valor: alPeso(r.cobradoCentavos), pie: variacion(r.cobradoCentavos, rAntes?.cobradoCentavos) ?? rango.titulo }}
        />

        <div className="grid grid-cols-1 gap-3 [&_section]:h-full md:grid-cols-2 xl:grid-cols-12">
          <div className="md:col-span-2 xl:col-span-6">
            <Planilla titulo="A qué hora se vende" derecha={rango.titulo}>
              <div className="py-2">
                <MapaDeHoras celdas={celdas} />
              </div>
            </Planilla>
          </div>
          <div className="xl:col-span-3">
            <Planilla titulo="Por turno">
              <Filas
                vacio="Sin ventas."
                filas={turnos.map((t) => ({
                  clave: t.nombre,
                  nombre: t.nombre,
                  pie: `${t.horas} · ${t.ventas} ventas${t.ventas ? ` de ${alPeso(t.cobradoCentavos / t.ventas)}` : ""}`,
                  valor: alPeso(t.cobradoCentavos),
                  extra: `${Math.round((t.cobradoCentavos / totalTurnos) * 100)}%`,
                  parte: t.cobradoCentavos / totalTurnos,
                }))}
              />
            </Planilla>
          </div>
          <div className="xl:col-span-3">
            <Planilla titulo="Cómo pagan">
              <Filas
                vacio="Sin ventas."
                filas={MEDIOS.filter((m) => m !== "banco" || r.porMedio[m] > 0).map((m) => ({
                  clave: m,
                  nombre: ETIQUETA_MEDIO[m],
                  valor: alPeso(r.porMedio[m]),
                  extra: `${r.cobradoCentavos ? Math.round((r.porMedio[m] / r.cobradoCentavos) * 100) : 0}%`,
                  parte: r.cobradoCentavos ? r.porMedio[m] / r.cobradoCentavos : 0,
                }))}
              />
            </Planilla>
          </div>

          <div className="xl:col-span-4">
            <Planilla titulo="Lo que más se vende" derecha={<VerMas href="/ventas/analisis">{`estos 10 son el ${parteDeLosDiez}%`}</VerMas>}>
              <Filas
                vacio="No se vendió nada con detalle."
                filas={porPlata.map((p) => ({ clave: p.clave, nombre: p.nombre, valor: alPeso(p.vendidoCentavos), extra: `${p.unidades} u.`, parte: p.vendidoCentavos / porPlata[0].vendidoCentavos }))}
              />
            </Planilla>
          </div>
          <div className="xl:col-span-4">
            <Planilla titulo="Lo que más plata deja" derecha="ganancia y % arriba del costo">
              <Filas
                vacio="Nada con costo cargado todavía."
                filas={porGanancia.map((p) => ({
                  clave: p.clave,
                  nombre: p.nombre,
                  valor: alPeso(p.gananciaCentavos!),
                  extra: `${Math.round(porcentajeArribaDelCosto(p.gananciaCentavos, p.costoCentavos) ?? 0)}%`,
                  parte: p.gananciaCentavos! / porGanancia[0].gananciaCentavos!,
                  tono: "pago" as const,
                }))}
              />
            </Planilla>
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <Planilla titulo="Por rubro" derecha="vendido y ganancia">
              <Filas
                vacio="No se vendió nada con detalle."
                filas={rubros.slice(0, 10).map((x) => ({ clave: x.rubro, nombre: x.rubro, valor: alPeso(x.vendidoCentavos), extra: x.gananciaCentavos != null ? `+${alPeso(x.gananciaCentavos)}` : "sin costo", parte: x.vendidoCentavos / rubros[0].vendidoCentavos }))}
              />
            </Planilla>
          </div>

          <div className="xl:col-span-4">
            <Planilla titulo="Se llevan juntos" derecha="ideas para combos">
              <Filas
                vacio="Todavía no se repite ninguna pareja."
                filas={juntos.map((j) => ({ clave: `${j.a}|${j.b}`, nombre: `${j.a} + ${j.b}`, valor: `${j.veces} veces` }))}
              />
            </Planilla>
          </div>
          <div className="xl:col-span-4">
            <Planilla titulo="De qué tamaño son las ventas" derecha="ventas y plata">
              <Filas
                vacio="Sin ventas."
                filas={tamanos.map((t) => ({
                  clave: t.etiqueta,
                  nombre: t.etiqueta,
                  pie: `traen el ${Math.round((t.cobradoCentavos / totalTamanos) * 100)}% de la plata`,
                  valor: `${t.ventas} ventas`,
                  extra: `${Math.round((t.ventas / ventasConTamano) * 100)}%`,
                  parte: t.ventas / ventasConTamano,
                }))}
              />
            </Planilla>
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <Planilla titulo="Suben y bajan" derecha="últimos 7 días contra los 7 de antes">
              <Filas
                vacio="Hacen falta dos semanas de ventas."
                filas={[...movimientos.suben, ...movimientos.bajan].map((m) => ({
                  clave: m.productoId,
                  nombre: m.nombre,
                  valor: `${m.ahora > m.antes ? "↑" : "↓"} ${m.ahora}`,
                  extra: `antes ${m.antes}`,
                  tono: m.ahora > m.antes ? ("pago" as const) : ("deuda" as const),
                }))}
              />
            </Planilla>
          </div>

          <div className="xl:col-span-4">
            <Planilla titulo="Se está por terminar" derecha={<VerMas href="/stock">al ritmo de la semana</VerMas>}>
              <Filas
                vacio="Nada se termina en los próximos 3 días."
                filas={terminan.slice(0, 10).map((t) => ({ clave: t.productoId, nombre: t.nombre, valor: `quedan ${Math.floor(t.hay)}`, extra: enCuanto(t.dias), tono: t.dias < 1 ? ("deuda" as const) : ("normal" as const) }))}
              />
            </Planilla>
          </div>
          <div className="xl:col-span-4">
            <Planilla titulo="Plata dormida" derecha={<VerMas href="/ventas/analisis">{`${alPeso(dormida)} sin moverse`}</VerMas>}>
              <Filas
                vacio="Todo lo que hay se vendió en los últimos 14 días."
                filas={dormidos.filter((d) => d.paradaCentavos).slice(0, 10).map((d) => ({ clave: d.id, nombre: d.nombre, valor: alPeso(d.paradaCentavos!), extra: `hay ${d.hay}` }))}
              />
            </Planilla>
          </div>
          <div className="md:col-span-2 xl:col-span-4">
            <Planilla titulo="Dónde está la plata" derecha="hoy, según lo cargado">
              <Filas
                vacio=""
                filas={[
                  ...MEDIOS.filter((m) => m !== "banco" || plata.deberiaHaberPorMedio[m] !== 0).map((m) => ({
                    clave: m,
                    nombre: `Tendría que haber en ${ETIQUETA_MEDIO[m].toLowerCase()}`,
                    valor: `${plata.deberiaHaberPorMedio[m] < 0 ? "−" : ""}${alPeso(Math.abs(plata.deberiaHaberPorMedio[m]))}`,
                    tono: plata.deberiaHaberPorMedio[m] < 0 ? ("deuda" as const) : ("normal" as const),
                  })),
                  { clave: "mercaderia", nombre: "En mercadería, a costo", valor: alPeso(plata.mercaderia), pie: plata.sinCosto ? `${plata.sinCosto} productos sin costo no suman` : undefined },
                  { clave: "fiado", nombre: "Nos deben", valor: alPeso(fiado) },
                  ...deudas.slice(0, 4).map((d) => ({ clave: d.proveedorId, nombre: `Debemos a ${d.proveedor}`, valor: `−${alPeso(d.totalCentavos)}`, extra: `${Math.max(0, diasDesde(d.masVieja))} d`, tono: "deuda" as const })),
                ]}
              />
            </Planilla>
          </div>
        </div>
      </Discreto>
    </div>
  );
}
