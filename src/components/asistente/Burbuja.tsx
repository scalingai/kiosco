"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * El acceso al asistente desde cualquier pantalla: el pedido le surge a Agus
 * mirando una planilla, no en Inicio. Va abajo a la derecha (donde estaba el micrófono del fiado) y no se muestra
 * en el chat mismo. No es una entrada del menú (son cinco y no se suman).
 */
export default function BurbujaAsistente() {
  const ruta = usePathname();
  if (ruta.startsWith("/asistente") || ruta.startsWith("/entrar")) return null;
  return (
    <Link
      href="/asistente"
      aria-label="Abrir el asistente"
      className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-marca shadow-lg ring-2 ring-tarjeta transition-transform hover:scale-105 active:scale-95"
    >
      <Image src="/oso.png" alt="" width={40} height={40} className="h-9 w-9 object-contain" />
    </Link>
  );
}
