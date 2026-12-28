import type { ReactNode } from "react";

export type Columna<T> = {
  /** identifica la columna; no se muestra */
  clave: string;
  titulo: string;
  /** un dibujito al lado del título */
  icono?: ReactNode;
  /** aclaración chica debajo del título, para no tener que explicarlo aparte */
  ayuda?: string;
  /** Los números van a la derecha: así se comparan de un vistazo en columna. */
  numerica?: boolean;
  /** ancho mínimo en clases de Tailwind, ej "min-w-40" */
  ancho?: string;
  celda: (fila: T) => ReactNode;
  /** el pie de la columna, cuando hay algo que totalizar */
  total?: (filas: T[]) => ReactNode;
  /** el título se vuelve un botón que ordena por esta columna (hace falta `orden` + `alOrdenar` en la tabla) */
  ordenable?: boolean;
};

/**
 * La tabla de la app.
 *
 * Es una sola para todo —stock, compras, lo que venga— porque una planilla se
 * lee por costumbre: si cada pantalla alinea distinto, el ojo tiene que volver
 * a aprender dónde mirar en cada una.
 *
 * Dos decisiones que la hacen usable en el mostrador:
 *
 * - **Se reparte el ancho disponible.** No crece a su ancho natural: si lo
 *   hiciera, en una pantalla grande igual aparecería una barra de scroll al
 *   costado con espacio de sobra al lado. El scroll queda sólo como red para
 *   pantallas chicas, donde no hay ancho que repartir.
 * - **La primera columna queda fija.** Sin eso, al correrse a la derecha se
 *   pierde de qué fila es cada número, que es exactamente cuando el dato deja
 *   de servir.
 */
