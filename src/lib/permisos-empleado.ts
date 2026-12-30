/**
 * Lo que puede abrir el usuario empleado (Agus, 30/12): las ventas del día,
 * Vender —que es una hoja encima, no una ruta— y el asistente de D.
 *
 * Es una lista de lo que SÍ: una pantalla o una API nueva le queda cerrada sin
 * que nadie se acuerde de sumarla.
 */
export function puedeElEmpleado(metodo: string, ruta: string, params: URLSearchParams): boolean {
  if (ruta === "/ventas") return true;
  // Los dibujos sueltos de `public/` (el logo del menú): no son datos.
  if (metodo === "GET" && /^\/[\w-]+\.(png|svg|webp|ico)$/.test(ruta)) return true;

  if (ruta === "/api/asistente/stream") return metodo === "GET" && params.get("q") === "d";
  if (ruta === "/api/asistente/adjunto") return metodo === "GET";
  if (ruta === "/api/asistente/dictado") return metodo === "POST";

  // La compu del mostrador transmite la cámara desde otra pestaña: pasarla a
  // empleado no la puede cortar. Transmitir sí; mirar o ver grabaciones, no.
  if (ruta === "/camara/transmisor") return true;
  if (ruta === "/api/camara/cuadro" || ruta === "/api/camara/tramo") return metodo === "POST";

  return false;
}
