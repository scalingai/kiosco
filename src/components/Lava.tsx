/**
 * El fondo de marca del panel: rojo con manchas de luz QUIETAS.
 *
 * Hasta el 14/12 era «la lava»: un shader WebGL portado de AppGenda que
 * recalculaba la pantalla entera 60 veces por segundo. Agus lo pidió sacar
 * porque consumía mucha memoria en la compu del mostrador. Quedan las mismas
 * manchas como degradés de CSS, que se pintan una vez y no cuestan nada.
 */

/**
 * El rojo plano de base. Tiene que ser el MISMO valor que `--color-marca` en
 * `globals.css`.
 */
export const COLOR_MARCA = "#8f1212";

/**
 * La superficie de la marca: las manchas rojas, un vidrio que la hunde para que el
 * texto blanco se lea, y un brillo arriba.
 *
 * `velo` "degradado" oscurece hacia abajo (alto de pantalla: el sidebar);
 * "parejo" es plano, para piezas chicas que tienen que empatar entre sí.
 */
export default function FondoMarca({
  velo = "degradado",
}: {
  velo?: "degradado" | "parejo";
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      style={{ backgroundColor: COLOR_MARCA }}
    >
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 45% at 20% 15%, rgba(239,68,68,.55), transparent 70%), radial-gradient(55% 50% at 85% 40%, rgba(220,38,38,.45), transparent 70%), radial-gradient(70% 55% at 35% 90%, rgba(127,16,16,.7), transparent 70%)",
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            velo === "degradado"
              ? "linear-gradient(180deg, rgba(4,40,22,.04), rgba(4,40,22,.26) 60%, rgba(4,40,22,.45))"
              : "rgba(4,40,22,.22)",
        }}
      />
      <div
        className="absolute inset-0 mix-blend-screen"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,.08), transparent 28%), linear-gradient(90deg, transparent 10%, rgba(255,255,255,.05) 50%, transparent 90%)",
        }}
      />
    </div>
  );
}
