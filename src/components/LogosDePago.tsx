/**
 * Los dibujitos de los medios de pago del mostrador (Agus, 11/12: «agregá el
 * logo de MP y todo más lindo»). SVG en línea: sin imágenes que cargar ni
 * pedidos a otro sitio, y se ven nítidos en cualquier pantalla.
 */

/** La insignia de Mercado Pago: el óvalo celeste con el apretón de manos. */
export function LogoMercadoPago({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 32" className={className} aria-hidden>
      <ellipse cx="24" cy="16" rx="23" ry="15" fill="#009EE3" />
      <ellipse cx="24" cy="16" rx="20.5" ry="12.6" fill="none" stroke="#fff" strokeWidth="1.6" />
      <path
        d="M9.5 16.2c2.6-1.6 5-2.4 7.6-2.4 1.6 0 2.7.5 4 1.2l2.4 1.4c.8.5 1.8.4 2.4-.3l2.2-2.3c.9-.9 2.1-1.3 3.4-1.1 2.2.3 4.4 1.3 6.9 3.4"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 19.5l2 1.8m.7-3.8 2.6 2.3m.6-3.9 2.4 2.1"
        fill="none"
        stroke="#fff"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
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
