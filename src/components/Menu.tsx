"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import BotonSalir from "@/components/BotonSalir";
import CambiarUsuario from "@/components/CambiarUsuario";

type Props = {
  /** Sin PIN configurado no hay sesión que cerrar, así que no se ofrece salir. */
  conSalir: boolean;
  /** el empleado ve sólo Ventas y Vender */
  esEmpleado: boolean;
  tareasPendientes?: number;
  onNuevaVenta: () => void;
};

/*
 * Los íconos van en 24×24 y se dibujan a 26 px adentro del cuadrado de vidrio.
 * Trazo 1.6: a este tamaño, 1.7 empastaba los que tienen líneas juntas.
 */
const traza = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  className: "h-6 w-6",
  "aria-hidden": true,
} as const;

function IconoInicio() {
  return (
    <svg {...traza}>
      <path d="M3.5 10.5 12 4l8.5 6.5" />
      <path d="M5.5 9.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5" />
    </svg>
  );
}

function IconoVentas() {
  return (
    <svg {...traza}>
      <path d="M4 19V9.5M10 19V5M16 19v-6.5M4 19h16" />
    </svg>
  );
}

function IconoStock() {
  return (
    <svg {...traza}>
      <path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z" />
      <path d="m3.5 7.5 8.5 4 8.5-4M12 11.5v9" />
    </svg>
  );
}

