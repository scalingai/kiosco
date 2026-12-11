import type { Metadata } from "next";
import Link from "next/link";
import Transmisor from "@/components/Transmisor";

// Sin datos del server, Next la querría prerenderizar en el build, y algo del
// layout del panel usa useSearchParams: el build se cae. Como todas las demás.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Transmisor de cámara · El Osito" };

export default function PaginaTransmisor() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="font-display text-2xl leading-none">Transmisor de cámara</h1>
        <Link href="/camara" className="text-sm text-acento hover:underline">
          Ver la cámara
        </Link>
      </div>
      <p className="text-sm text-tinta-suave">
        Abrí esta página en la compu del mostrador y dejala abierta. No cierres la pestaña.
      </p>
      <Transmisor />
    </div>
  );
}
