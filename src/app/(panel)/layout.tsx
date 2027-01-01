import type { Viewport } from "next";
import AccionesFlotantes from "@/components/AccionesFlotantes";
import AltoPantalla from "@/components/AltoPantalla";
import AvisosEnPantalla from "@/components/AvisosEnPantalla";
import BurbujaAsistente from "@/components/asistente/Burbuja";
import { asistenteConfigurado, type Quien } from "@/lib/asistente";
import Paisaje from "@/components/Paisaje";
import PasoDePagina from "@/components/PasoDePagina";
import PedirAvisos from "@/components/PedirAvisos";
import RegistrarSW from "@/components/RegistrarSW";
import TirarParaRecargar from "@/components/TirarParaRecargar";
import { llavePublica } from "@/lib/avisos";
import { listarProveedores } from "@/lib/caja";
import type { Combo } from "@/lib/carrito";
import { listarCombos } from "@/lib/combos";
import { listarCandidatos } from "@/lib/consultas";
import { pinConfigurado, rolActual } from "@/lib/sesion";
import { productosSinCostos } from "@/lib/vista-empleado";
import { listarParaVender, type ProductoVendible } from "@/lib/stock";
import { listarSucursales } from "@/lib/sucursales";
import { contarPendientes } from "@/lib/tareas";

// La barra del iPhone, del color del cielo del paisaje y no del rojo de la marca.
export const viewport: Viewport = { themeColor: "#5d2f42" };

const AMBOS: Quien[] = ["p", "d"];
const SOLO_D: Quien[] = ["d"];

/**
 * El armazón de la app del kiosquero: el paisaje, el menú y la pantalla encima.
 *
 * Vive acá y no en el layout raíz porque la vidriera (`/tienda`) cuelga del
 * mismo raíz y NO puede tener nada de esto: ni el menú, ni —sobre todo— los
 * datos que se cargan abajo.
 */
