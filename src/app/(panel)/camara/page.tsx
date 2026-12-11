import type { Metadata } from "next";
import Link from "next/link";
import CabeceraInicio from "@/components/CabeceraInicio";
import VisorCamara from "@/components/VisorCamara";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Cámara · El Osito" };

export default function PaginaCamara() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="font-display text-2xl leading-none">Inicio</h1>
        <Link href="/camara/transmisor" className="text-sm text-acento hover:underline">
          Abrir el transmisor
        </Link>
      </div>
      <CabeceraInicio activa="/camara" />
      <VisorCamara />
    </div>
  );
}
