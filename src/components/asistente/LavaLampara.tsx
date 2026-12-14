/**
 * El fondo «lava lámpara» del globito, copiado de AppGenda (naviacloud:
 * src/components/aura/lava-lampara.tsx) con los colores de la marca del kiosco:
 * el rojo de `--color-marca` y sus vecinos. Las manchas
 * ya NO se mueven (Agus, 14/12: la animación consumía memoria): quedan quietas.
 */
export default function LavaLampara() {
  return (
    <span className="absolute inset-0 overflow-hidden rounded-full" style={{ background: "#5c0b0b" }}>
      <span
        className="absolute rounded-full"
        style={{ width: "115%", height: "115%", background: "radial-gradient(circle, #b91c1c 0%, #7f1010 70%)", opacity: 0.75, top: "-10%", left: "-15%" }}
      />
      <span
        className="absolute rounded-full"
        style={{ width: "115%", height: "115%", background: "radial-gradient(circle, #991b1b 0%, #5c0b0b 65%)", opacity: 0.7, top: "15%", right: "-20%" }}
      />
      <span
        className="absolute rounded-full"
        style={{ width: "115%", height: "115%", background: "radial-gradient(circle, #ef4444 0%, #7f1010 70%)", opacity: 0.55, top: "45%", left: "5%" }}
      />
      <span
        className="absolute rounded-full"
        style={{ width: "115%", height: "115%", background: "radial-gradient(circle, #dc2626 0%, #5c0b0b 75%)", opacity: 0.62, bottom: "-15%", right: "-5%" }}
      />
    </span>
  );
}