export default async function PanelLayout({
  children,
}: LayoutProps<"/">) {
  let candidatos: { id: string; nombre: string }[] = [];
  let productos: ProductoVendible[] = [];
  let proveedores: { id: string; nombre: string }[] = [];
  let combosVigentes: Combo[] = [];
  let sucursalConQr: {
    id: string;
    nombre: string;
    alias: string | null;
  } | null = null;
  let llaveAvisos: string | null = null;
  let tareasPendientes = 0;

  /*
   * NADA de esto se carga sin sesión, y la razón no es obvia: `/entrar` está
   * fuera del matcher del middleware —tiene que estarlo, es el portón— pero se
   * dibuja adentro de ESTE layout. Todo lo que se cargue acá viaja al
   * navegador de cualquiera que abra la pantalla de login.
   *
   * Y lo que viaja no es poco: los nombres de los clientes, los proveedores, y
   * el catálogo con el COSTO de cada producto. El costo es lo más sensible que
   * tiene la app —es a cuánto compra, o sea cuánto gana— y kiosco.naviacloud.com
   * está en internet. El middleware no alcanza para esto porque el layout corre
   * igual; el único lugar donde se puede preguntar es acá.
   */
  const rol = await rolActual();
  const haySesionAbierta = rol !== null;
  // El empleado recibe lo justo para vender: ni costos, ni proveedores, ni clientes.
  const esAdmin = rol === "admin";
  if (haySesionAbierta) {
    try {
      [candidatos, productos, proveedores, combosVigentes] = await Promise.all([
        esAdmin ? listarCandidatos() : [],
        // El catálogo va en el layout y no en la página de ventas porque la
        // venta se arranca desde donde sea que estés: el cliente llega al
        // mostrador sin fijarse qué pantalla tenías abierta.
        // Los insumos (pan, salchicha) se compran y se cuentan, pero no se venden solos.
        listarParaVender().then((l) => {
          const seVenden = l.filter((p) => !p.esInsumo);
          return esAdmin ? seVenden : productosSinCostos(seVenden);
        }),
        esAdmin ? listarProveedores() : [],
        listarCombos(),
      ]);

      // El QR del mostrador: la primera sucursal que ya lo tenga creado. Con
      // dos locales, cada aparato atiende en el suyo, y preguntar la sucursal
      // en cada venta sería preguntar todo el día algo que no cambia.
      const locales = await listarSucursales();
      // La llave pública de los avisos (la genera la app la primera vez).
      // Si falla, la ventanita no aparece y nada más.
      if (esAdmin) tareasPendientes = await contarPendientes().catch(() => 0);
      if (esAdmin) llaveAvisos = await llavePublica().catch(() => null);
      const conQr = locales.find((l) => l.conectada && l.qrImagen);
      // El alias para transferencias es UNO para la caja y es de la cuenta de
      // Mercado Pago conectada: si fuera de otra cuenta, la app no vería las
      // transferencias. No es secreto, así que tiene su valor acá; la variable
      // de entorno queda para cambiarlo sin tocar el código.
      sucursalConQr = conQr
        ? {
            id: conQr.id,
            nombre: conQr.nombre,
            alias: process.env.ALIAS_TRANSFERENCIA?.trim() || "elosito.kiosco",
          }
        : null;
    } catch {
      // Si la base no contesta, el portón y la pantalla de sin conexión tienen
      // que seguir dibujándose igual.
      candidatos = [];
      productos = [];
      proveedores = [];
      combosVigentes = [];
    }
  }

  return (
    <>
      {/*
        El paisaje (Agus, 01/01/2027), anclado a la PANTALLA y no al documento:
        al scrollear queda quieto y lo que se mueve son las tarjetas.
      */}
      <div className="fixed inset-0 z-0">
        <Paisaje />
      </div>

      {/*
        El menú es fijo: una columna a la izquierda en pantalla grande y una
        barra con un solo botón arriba en el celular. Los dos van
        transparentes sobre la lava, así que el contenido se corre para
        dejarles el lugar en vez de taparlos.
      */}
      {/* El corrimiento usa el MISMO corte que el menú (`escritorio`, que
          viene de main). Con `lg` acá y `escritorio` allá, una tablet acostada
          mostraba la columna encima del contenido: el menú aparecía a los
          768px y el contenido recién se corría a los 1024. */}
      {/* El aire de arriba y abajo es relleno de acá y no margen de la hoja: el
          margen se sale del contenedor y la página scrolleaba 8 px de más. */}
      {/* Sin `z-index`: las solapas del celular tienen que poder quedar por encima
          de la barra de arriba, y con uno quedarían encerradas acá. */}
      <div className="relative pt-14 escritorio:py-2 escritorio:pl-24">
        {/*
          Sin hoja blanca: cada pantalla es vidrio y tarjetas sobre el paisaje.
          `sobre-paisaje` da vuelta la tinta (el texto suelto va en blanco y el
          de adentro de una tarjeta vuelve a ser oscuro): ver `globals.css`.
        */}
        <div className="min-h-[calc(100dvh-3.5rem)] sobre-paisaje escritorio:mr-2 escritorio:min-h-[calc(100dvh-1rem)]">
          {/*
            Antes esto estaba capado en 5xl (1024px) y las planillas no
            entraban: con el menú al costado sobraba pantalla y la tabla igual
            scrolleaba. 7xl usa lo que hay sin volver ilegibles las pantallas
            de lectura.
          */}
          <main className="mx-auto w-full max-w-7xl px-4 pb-24 pt-3 sm:px-6 escritorio:pb-4 lg:px-8">
            {children}
          </main>
        </div>
      </div>

      <AccionesFlotantes
        clientes={candidatos}
        conSalir={Boolean(pinConfigurado())}
        esEmpleado={rol === "empleado"}
        tareasPendientes={tareasPendientes}
        productos={productos}
        combos={combosVigentes}
        proveedores={proveedores}
        sucursalConQr={sucursalConQr}
      />
      {/* Una burbuja con una pestaña por socio (Agus, 01/01): cada uno con su
          asistente. El empleado ve sólo el de D (Agus, 30/12). */}
      {haySesionAbierta && <BurbujaAsistente quienes={esAdmin ? AMBOS : SOLO_D} configurado={asistenteConfigurado()} />}
      {esAdmin && <PedirAvisos llave={llaveAvisos} />}
      {esAdmin && <AvisosEnPantalla />}
      {haySesionAbierta && <TirarParaRecargar />}
      <PasoDePagina />
      <AltoPantalla />
      <RegistrarSW />
    </>
  );
}