export default function Tabla<T>({
  columnas,
  filas,
  claveDe,
  vacio,
  alClickearFila,
  seleccion,
  cabeceraFija,
  orden,
  alOrdenar,
}: {
  columnas: Columna<T>[];
  filas: T[];
  claveDe: (fila: T) => string;
  /** qué decir cuando no hay nada, en vez de una tabla vacía */
  vacio?: ReactNode;
  alClickearFila?: (fila: T) => void;
  /**
   * La fila de títulos queda arriba al bajar, y el pie de totales abajo. Para
   * eso la tabla scrollea adentro de su propia caja (del alto de la pantalla):
   * con el scroll de la página, el `sticky` no tiene contra qué pegarse porque
   * la caja de la tabla ya scrollea de costado.
   */
  cabeceraFija?: boolean;
  /** el orden actual, para marcar ▲▼ en el encabezado; el orden en sí lo hace quien llama */
  orden?: { clave: string; desc: boolean };
  alOrdenar?: (clave: string) => void;
  /**
   * Con esto la tabla dibuja una columna de casillas al principio. La lista de
   * elegidos vive afuera: así una barra de acciones puede juntar lo marcado en
   * varias tablas a la vez, que es lo que hace falta cuando el catálogo está
   * partido en rubros.
   */
  seleccion?: {
    elegidos: Set<string>;
    alMarcar: (clave: string, marcado: boolean) => void;
    alMarcarTodas: (claves: string[], marcado: boolean) => void;
  };
}) {
  if (filas.length === 0) {
    return (
      <p className="px-1 py-3 text-sm text-tinta-suave in-[.al-borde]:px-4 in-[.al-borde]:py-10 in-[.al-borde]:text-center">
        {vacio ?? "No hay nada para mostrar."}
      </p>
    );
  }

  const hayTotales = columnas.some((c) => c.total);
  const claves = filas.map(claveDe);
  const todasMarcadas =
    !!seleccion && claves.length > 0 && claves.every((c) => seleccion.elegidos.has(c));

  // La primera columna queda quieta al correr la tabla de costado. A lo ancho de la
  // hoja no hace falta, y su fondo blanco tapaba el color de la fila marcada.
  const quieta = "sticky left-0 z-10 bg-tarjeta escritorio:in-[.al-borde]:static escritorio:in-[.al-borde]:bg-transparent ";

  return (
    <div
      className={
        "-mx-4 sm:mx-0 in-[.al-borde]:mx-0 escritorio:in-[.al-borde]:min-h-0 escritorio:in-[.al-borde]:max-h-none escritorio:in-[.al-borde]:flex-1 escritorio:in-[.al-borde]:overflow-auto " +
        (cabeceraFija ? "max-h-[calc(100dvh-13rem)] overflow-auto escritorio:max-h-[calc(100dvh-16.5rem)]" : "overflow-x-auto")
      }
    >
      <table className="w-full border-collapse text-[0.78rem] in-[.al-borde]:text-[0.8125rem] escritorio:in-[.al-borde]:h-full">
        <thead
          className={
            "escritorio:in-[.al-borde]:sticky escritorio:in-[.al-borde]:top-0 escritorio:in-[.al-borde]:z-20 in-[.al-borde]:bg-papel " +
            (cabeceraFija ? "sticky top-0 z-20 bg-tarjeta shadow-[0_1px_0_var(--color-linea)]" : "")
          }
        >
          <tr className="border-b border-linea">
            {seleccion && (
              <th scope="col" className="sticky left-0 z-10 bg-tarjeta px-2 py-2">
                <input
                  type="checkbox"
                  checked={todasMarcadas}
                  aria-label="Marcar todo lo de esta tabla"
                  onChange={(e) =>
                    seleccion.alMarcarTodas(claves, e.target.checked)
                  }
                />
              </th>
            )}
            {columnas.map((columna, i) => (
              <th
                key={columna.clave}
                scope="col"
                className={
                  "px-2 py-2 align-bottom text-xs font-normal text-tinta-suave in-[.al-borde]:font-medium in-[.al-borde]:px-3 in-[.al-borde]:first:pl-4 in-[.al-borde]:last:pr-4 sm:in-[.al-borde]:first:pl-6 sm:in-[.al-borde]:last:pr-6 " +
                  (columna.numerica ? "text-right " : "text-left ") +
                  (columna.ancho ?? "") +
                  // La primera se queda quieta mientras el resto se corre.
                  (i === 0 && !seleccion ? " " + quieta + "in-[.al-borde]:bg-papel" : "")
                }
              >
                {columna.ordenable && alOrdenar ? (
                  <button
                    type="button"
                    onClick={() => alOrdenar(columna.clave)}
                    aria-label={`Ordenar por ${columna.titulo}`}
                    className="inline-flex items-center gap-0.5 hover:text-tinta"
                  >
                    {columna.titulo}
                    <span className={orden?.clave === columna.clave ? "text-tinta" : "opacity-30"}>
                      {orden?.clave === columna.clave ? (orden.desc ? "▼" : "▲") : "↕"}
                    </span>
                  </button>
                ) : (
                  columna.icono ? (
                    // Con ícono alcanza: el nombre queda para el lector de pantalla y al pasar el mouse.
                    <span
                      title={columna.titulo}
                      className="inline-flex items-center whitespace-nowrap align-bottom"
                    >
                      {columna.icono}
                      <span className="sr-only">{columna.titulo}</span>
                    </span>
                  ) : (
                    columna.titulo
                  )
                )}
                {columna.ayuda && (
                  <span className="mt-0.5 block text-[0.65rem] leading-tight opacity-70">
                    {columna.ayuda}
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {filas.map((fila) => (
            <tr
              key={claveDe(fila)}
              onClick={alClickearFila ? () => alClickearFila(fila) : undefined}
              className={
                "group/fila border-b border-linea/70 last:border-0 in-[.al-borde]:hover:bg-papel " +
                (alClickearFila ? "cursor-pointer hover:bg-papel-hondo/60" : "")
              }
            >
              {seleccion && (
                <td
                  className="sticky left-0 z-10 bg-tarjeta px-2 py-2 align-top"
                  // El click de la fila abre la ficha; marcar no tiene que
                  // abrir nada.
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={seleccion.elegidos.has(claveDe(fila))}
                    aria-label="Marcar este producto"
                    onChange={(e) =>
                      seleccion.alMarcar(claveDe(fila), e.target.checked)
                    }
                  />
                </td>
              )}
              {columnas.map((columna, i) => (
                <td
                  key={columna.clave}
                  className={
                    "px-2 py-2 align-top in-[.al-borde]:py-2.5 in-[.al-borde]:align-middle in-[.al-borde]:px-3 in-[.al-borde]:first:pl-4 in-[.al-borde]:last:pr-4 sm:in-[.al-borde]:first:pl-6 sm:in-[.al-borde]:last:pr-6 " +
                    // Un número partido en dos renglones deja de leerse como
                    // número, así que las columnas de plata no cortan.
                    (columna.numerica ? "cifra whitespace-nowrap text-right " : "") +
                    (i === 0 && !seleccion ? quieta : "")
                  }
                >
                  {columna.celda(fila)}
                </td>
              ))}
            </tr>
          ))}
          {/* Con pocas filas, este renglón se estira y deja los totales pegados abajo. */}
          <tr aria-hidden className="hidden h-full escritorio:in-[.al-borde]:table-row">
            <td className="p-0" colSpan={columnas.length + (seleccion ? 1 : 0)} />
          </tr>
        </tbody>

        {hayTotales && (
          <tfoot
            className={
              "escritorio:in-[.al-borde]:sticky escritorio:in-[.al-borde]:bottom-0 escritorio:in-[.al-borde]:z-20 in-[.al-borde]:bg-papel " +
              (cabeceraFija ? "sticky bottom-0 z-20 bg-tarjeta shadow-[0_-1px_0_var(--color-linea)]" : "")
            }
          >
            <tr className="border-t border-linea">
              {seleccion && <td />}
              {columnas.map((columna, i) => (
                <td
                  key={columna.clave}
                  className={
                    "whitespace-nowrap px-2 py-2 text-sm font-medium in-[.al-borde]:py-2.5 in-[.al-borde]:font-semibold in-[.al-borde]:px-3 in-[.al-borde]:first:pl-4 in-[.al-borde]:last:pr-4 sm:in-[.al-borde]:first:pl-6 sm:in-[.al-borde]:last:pr-6 " +
                    (columna.numerica ? "cifra whitespace-nowrap text-right " : "") +
                    (i === 0 ? quieta + "in-[.al-borde]:bg-papel" : "")
                  }
                >
                  {columna.total?.(filas)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/**
 * El guión de "acá no hay nada".
 *
 * No es cosmético. Una celda vacía y una celda que no cargó se ven igual, y en
 * una planilla de plata esa diferencia es la que te hace revisar el dato dos
 * veces. Con el guión, el blanco pasa a significar "esto todavía no se dibujó"
 * y deja de ser ambiguo.
 */
export function Nada() {
  return (
    <span className="text-tinta-suave/40" aria-label="sin dato">
      —
    </span>
  );
}
