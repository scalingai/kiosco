"use client";

import { useEffect, useRef } from "react";

/** En el celular las solapas no entran todas: corre la barra hasta que la abierta se vea entera. */
export default function CentrarActiva({ ruta }: { ruta: string }) {
  const ancla = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const barra = ancla.current?.parentElement;
    const abierta = barra?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!barra || !abierta) return;
    const b = barra.getBoundingClientRect();
    const a = abierta.getBoundingClientRect();
    barra.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
  }, [ruta]);
  return <span ref={ancla} hidden />;
}
