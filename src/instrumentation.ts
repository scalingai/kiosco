/**
 * Lo que arranca una sola vez con el servidor (convención de Next:
 * `register()` en `src/instrumentation.ts`).
 *
 * Acá corre el reloj de los avisos de tareas: cada minuto mira si hay alguna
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
}
