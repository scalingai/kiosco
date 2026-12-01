import { barrasEan13 } from "@/lib/codigos";

/**
 * Un EAN-13 dibujado en SVG, para imprimir.
 *
 * Una barra por módulo, con 9 módulos en blanco a cada lado (la "zona quieta"
 * que el lector necesita para saber dónde empieza). Si el código no cierra no
 * dibuja nada: una etiqueta que escanea mal es peor que una sin código.
 */
export default function BarrasEan({ codigo }: { codigo: string }) {
  const barras = barrasEan13(codigo);
  if (!barras) return null;
  const margen = 9;
  return (
    <svg
      viewBox={`0 0 ${barras.length + margen * 2} 40`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Código de barras ${codigo}`}
    >
      <rect width="100%" height="100%" fill="#fff" />
      {[...barras].map((b, i) =>
        b === "1" ? (
          <rect key={i} x={margen + i} y={0} width={1} height={40} fill="#000" />
        ) : null,
      )}
    </svg>
  );
}
