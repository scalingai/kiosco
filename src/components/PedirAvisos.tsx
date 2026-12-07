"use client";

import { useEffect, useState } from "react";
import Boton from "@/components/ui/Boton";
import Aviso from "@/components/ui/Aviso";
import { avisosSoportados, suscribir, suscripcionActual } from "@/lib/suscribir-avisos";

const CLAVE_DESPUES = "osito_avisos_despues";
const UN_DIA = 24 * 60 * 60 * 1000;

/**
 * La ventanita que aparece sola la primera vez que alguien abre la app en un
 * celular sin avisos (Agus, 07/12): «¿De quién es este celular?». Un toque
 * pide el permiso y lo anota a nombre de P o de D, así a cada uno le llegan
 * sólo sus tareas. «Ahora no» la calla por un día. Si el aparato ya está
 * anotado, o el permiso está bloqueado, no aparece.
 */
export default function PedirAvisos({ llave }: { llave: string | null }) {
  const [visible, setVisible] = useState(false);
  const [ocupado, setOcupado] = useState<"p" | "d" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);

  useEffect(() => {
    if (!llave || !avisosSoportados()) return;
    if (Notification.permission === "denied") return;
    const despues = Number(localStorage.getItem(CLAVE_DESPUES) || 0);
    if (Date.now() - despues < UN_DIA) return;
    let vivo = true;
    // Un respiro para no tapar la pantalla apenas carga.
    const t = setTimeout(async () => {
      const sub = await suscripcionActual().catch(() => null);
      if (vivo && !sub) setVisible(true);
    }, 1500);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [llave]);

  if (!visible || !llave) return null;

  async function elegir(quien: "p" | "d") {
    setOcupado(quien);
    setError(null);
    try {
      await suscribir(llave!, quien);
      setListo(quien === "p" ? "Agustín P" : "Agustín D");
      setTimeout(() => setVisible(false), 1800);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo activar");
    } finally {
      setOcupado(null);
    }
  }

  function despues() {
    localStorage.setItem(CLAVE_DESPUES, String(Date.now()));
    setVisible(false);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-tinta/35 p-4 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Activar avisos"
        className="w-full max-w-sm space-y-4 rounded-3xl bg-papel p-5 shadow-2xl"
      >
        {listo ? (
          <p className="py-4 text-center text-lg font-medium">
            ✓ Listo, este celular es de {listo}.
          </p>
        ) : (
          <>
            <div className="space-y-1">
              <h2 className="font-display text-xl">¿De quién es este celular?</h2>
              <p className="text-sm text-tinta-suave">
                Así te llegan los avisos de tus tareas, y sólo los tuyos.
              </p>
            </div>
            <div className="grid gap-2">
              <Boton tamano="grande" ancho cargando={ocupado === "p"} disabled={!!ocupado} onClick={() => elegir("p")}>
                Soy Agustín P
              </Boton>
              <Boton
                tamano="grande"
                variante="secundario"
                ancho
                cargando={ocupado === "d"}
                disabled={!!ocupado}
                onClick={() => elegir("d")}
              >
                Soy Agustín D
              </Boton>
            </div>
            {error && <Aviso tono="error">{error}</Aviso>}
            <button type="button" onClick={despues} className="w-full py-1 text-sm text-tinta-suave">
              Ahora no
            </button>
          </>
        )}
      </div>
    </div>
  );
}
