import { NextResponse, type NextRequest } from "next/server";
import { puedeElEmpleado } from "@/lib/permisos-empleado";
import { COOKIE_SESION, pinConfigurado, rolDelToken } from "@/lib/sesion";

export async function middleware(request: NextRequest) {
  const pin = pinConfigurado();

  if (!pin) {
    // En desarrollo se trabaja sin PIN. En producción, no: quedarse sin portón
    // porque alguien se olvidó de poner la variable es justo lo que no puede
    // pasar en una app que muestra la deuda de gente real.
    if (process.env.NODE_ENV === "production") {
      return new NextResponse(
        "Falta configurar PIN_ACCESO en las variables de entorno.",
        { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }
    return NextResponse.next();
  }

  const rol = await rolDelToken(request.cookies.get(COOKIE_SESION)?.value, pin);
  if (rol === "admin") return NextResponse.next();

  // El empleado: sólo lo suyo. Lo demás no se le esconde, se le niega acá.
  if (rol === "empleado") {
    const { pathname, searchParams } = request.nextUrl;
    if (puedeElEmpleado(request.method, pathname, searchParams)) return NextResponse.next();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Eso es sólo para el administrador." }, { status: 403 });
    }
    const ventas = request.nextUrl.clone();
    ventas.pathname = "/ventas";
    ventas.search = "";
    return NextResponse.redirect(ventas);
  }

  // La API contesta JSON, no un redirect a HTML: si la sesión vence en medio de
  // una grabación, el cliente tiene que poder mostrar un error que se entienda.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Se cerró la sesión. Volvé a entrar con el PIN." },
      { status: 401 },
    );
  }

  const destino = request.nextUrl.clone();
  destino.pathname = "/entrar";
  destino.search = "";
  if (request.nextUrl.pathname !== "/") {
    destino.searchParams.set("volver", request.nextUrl.pathname);
  }
  return NextResponse.redirect(destino);
}

export const config = {
  matcher: [
    /**
     * Todo pasa por el portón menos:
     * - /entrar, que es el portón
     * - los assets y el manifest, que tienen que ser públicos para que Android
     *   e iOS puedan ofrecer instalar la app antes de que nadie ponga el PIN
     * - /sin-conexion, que la sirve el service worker sin red
     * - api/mp/volver y api/mp/aviso, los dos lugares donde el que golpea es
     *   Mercado Pago y no una persona: no tienen ni pueden tener el PIN.
     *
     * Esas dos NO quedan abiertas: cada una se defiende sola y con algo que
     * sólo nosotros podemos producir. `volver` exige un `state` firmado por
     * esta app Y presente en la cookie que dejó `conectar`; `aviso` exige la
     * firma de Mercado Pago y, aun así, no le cree: antes de dar por cobrada
     * una venta le pregunta a la API con nuestro token.
     *
     * - api/carga, la carga remota del catálogo y las compras. La usa una
     *   máquina, no una persona, así que no tiene cookie de PIN: se defiende
     *   sola con `CARGA_TOKEN` (ver `src/app/api/carga/route.ts`), y sin esa
     *   variable contesta 404.
     *
     * `api/mp/conectar` NO está en la lista a propósito: esa la aprieta el
     * dueño desde adentro de la app y tiene que seguir detrás del PIN.
     *
     * - api/widget, el widget de la pantalla del celu (2026-12-16, pedido de
     *   Agus). Un widget no puede guardar el PIN, así que es público: devuelve
     *   SÓLO totales del día y de la semana (facturación, cantidad de ventas,
     *   ticket promedio). Nada de clientes, costos, proveedores ni renglones.
     * - /tienda, que es la vidriera: la mira un cliente desde la calle y por
     *   eso tiene que ser pública. Lo que la hace segura no es el PIN sino la
     *   consulta: `listarVidriera()` NO selecciona costos, proveedores ni
     *   clientes, así que no hay nada sensible que se pueda filtrar de ahí.
     * - /productos/ y /rubros/, que son las FOTOS que dibuja esa vidriera. Sin
     *   esto la página es pública pero sus imágenes no: cada una redirige a
     *   /entrar y el cliente ve una góndola de íconos rotos. Lo que se expone
     *   es la foto de un paquete de galletitas, que es justo lo que la
     *   vidriera existe para mostrar.
     * - /paisaje/, la foto de atrás de la app: se ve ya en /entrar.
     * - /pagar, la página del QR del mostrador (2026-12-20, pedido de Agus):
     *   muestra SÓLO el alias de cobro, que ya está impreso en el cartel. No
     *   lee la base.
     */
    "/((?!entrar|sin-conexion|tienda|pagar|productos/|rubros/|paisaje/|api/mp/volver|api/mp/aviso|api/carga|api/widget|sw\\.js|manifest\\.webmanifest|icon\\.png|apple-icon\\.png|oso\\.png|logo\\.png|iconos/|_next/).*)",
  ],
};