function IconoPedidos() {
  return (
    <svg {...traza}>
      <path d="M5 8h14l-1 11.2a1 1 0 0 1-1 .8H7a1 1 0 0 1-1-.8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

function IconoFinanzas() {
  return (
    <svg {...traza}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M14.6 9.1a2.7 2.7 0 0 0-2.6-1.4c-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.6.8 2.6 2.1-1.1 2.1-2.6 2.1a2.8 2.8 0 0 1-2.6-1.5" />
      <path d="M12 6v12" />
    </svg>
  );
}

function IconoNuevaVenta() {
  return (
    <svg {...traza}>
      <path d="M12 6v12M6 12h12" />
    </svg>
  );
}

function IconoTareas() {
  return (
    <svg {...traza}>
      <path d="m4 6.5 1.5 1.5L8 5.5M4 12.5 5.5 14 8 11.5M4 18.5 5.5 20 8 17.5" />
      <path d="M12 7h8M12 13h8M12 19h8" />
    </svg>
  );
}

function IconoCamara() {
  return (
    <svg {...traza}>
      <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
      <path d="m15.5 10.5 5-2.5v8l-5-2.5" />
    </svg>
  );
}

/** Aparte de las cinco secciones (Agus, 01/01): no son planillas del negocio. */
const ESPECIALES = [
  { href: "/tareas", etiqueta: "Tareas", Icono: IconoTareas },
  { href: "/camara", etiqueta: "Cámara", Icono: IconoCamara },
] as const;

/**
 * Las cinco secciones.
 *
 * Eran once. Lo que se juntó no se juntó por prolijidad: Fiado es una venta que
 * todavía no se cobró, Historial es la misma venta mirada en orden, y Compras
 * es de dónde salió lo que hay en Stock. Como entradas sueltas, el menú te
 * obligaba a saber de antemano en qué pantalla vive el dato que buscás. Ahora
 * cada una es una solapa adentro de la sección donde uno la iría a buscar.
 *
 * `raices` es qué rutas pintan esta sección como activa: sin eso, entrar a la
 * solapa de Fiado apagaba Ventas y el menú dejaba de decirte dónde estás.
 */
const SECCIONES = [
  { href: "/", etiqueta: "Inicio", Icono: IconoInicio, raices: ["/"] },
  {
    href: "/ventas",
    etiqueta: "Ventas",
    Icono: IconoVentas,
    raices: ["/ventas", "/fiado", "/historial", "/cliente"],
  },
  {
    href: "/stock",
    etiqueta: "Stock",
    Icono: IconoStock,
    raices: ["/stock", "/compras", "/reponer"],
  },
  { href: "/pedidos", etiqueta: "Pedidos", Icono: IconoPedidos, raices: ["/pedidos"] },
  {
    href: "/finanzas",
    etiqueta: "Finanzas",
    Icono: IconoFinanzas,
    raices: ["/finanzas", "/caja", "/inversion"],
  },
] as const;

function seccionDe(ruta: string) {
  return SECCIONES.find((s) =>
    s.raices.some((r) => (r === "/" ? ruta === "/" : ruta.startsWith(r))),
  );
}

/**
 * El menú: una columna angosta en pantalla grande, un cajón en el celular.
 *
 * El ícono es grande y adentro de un cuadrado de vidrio, con la etiqueta
 * ABAJO en vez de al costado. Eso es lo que permite que la columna pase de 224
 * a 96 px: el ancho dejó de depender de la palabra más larga. Los ~130 px que
 * se recuperan van a la planilla, que es lo que se mira todo el día.
 *
 * El cuadrado de vidrio no es un adorno: el menú va sobre la lava roja, donde
 * un fondo de color no se distingue del fondo. Un vidrio blanco funciona igual
 * sobre la parte clara y sobre la oscura del humo, y es lo que marca el activo.
 */
function Cuenta({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span className={"cifra flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[0.62rem] font-semibold leading-none text-acento " + className}>
      {n}
    </span>
  );
}

export default function Menu({ conSalir, esEmpleado, tareasPendientes = 0, onNuevaVenta }: Props) {
  const ruta = usePathname();
  const [abierto, setAbierto] = useState(false);
  const activa = seccionDe(ruta);
  const enInicio = ruta === "/";
  const secciones = esEmpleado ? SECCIONES.filter((s) => s.href === "/ventas") : SECCIONES;

  useEffect(() => {
    if (!abierto) return;
    function alTeclear(evento: KeyboardEvent) {
      if (evento.key === "Escape") setAbierto(false);
    }
    document.addEventListener("keydown", alTeclear);
    const previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = previo;
    };
  }, [abierto]);

  // En el portón no hay nada que navegar.
  if (ruta === "/entrar") return null;

  const cuadrado = (activo: boolean) =>
    "flex h-12 w-12 items-center justify-center rounded-2xl border backdrop-blur transition-colors " +
    (activo
      ? "border-white/25 bg-white/20 text-white shadow-sm"
      : "border-white/10 bg-white/[0.07] text-emerald-50/80 group-hover:bg-white/15 group-hover:text-white");

  const item = (
    { href, etiqueta, Icono }: (typeof SECCIONES)[number],
    activo: boolean,
  ) => (
    <Link
      key={href}
      href={href}
      onClick={() => setAbierto(false)}
      aria-current={activo ? "page" : undefined}
      className="group flex flex-col items-center gap-1 rounded-2xl py-1.5"
    >
      <span className={cuadrado(activo)}>
        <Icono />
      </span>
      <span
        className={
          "text-[0.7rem] leading-none transition-colors " +
          (activo ? "font-medium text-white" : "text-emerald-50/70 group-hover:text-white")
        }
      >
        {etiqueta}
      </span>
    </Link>
  );

  const panel = (
    <div className="flex h-full flex-col items-center gap-1 overflow-y-auto px-2 py-4 [scrollbar-width:none]">
      <Link
        href={esEmpleado ? "/ventas" : "/"}
        className="mb-3 block"
        onClick={() => setAbierto(false)}
        aria-label="El Osito, inicio"
      >
        {/* El logo del cartel sobre rojo, el mismo del ícono de la app (Agus,
            08/12). Cuadrado y sin texto al lado: el nombre ya está adentro, y
            repetirlo era lo que obligaba a la columna a ser ancha. */}
        <Image
          src="/logo-rojo.png"
          alt="El Osito"
          width={64}
          height={64}
          priority
          className="h-16 w-16 rounded-2xl shadow"
        />
      </Link>

      <nav aria-label="Navegación" className="flex w-full flex-col gap-0.5">
        {secciones.map((s) => item(s, activa?.href === s.href))}
        {!esEmpleado && (
          <div className="mt-1.5 grid grid-cols-2 gap-1 border-t border-white/15 pt-2.5">
            {ESPECIALES.map(({ href, etiqueta, Icono }) => {
              const activo = ruta.startsWith(href);
              return (
                <Link key={href} href={href} aria-current={activo ? "page" : undefined} className="group flex flex-col items-center gap-1">
                  <span
                    className={
                      "relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors [&_svg]:h-5 [&_svg]:w-5 " +
                      (activo ? "border-white/25 bg-white/20 text-white" : "border-white/10 bg-white/[0.07] text-white/80 group-hover:bg-white/15 group-hover:text-white")
                    }
                  >
                    <Icono />
                    {href === "/tareas" && tareasPendientes > 0 && <Cuenta n={tareasPendientes} className="absolute -right-1 -top-1" />}
                  </span>
                  <span className={"text-[0.62rem] leading-none " + (activo ? "font-medium text-white" : "text-white/75 group-hover:text-white")}>{etiqueta}</span>
                </Link>
              );
            })}
          </div>
        )}
      </nav>

      {/*
        Cobrar es lo único que se hace todo el día y desde donde sea: llega un
        cliente al mostrador y no importa qué pantalla tenías abierta. Por eso
        es lo único que quedó como botón, y las otras dos acciones se fueron:
        una compra se carga desde Stock, que es donde se está mirando qué falta.
      */}
      <div className="mt-4 w-full border-t border-white/15 pt-4">
        <button
          type="button"
          onClick={() => {
            setAbierto(false);
            onNuevaVenta();
          }}
          className="group flex w-full flex-col items-center gap-1 rounded-2xl py-1.5"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-marca shadow-sm transition-colors group-hover:bg-emerald-50">
            <IconoNuevaVenta />
          </span>
          <span className="text-[0.7rem] font-medium leading-none text-white">
            Vender
          </span>
        </button>
      </div>

      {conSalir && (
        <div className="mt-auto flex w-full flex-col items-center gap-2 pt-4">
          <CambiarUsuario esEmpleado={esEmpleado} />
          {!esEmpleado && <BotonSalir />}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Pantalla grande: la columna vive siempre sobre la lava del marco, sin
          fondo propio — el verde que se ve es el del layout, y por eso el humo
          sigue de largo por detrás del menú sin cortarse.

          El corte es "escritorio" y no "lg": una tablet acostada muestra la
          planilla y parada muestra la navegación del celular, que es como se
          usa de verdad. */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-24 escritorio:block">
        {panel}
      </aside>

      {/* Celular: un botón redondo, el logo al centro y nada más; todo lo demás
          sale del botón. En el Inicio va transparente sobre el paisaje, con un
          desenfoque que se desvanece: lo que pasa por abajo al scrollear no
          compite con el logo. En el resto lleva el rojo de la marca, porque
          abajo pasa una hoja blanca (Agus, 01/12). */}
      <header className={"fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between px-3 escritorio:hidden " + (enInicio ? "" : "bg-marca/95 text-white shadow-sm backdrop-blur-md")}>
        {enInicio && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-linear-to-b from-[#5d2f42]/70 to-transparent backdrop-blur-md [mask-image:linear-gradient(#000_45%,transparent)]"
          />
        )}
        <button
          type="button"
          onClick={() => setAbierto(true)}
          aria-label={tareasPendientes > 0 ? `Abrir el menú (${tareasPendientes} tareas pendientes)` : "Abrir el menú"}
          aria-expanded={abierto}
          className={
            "relative flex h-11 w-11 items-center justify-center rounded-full! transition-transform active:scale-90 " +
            (enInicio ? "vidrio text-tinta" : "border border-white/25 bg-white/10 text-white")
          }
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5" aria-hidden="true">
            <path d="M4 9h16M4 15.5h10" />
          </svg>
          {tareasPendientes > 0 && <span aria-hidden className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full border-2 border-white bg-acento" />}
        </button>

        <span className="absolute left-1/2 flex -translate-x-1/2 items-center gap-2 text-white">
          <Image src="/logo-rojo.png" alt="" width={32} height={32} className="h-8 w-8 rounded-[0.6rem] shadow" />
          <span className="font-display text-lg font-semibold leading-none">El Osito</span>
        </span>
      </header>

      {/* El cajón: una hoja de vidrio a pantalla completa, con renglones grandes.
          Está siempre montado para que se vaya tan suave como llega. */}
      <div
        inert={!abierto}
        data-abierto={abierto ? "" : undefined}
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        onClick={() => setAbierto(false)}
        className="cajon fixed inset-0 z-50 flex flex-col bg-linear-to-r from-[#ebe7e7]/90 via-[#f3f0f0]/80 to-white/60 text-tinta backdrop-blur-2xl backdrop-saturate-150 escritorio:hidden"
      >
        <button
          type="button"
          aria-label="Cerrar el menú"
          className="absolute right-3 top-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-white/60 shadow-sm active:scale-90"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>

        <nav aria-label="Menú" className="flex-1 overflow-y-auto px-5 pb-28 pt-16">
          {secciones.map(({ href, etiqueta, Icono }, n) => {
            const activo = activa?.href === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={activo ? "page" : undefined}
                style={{ "--n": n } as CSSProperties}
                className={"renglon flex items-center gap-4 rounded-2xl px-3 py-3 text-[1.35rem] font-medium tracking-tight active:bg-tinta/10 " + (activo ? "bg-white/65 text-acento" : "")}
              >
                <Icono />
                {etiqueta}
              </Link>
            );
          })}

          {!esEmpleado && (
            <>
              <p style={{ "--n": 5 } as CSSProperties} className="renglon px-3 pb-2 pt-6 text-sm font-medium text-tinta-suave">
                Especiales
              </p>
              <div className="grid grid-cols-2 gap-3">
                {ESPECIALES.map(({ href, etiqueta, Icono }, n) => {
                  const activo = ruta.startsWith(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={activo ? "page" : undefined}
                      style={{ "--n": 6 + n } as CSSProperties}
                      className={"renglon flex min-h-28 flex-col justify-between rounded-3xl bg-white/65 p-4 shadow-sm active:bg-white " + (activo ? "text-acento" : "")}
                    >
                      <Icono />
                      <span>
                        <span className="block text-lg font-medium leading-tight tracking-tight">{etiqueta}</span>
                        <span className="block text-xs text-tinta-suave">
                          {href === "/camara" ? "En vivo y grabaciones" : tareasPendientes ? `${tareasPendientes} ${tareasPendientes === 1 ? "pendiente" : "pendientes"}` : "Todo hecho"}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </>
          )}
        </nav>

        <div style={{ "--n": 8 } as CSSProperties} className="renglon absolute inset-x-5 bottom-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onNuevaVenta}
            className="flex min-h-control-g items-center gap-2 rounded-full bg-acento px-6 text-base font-semibold text-white shadow-lg shadow-acento/30 active:scale-95"
          >
            <IconoNuevaVenta />
            Vender
          </button>
          {conSalir && (
            <div className="flex items-center rounded-full bg-white/75 px-1 shadow-md" onClick={(e) => e.stopPropagation()}>
              <CambiarUsuario esEmpleado={esEmpleado} redondo />
              {!esEmpleado && <BotonSalir className="min-h-control-g rounded-full px-4 text-sm font-medium active:bg-tinta/10 disabled:opacity-45" />}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
