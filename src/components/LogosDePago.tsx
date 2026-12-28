/**
 * Los dibujitos de los medios de pago del mostrador (Agus, 11/12: «agregá el
 * logo de MP y todo más lindo»). Son SVG propios: sin pedidos a otro sitio, y se
 * ven nítidos en cualquier pantalla.
 */

/**
 * El logo oficial de Mercado Pago, el SVG de su propio sitio (Agus, 28/12: «usar
 * el logo real»). Va como archivo y no en línea porque se repite en cada fila de
 * Ventas; en `/iconos` lo guarda el service worker.
 */
export function LogoMercadoPago({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/iconos/mercado-pago.svg" alt="" width={64} height={46} className={"max-w-none " + (className ?? "")} />;
}

/** Un billete: para efectivo. */
export function IconoEfectivo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 22" className={className} aria-hidden>
      <rect x="1" y="1" width="34" height="20" rx="3.5" fill="#2E9E5B" />
      <rect x="4" y="4" width="28" height="14" rx="2" fill="none" stroke="#BFE8CF" strokeWidth="1.2" />
      <circle cx="18" cy="11" r="4.2" fill="#BFE8CF" />
      <text x="18" y="13.6" textAnchor="middle" fontSize="7" fontWeight="700" fill="#2E9E5B" fontFamily="system-ui, sans-serif">
        $
      </text>
    </svg>
  );
}

/** Una tarjeta: para el posnet. */
export function IconoPosnet({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 24" className={className} aria-hidden>
      <rect x="1" y="1" width="34" height="22" rx="3.5" fill="#5B4B8A" />
      <rect x="1" y="6" width="34" height="4.5" fill="#2F2650" />
      <rect x="5" y="14.5" width="9" height="4" rx="1" fill="#E9C46A" />
    </svg>
  );
}
