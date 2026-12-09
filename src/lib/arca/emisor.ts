/**
 * Los datos del que factura, para el encabezado del comprobante. Salen de la
 * constancia de monotributo y de la de Ingresos Brutos (ARBA) que mandó Agus
 * el 09/12: contribuyente directo de Provincia de Buenos Aires, así que el
 * número de IIBB es la CUIT.
 *
 * Van en código y no en la base: es UN negocio, cambian una vez cada muchos
 * años, y si cambian hay que revisar la factura entera de todos modos.
 */
export const EMISOR = {
  razonSocial: "PUGLIESE AGUSTIN IGNACIO",
  nombreDeFantasia: "El Osito Maxikiosco",
  domicilio: "Artigas 5067 - Villa Ballester (1653) - Buenos Aires",
  condicionIva: "Responsable Monotributo",
  cuit: "20424594734",
  ingresosBrutos: "20-42459473-4",
  inicioActividades: "01/11/2026",
} as const;

/** `20424594734` → `20-42459473-4` */
export function cuitConGuiones(cuit: string): string {
  return cuit.length === 11 ? `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}` : cuit;
}
