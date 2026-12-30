import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { rolActual } from "@/lib/sesion";

/**
 * Quién puede llamar a cada acción de `acciones.ts`.
 *
 * El middleware no alcanza: una acción de servidor se invoca por su id contra
 * CUALQUIER ruta donde esté disponible, y `/entrar` está fuera del portón. Así
 * que cada acción pregunta por su cuenta.
 */
const global_ = globalThis as unknown as { __permisoInterno?: AsyncLocalStorage<true> };
const interno = (global_.__permisoInterno ??= new AsyncLocalStorage<true>());

/**
 * Para el código del servidor que ya validó por otro lado quién llama y no
 * tiene cookie de sesión: `/api/carga` (su token) y el aviso de Mercado Pago
 * (su firma).
 */
export function conPermisoInterno<T>(hacer: () => Promise<T>): Promise<T> {
  return interno.run(true, hacer);
}

export async function exigirAdmin(): Promise<void> {
  if (interno.getStore()) return;
  if ((await rolActual()) !== "admin") throw new Error("Eso es sólo para el administrador.");
}

/** Admin o empleado: lo que hace falta para vender y cobrar. */
export async function exigirSesion(): Promise<void> {
  if (interno.getStore()) return;
  if ((await rolActual()) === null) throw new Error("Se cerró la sesión. Volvé a entrar.");
}

/** El empleado habla sólo con el asistente de D (Agus, 30/12). */
export async function exigirAsistente(quien: unknown): Promise<void> {
  return quien === "d" ? exigirSesion() : exigirAdmin();
}
