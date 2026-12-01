import type { TamanoControl } from "@/components/ui/Boton";

const ALTO: Record<TamanoControl, string> = {
  chico: "min-h-control-c text-xs",
  medio: "min-h-control-m text-sm",
  grande: "min-h-control-g text-sm",
};

/**
 * Elegir UNA de pocas opciones (2 a 4), todas a la vista: el medio de pago,
 * en blanco o en negro. Mejor que un desplegable cuando las opciones son
 * pocas y se usan siempre, porque se elige con un toque y sin abrir nada.
 */
export default function Segmentado<T extends string>({
  opciones,
  valor,
  alCambiar,
  etiqueta,
  tamano = "grande",
}: {
  opciones: { valor: T; texto: string }[];
  valor: T;
  alCambiar: (valor: T) => void;
  /** qué se está eligiendo, para lectores de pantalla */
  etiqueta: string;
  tamano?: TamanoControl;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={etiqueta}
      className="grid gap-1.5"
      style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}
    >
      {opciones.map((o) => {
        const elegida = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={elegida}
            onClick={() => alCambiar(o.valor)}
            className={
              "rounded-control border px-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento " +
              ALTO[tamano] +
              " " +
              (elegida
                ? "border-tinta bg-tinta font-medium text-white"
                : "border-linea bg-tarjeta text-tinta hover:border-tinta-suave")
            }
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}
