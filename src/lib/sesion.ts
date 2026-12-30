/**
 * Portón de entrada: un PIN que vive en la variable de entorno `PIN_ACCESO`.
 *
 * El PIN nunca sale del servidor. Lo que viaja al navegador es una cookie
 * firmada con HMAC usando el propio PIN como clave, así que no se puede
 * fabricar sin conocerlo — y si cambiás el PIN, todas las sesiones se caen solas.
 *
 * Usa Web Crypto (no `node:crypto`) porque esto también corre en el middleware,
 * que va sobre el runtime Edge.
 */

export const COOKIE_SESION = "osito_sesion";

/**
 * Quién está usando la app. El admin (los socios) entra con el PIN; el empleado
 * no tiene PIN y ve sólo Vender y las ventas del día (Agus, 30/12).
 */
export type Rol = "admin" | "empleado";

/**
 * Este aparato ya se habilitó alguna vez con el PIN: desde acá se puede entrar
 * como empleado sin PIN. Sin esto, «empleado sin PIN» sería cualquiera que
 * abra la dirección desde internet.
 */
export const COOKIE_APARATO = "osito_aparato";

/** Un año: el empleado no tiene PIN para renovar su sesión. */
export const DURACION_EMPLEADO_MS = 365 * 24 * 60 * 60 * 1000;

/** Un mes: en el mostrador nadie quiere tipear el PIN todos los días. */
export const DURACION_MS = 30 * 24 * 60 * 60 * 1000;

export function pinConfigurado(): string | null {
  const pin = process.env.PIN_ACCESO?.trim();
  return pin ? pin : null;
}

async function firmar(datos: string, clave: string): Promise<string> {
  const codificador = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    codificador.encode(clave),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const firma = await crypto.subtle.sign("HMAC", key, codificador.encode(datos));
  return Array.from(new Uint8Array(firma))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Comparación de tiempo constante: comparar con === filtra el secreto. */
export function igualesEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) {
    diferencia |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diferencia === 0;
}

export function pinCorrecto(intento: string, pin: string): boolean {
  return igualesEnTiempoConstante(intento.trim(), pin);
}

export async function crearToken(pin: string): Promise<string> {
  const vence = String(Date.now() + DURACION_MS);
  return `${vence}.${await firmar(vence, pin)}`;
}

export async function tokenValido(
  token: string | undefined,
  pin: string,
): Promise<boolean> {
  if (!token) return false;
  const [vence, firma] = token.split(".");
  if (!vence || !firma || !/^\d+$/.test(vence)) return false;
  if (Number(vence) < Date.now()) return false;
  return igualesEnTiempoConstante(firma, await firmar(vence, pin));
}

type Marca = "empleado" | "aparato";

/**
 * Los otros dos tokens: `vence.marca.firma`, con la marca adentro de lo que se
 * firma. Tres partes a propósito: `tokenValido` espera la firma en la segunda,
 * así que un token de empleado nunca pasa por uno de admin.
 */
export async function crearTokenMarcado(marca: Marca, pin: string): Promise<string> {
  const vence = String(Date.now() + DURACION_EMPLEADO_MS);
  return `${vence}.${marca}.${await firmar(`${marca}:${vence}`, pin)}`;
}

export async function tokenMarcadoValido(
  marca: Marca,
  token: string | undefined,
  pin: string,
): Promise<boolean> {
  if (!token) return false;
  const [vence, cual, firma] = token.split(".");
  if (!vence || cual !== marca || !firma || !/^\d+$/.test(vence)) return false;
  if (Number(vence) < Date.now()) return false;
  return igualesEnTiempoConstante(firma, await firmar(`${marca}:${vence}`, pin));
}

/** El rol que dice la cookie de sesión, o null si no hay sesión. */
export async function rolDelToken(token: string | undefined, pin: string): Promise<Rol | null> {
  if (await tokenValido(token, pin)) return "admin";
  if (await tokenMarcadoValido("empleado", token, pin)) return "empleado";
  return null;
}

/**
 * Quién está mirando, o null si no pasó el portón.
 *
 * El middleware protege las páginas, pero NO el layout: `/entrar` está fuera de
 * su matcher —tiene que estarlo, es el portón— y aun así se dibuja adentro del
 * layout raíz. Todo lo que el layout cargue viaja al navegador de cualquiera
 * que abra la pantalla de login, sin PIN.
 *
 * Por eso esto existe y se usa ahí: es el único lugar donde el layout puede
 * preguntar lo que el middleware ya sabe.
 */
export async function rolActual(): Promise<Rol | null> {
  const pin = pinConfigurado();
  // Sin PIN configurado no hay portón que pasar: la app es abierta a propósito
  // (es la instalación de alguien que todavía no le puso clave).
  if (!pin) return "admin";
  const { cookies } = await import("next/headers");
  return rolDelToken((await cookies()).get(COOKIE_SESION)?.value, pin);
}

/** Si desde este aparato se puede entrar como empleado sin PIN. */
export async function aparatoHabilitado(): Promise<boolean> {
  const pin = pinConfigurado();
  if (!pin) return false;
  const { cookies } = await import("next/headers");
  return tokenMarcadoValido("aparato", (await cookies()).get(COOKIE_APARATO)?.value, pin);
}

/**
 * A dónde mandar después de entrar. Sólo rutas internas: sin esto, un link con
 * `?volver=https://otra-cosa` convierte el login en un redirector abierto.
 */
export function destinoSeguro(volver: string | null | undefined): string {
  if (!volver) return "/";
  if (!volver.startsWith("/") || volver.startsWith("//")) return "/";
  return volver;
}

/**
 * La llave de la carga remota (`/api/carga`): un token largo en `CARGA_TOKEN`.
 *
 * Es OTRA llave que el PIN a propósito. El PIN se tipea en el mostrador y es
 * corto; esta la usa una máquina y se puede rotar sin cerrarle la sesión a
 * nadie. Si la variable no está, la carga remota no existe: el endpoint
 * contesta 404 como si no hubiera nada ahí.
 */
export function tokenDeCarga(): string | null {
  const token = process.env.CARGA_TOKEN?.trim();
  // Un token corto se adivina. Mejor apagado que con una llave de juguete.
  return token && token.length >= 32 ? token : null;
}

export function cargaAutorizada(cabecera: string | null, token: string): boolean {
  if (!cabecera?.startsWith("Bearer ")) return false;
  return igualesEnTiempoConstante(cabecera.slice(7).trim(), token);
}
