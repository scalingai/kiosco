/**
 * Lo que arranca una sola vez con el servidor (convención de Next:
 * `register()` en `src/instrumentation.ts`).
 *
 * Acá corren el reloj de los avisos de tareas y el vigía de cobros y ventas.
 *
 * El de las tareas: cada minuto mira si hay alguna
 * a la que le llegó la hora y le manda el aviso a quien le toca (Agus, 07/12).
 * Es un `setInterval` del proceso y no un cron aparte porque la app corre en
 * un solo contenedor; si un día corren varios, cada aviso igual sale una sola
 * vez (`mandarAvisosPendientes` toma la fila antes de mandar).
 *
 * Sólo en el runtime de Node: en Edge no hay base ni timers largos. Y no en
 * `next build`, que también importa este archivo.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const global = globalThis as unknown as { __relojDeAvisos?: boolean };
  if (global.__relojDeAvisos) return;
  global.__relojDeAvisos = true;

  const { mandarAvisosPendientes } = await import("@/lib/tareas");
  const vuelta = () =>
    mandarAvisosPendientes().catch((error) => console.error("[avisos] vuelta fallida:", error));
  setTimeout(vuelta, 15_000);
  setInterval(vuelta, 60_000);

  // El vigía de la plata (08/12): cobra las transferencias que esperan y
  // avisa cobros y ventas al celular. Ver `src/lib/vigia-cobros.ts`. Cada 20 s
  // desde el 14/12 (antes cada minuto: Agus lo quería más rápido). Es UNA
  // consulta a Mercado Pago por vuelta; si una vuelta tarda más, la siguiente
  // no se pisa (`corriendo`).
  const { vueltaDelVigia } = await import("@/lib/vigia-cobros");
  setTimeout(vueltaDelVigia, 20_000);
  setInterval(vueltaDelVigia, 20_000);

  // Las grabaciones de la cámara se borran a los 7 días (única excepción a
  // «nada se borra»: no son historia del negocio). Una vez por hora alcanza.
  const { borrarGrabacionesViejas, transcribirPendientes } = await import("@/lib/camara");
  const limpiar = () =>
    borrarGrabacionesViejas().catch((error) => console.error("[camara] limpieza fallida:", error));
  setTimeout(limpiar, 30_000);
  setInterval(limpiar, 3_600_000);

  // Cada 5 minutos se transcriben los tramos que todavía no tienen texto, de a
  // uno (ver `transcribirPendientes`). Sólo en producción: en dev no hay
  // transcriptor, salvo que se prenda a propósito con CAMARA_TRANSCRIBIR=1.
  if (process.env.NODE_ENV === "production" || process.env.CAMARA_TRANSCRIBIR === "1") {
    const transcribir = () =>
      transcribirPendientes().catch((error) => console.error("[camara] transcripción fallida:", error));
    setTimeout(transcribir, 60_000);
    setInterval(transcribir, 300_000);
  }
}
