import { partirNombre } from "@/lib/nombre-visible";

/**
 * El nombre de un producto en tres capas, como una tarjeta de Mercado Libre:
 * la marca chica arriba, el nombre en el medio y el tamaño en una etiqueta.
 * Sólo se ve así: lo que se guarda sigue siendo el nombre entero.
 */
export default function NombreProducto({
  nombre,
  marca,
  tamano = "normal",
  centrado = false,
  lineas = 2,
  enLinea = false,
}: {
  nombre: string;
  marca: string | null | undefined;
  tamano?: "chico" | "normal";
  centrado?: boolean;
  /** cuántas líneas ocupa el nombre antes de cortarse */
  lineas?: 1 | 2;
  /** todo en una sola línea (marca, nombre y tamaño), para renglones bajos */
  enLinea?: boolean;
}) {
  const p = partirNombre(nombre, marca ?? null);
  const chico = tamano === "chico";
  if (enLinea) {
    return (
      <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
        {p.marca && (
          <span className="max-w-full truncate text-[10px] font-medium uppercase leading-none tracking-wider text-tinta-suave">
            {p.marca}
          </span>
        )}
        <span className="flex min-w-0 max-w-full items-center gap-1.5">
          <span className="line-clamp-2 min-w-0 text-[0.9375rem] font-medium leading-tight tracking-tight">
            {p.nombre}
          </span>
          {p.tamano && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-papel-hondo px-2 py-0.5 text-[11px] leading-none text-tinta-suave">
              {p.tamano}
            </span>
          )}
        </span>
      </span>
    );
  }
  return (
    <span
      className={`flex min-w-0 flex-col gap-0.5 ${centrado ? "items-center text-center" : "items-start text-left"}`}
    >
      {p.marca && (
        <span className="max-w-full truncate text-[10px] font-medium uppercase leading-none tracking-wider text-tinta-suave">
          {p.marca}
        </span>
      )}
      <span
        className={`${lineas === 1 ? "line-clamp-1" : "line-clamp-2"} font-medium leading-tight tracking-tight ${chico ? "text-[11px]" : "text-[0.9375rem]"}`}
      >
        {p.nombre}
      </span>
      {p.tamano && (
        <span className="mt-0.5 max-w-full truncate rounded-full bg-papel-hondo px-2 py-0.5 text-[11px] leading-none text-tinta-suave">
          {p.tamano}
        </span>
      )}
    </span>
  );
}
