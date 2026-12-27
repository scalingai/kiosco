import type { Metadata } from "next";
import Link from "next/link";
import CabeceraInicio from "@/components/CabeceraInicio";
import VisorCamara from "@/components/VisorCamara";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Cámara · El Osito" };

export default function PaginaCamara() {
  return (
    <div className="space-y-3">
      <CabeceraInicio activa="/camara">
        <Link href="/camara/transmisor" className="text-sm text-acento hover:underline">
          Abrir el transmisor
        </Link>
      </CabeceraInicio>
      <VisorCamara />
    </div>
  );
}
