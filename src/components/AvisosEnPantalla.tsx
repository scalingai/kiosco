"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Aviso = { id: number; titulo: string; texto: string; url?: string; etiqueta?: string };

/** Cada cuánto se pregunta si hay avisos nuevos. */
const CADA_MS = 8000;
/** Cuánto queda el cartelito en pantalla si nadie lo toca. */
const DURA_MS = 9000;
/** Cuántos a la vez: los más viejos se van. */
const A_LA_VEZ = 4;

/**
 * Los cobros y las ventas como cartelitos adentro de la app (Agus, 08/12): en
 * el celular llega el push, pero en la compu no aparecía nada. Arriba a la
 * derecha, con una barrita que se achica hasta que se va solo; la cruz lo
 * cierra y tocarlo lleva a donde dice. Con el mouse encima se queda quieto.
 *
 * Sólo en pantalla grande: en el celular ya está el aviso del sistema y dos
 * avisos por lo mismo serían ruido.
 */
export default function AvisosEnPantalla() {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const ultimo = useRef(-1);

  useEffect(() => {
    let vivo = true;
    async function mirar() {
      if (document.hidden && ultimo.current >= 0) return;
      try {
        const r = await fetch(`/api/avisos?desde=${ultimo.current}`, { cache: "no-store" });
        if (!r.ok) return;
        const datos = (await r.json()) as { ultimo: number; avisos: Aviso[] };
        if (!vivo) return;
        // Si el servidor se reinició, el contador volvió a empezar.
        const primera = ultimo.current < 0 || datos.ultimo < ultimo.current;
        ultimo.current = datos.ultimo;
        if (primera || !datos.avisos.length) return;
        setAvisos((antes) => {
          let lista = antes;
          for (const a of datos.avisos) {
            // Los de la misma etiqueta se reemplazan (las ventas del día).
            lista = a.etiqueta ? lista.filter((x) => x.etiqueta !== a.etiqueta) : lista;
            lista = [...lista, a];
          }
          return lista.slice(-A_LA_VEZ);
        });
      } catch {
        // Sin red: el próximo intento lo vuelve a probar.
      }
    }
    mirar();
    const t = setInterval(mirar, CADA_MS);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);

  const cerrar = (id: number) => setAvisos((l) => l.filter((a) => a.id !== id));

  if (!avisos.length) return null;
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[60] hidden w-80 flex-col gap-2 escritorio:flex">
      {avisos.map((a) => (
        <Cartelito key={a.id} aviso={a} onCerrar={() => cerrar(a.id)} />
      ))}
    </div>
  );
}

function Cartelito({ aviso, onCerrar }: { aviso: Aviso; onCerrar: () => void }) {
  const router = useRouter();
  const [quieto, setQuieto] = useState(false);
  const resta = useRef(DURA_MS);
  const [ancho, setAncho] = useState(100);

  useEffect(() => {
    if (quieto) return;
    const paso = 100;
    const t = setInterval(() => {
      resta.current -= paso;
      setAncho(Math.max(0, (resta.current / DURA_MS) * 100));
      if (resta.current <= 0) onCerrar();
    }, paso);
    return () => clearInterval(t);
  }, [quieto, onCerrar]);

  const entro = aviso.titulo.startsWith("Entró");

  return (
    <div
      role="status"
      onMouseEnter={() => setQuieto(true)}
      onMouseLeave={() => setQuieto(false)}
      className="pointer-events-auto overflow-hidden rounded-superficie border border-linea bg-tarjeta shadow-xl"
    >
      <div className="flex items-start gap-3 p-3">
        <span
          aria-hidden
          className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-base ${
            entro ? "bg-pago-tenue text-pago" : "bg-acento-tenue text-acento"
          }`}
        >
          {entro ? "$" : "🛒"}
        </span>
        <button
          type="button"
          onClick={() => {
            if (aviso.url) router.push(aviso.url);
            onCerrar();
          }}
          className="min-w-0 flex-1 text-left"
        >
          <p className="font-semibold text-tinta">{aviso.titulo}</p>
          <p className="text-sm text-tinta-suave">{aviso.texto}</p>
        </button>
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar"
          className="-mr-1 -mt-1 flex size-7 shrink-0 items-center justify-center rounded-full text-tinta-suave hover:bg-papel-hondo"
        >
          ×
        </button>
      </div>
      <div className="h-1 bg-papel-hondo">
        <div
          className={`h-full ${entro ? "bg-pago" : "bg-acento"} transition-[width] duration-100 ease-linear`}
          style={{ width: `${ancho}%` }}
        />
      </div>
    </div>
  );
}
