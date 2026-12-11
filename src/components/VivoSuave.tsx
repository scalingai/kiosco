"use client";

import { useEffect, useRef, useState } from "react";

/**
 * El en vivo con «colchón» (Agus, 11/12: «que no se vea tan trabado, con unos
 * segundos de demora»). Los cuadros llegan a los tirones porque cada uno es una
 * subida desde la compu del mostrador; si se muestran apenas llegan, el video
 * salta. Acá se juntan unos segundos y se dibujan respetando la hora en que la
 * cámara los SACÓ (`X-Capturado`, el reloj del transmisor), así salen parejos
 * aunque hayan llegado amontonados. Es lo mismo que hace cualquier reproductor
 * de streaming: un poco de demora a cambio de fluidez.
 */
const DEMORA_MS = 2000;
// Si el colchón se va de mambo (la pestaña estuvo en segundo plano, un corte
// largo), se vuelve a sincronizar en vez de quedar minutos atrasado.
const DESFASE_MAXIMO_MS = 6000;

type Cuadro = { capturado: number; imagen: ImageBitmap };

const SEPARADOR = new TextEncoder().encode("\r\n\r\n");

function buscar(datos: Uint8Array, patron: Uint8Array, desde = 0): number {
  afuera: for (let i = desde; i <= datos.length - patron.length; i++) {
    for (let j = 0; j < patron.length; j++) if (datos[i + j] !== patron[j]) continue afuera;
    return i;
  }
  return -1;
}

// Si en este tiempo no se dibujó ningún cuadro, se vuelve al <img> MJPEG de
// siempre (sin colchón): mejor trabado que negro.
const ESPERA_ANTES_DE_RESPALDO_MS = 6000;

export default function VivoSuave({ abierto, onCorte }: { abierto: boolean; onCorte: () => void }) {
  const lienzoRef = useRef<HTMLCanvasElement | null>(null);
  const [respaldo, setRespaldo] = useState(false);
  const dibujadosRef = useRef(0);
  const corteRef = useRef(onCorte);
  useEffect(() => {
    corteRef.current = onCorte;
  }, [onCorte]);

  useEffect(() => {
    if (!abierto || respaldo) return;
    const vigia = setTimeout(() => {
      if (dibujadosRef.current === 0) setRespaldo(true);
    }, ESPERA_ANTES_DE_RESPALDO_MS);
    const control = new AbortController();
    const cola: Cuadro[] = [];
    // reloj de reproducción: hora del transmisor que toca mostrar = Date.now() - base
    let base: number | null = null;
    let cuadro: number | null = null;
    let mostrado: ImageBitmap | null = null;

    const dibujar = () => {
      cuadro = requestAnimationFrame(dibujar);
      if (base === null || cola.length === 0) return;
      const toca = Date.now() - base;
      // Resincroniza si quedamos muy atrás o muy adelante de lo que llega.
      const ultimo = cola[cola.length - 1].capturado;
      if (ultimo - toca > DESFASE_MAXIMO_MS || toca - ultimo > DESFASE_MAXIMO_MS) {
        base = Date.now() - (ultimo - DEMORA_MS);
        return;
      }
      let elegido: Cuadro | null = null;
      while (cola.length > 0 && cola[0].capturado <= toca) {
        if (elegido) elegido.imagen.close();
        elegido = cola.shift()!;
      }
      if (!elegido) return;
      const lienzo = lienzoRef.current;
      const ctx = lienzo?.getContext("2d");
      if (lienzo && ctx) {
        if (lienzo.width !== elegido.imagen.width || lienzo.height !== elegido.imagen.height) {
          lienzo.width = elegido.imagen.width;
          lienzo.height = elegido.imagen.height;
        }
        ctx.drawImage(elegido.imagen, 0, 0);
        dibujadosRef.current++;
      }
      mostrado?.close();
      mostrado = elegido.imagen;
    };
    cuadro = requestAnimationFrame(dibujar);

    const meter = async (bytes: Uint8Array, capturado: number) => {
      try {
        const imagen = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/jpeg" }));
        if (control.signal.aborted) return imagen.close();
        if (base === null) base = Date.now() - (capturado - DEMORA_MS);
        // Las subidas van en paralelo: pueden llegar desordenadas.
        let i = cola.length;
        while (i > 0 && cola[i - 1].capturado > capturado) i--;
        cola.splice(i, 0, { capturado, imagen });
        while (cola.length > 120) cola.shift()!.imagen.close();
      } catch {
        // un JPEG roto se saltea
      }
    };

    (async () => {
      try {
        const r = await fetch("/api/camara/vivo", { cache: "no-store", signal: control.signal });
        if (!r.ok || !r.body) throw new Error("sin stream");
        const lector = r.body.getReader();
        let datos = new Uint8Array(0);
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          const juntos = new Uint8Array(datos.length + value.length);
          juntos.set(datos);
          juntos.set(value, datos.length);
          datos = juntos;
          // Cada parte: --cuadro\r\n<cabeceras>\r\n\r\n<JPEG de Content-Length>\r\n
          for (;;) {
            const finCabeceras = buscar(datos, SEPARADOR);
            if (finCabeceras < 0) break;
            const cabeceras = new TextDecoder().decode(datos.subarray(0, finCabeceras));
            const largo = Number(/content-length:\s*(\d+)/i.exec(cabeceras)?.[1]);
            const capturado = Number(/x-capturado:\s*(\d+)/i.exec(cabeceras)?.[1]) || Date.now();
            const inicio = finCabeceras + SEPARADOR.length;
            if (!Number.isFinite(largo) || largo <= 0) {
              datos = datos.subarray(inicio);
              continue;
            }
            if (datos.length < inicio + largo) break;
            void meter(datos.slice(inicio, inicio + largo), capturado);
            datos = datos.subarray(inicio + largo);
          }
        }
        throw new Error("se cortó");
      } catch {
        if (!control.signal.aborted) corteRef.current();
      }
    })();

    return () => {
      clearTimeout(vigia);
      control.abort();
      if (cuadro !== null) cancelAnimationFrame(cuadro);
      for (const c of cola) c.imagen.close();
      mostrado?.close();
    };
  }, [abierto, respaldo]);

  if (respaldo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={abierto ? "/api/camara/vivo" : undefined}
        alt="Cámara en vivo"
        className="aspect-video w-full bg-black object-contain"
        onError={() => onCorte()}
      />
    );
  }

  return (
    <canvas
      ref={lienzoRef}
      aria-label="Cámara en vivo"
      role="img"
      className="aspect-video w-full bg-black object-contain"
    />
  );
}
