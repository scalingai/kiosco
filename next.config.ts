import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite trae un .wasm y un .data que el bundler no debe tocar.
  serverExternalPackages: ["@electric-sql/pglite"],
  output: "standalone",
  // Las únicas imágenes de la app son el logo del oso, a 36 y 88px: optimizarlas
  // no gana nada y evita meter sharp en la imagen del contenedor.
  // Si algún día se suben fotos de productos, sacá esta línea y agregá `sharp`
  // a las dependencias.
  images: { unoptimized: true },
  // Fiado e Historial se sacaron (Agus, 01/01/2027: no se usaban). Un acceso
  // viejo cae en Ventas; los movimientos siguen en la base.
  redirects: async () =>
    ["/fiado", "/historial", "/cliente/:id"].map((source) => ({ source, destination: "/ventas", permanent: false })),
  // Sin esto Turbopack sube buscando un lockfile y agarra uno suelto del home.
  turbopack: { root: __dirname },
  // Las fotos que se le mandan al asistente (facturas, tickets) viajan por una
  // acción de servidor: el límite de 1 MB de Next no alcanza ni para una.
  // Igual el chat las achica en el celular antes de mandarlas.
  // Los tramos de la cámara (hasta 25 MB) pasan por el middleware del PIN, que
  // bufferea el cuerpo y lo corta a los 10 MB si no se sube este tope.
  experimental: { serverActions: { bodySizeLimit: "12mb" }, proxyClientMaxBodySize: "30mb" },
};

export default nextConfig;
