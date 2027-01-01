"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Algo que entra con una animación la primera vez que se ve (Agus, 01/01: «que
 * nada aparezca de golpe»). Marca `data-visible` y el resto lo hace el CSS: la
 * entrada de la caja y, adentro, lo que lleve `dibuja`, `crece-x` o `crece-y`
 * (ver `globals.css`).
 *
 * Se anima UNA vez: el Inicio se refresca solo cada dos minutos y no puede
 * ponerse a bailar mientras alguien lo lee.
 */
export default function Aparece({
  children,
  className = "",
  demora = 0,
}: {
  children: ReactNode;
  className?: string;
  /** milisegundos: para que entren en fila y no todos juntos */
  demora?: number;
}) {
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const nodo = caja.current;
    if (!nodo) return;
    const ojo = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return;
        nodo.dataset.visible = "";
        ojo.disconnect();
      },
      { threshold: 0.08 },
    );
    ojo.observe(nodo);
    return () => ojo.disconnect();
  }, []);

  return (
    <div ref={caja} className={"aparece " + className} style={{ "--demora": `${demora}ms` } as CSSProperties}>
      {children}
    </div>
  );
}
