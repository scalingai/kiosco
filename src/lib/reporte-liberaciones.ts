/**
 * Parseo del «reporte de liberación de dinero» (release_report) de Mercado Pago.
 * Parte pura (sin red ni base): recibe el CSV como texto y devuelve las SALIDAS
 * de plata de la cuenta que no son pagos de `/v1/payments/search`.
 *
 * Por qué existe: `/v1/payments/search` no lista las transferencias a una cuenta
 * de BANCO (CBU). Esas sí figuran en el reporte de liberaciones como filas
 * `payout` («retiros y/o transferencias desde tu dinero disponible», según la
 * documentación de Mercado Pago).
 *
 * El formato exacto del CSV no está del todo documentado y es configurable
 * (separador, encabezados), así que el parser es tolerante: detecta `,` o `;`,
 * compara encabezados sin mayúsculas ni tildes y acepta nombres en inglés o
 * castellano. Lo que no encuentra queda en null, nunca se inventa.
 */

export type SalidaDeCuenta = {
  id: string;
  /** ISO tal como viene en el reporte. */
  cuando: string;
  montoCentavos: number | null;
  tipo: string;
  descripcion: string | null;
  /** Titular / CBU enmascarado si el reporte lo trae. Nunca teléfonos. */
  destinatario: string | null;
  estado: string | null;
};

function normalizar(t: string): string {
  return t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, "_");
}

/** Parte un CSV respetando comillas. */
export function partirCsv(texto: string): string[][] {
  const limpio = texto.replace(/^\uFEFF/, "");
  const primera = limpio.split(/\r?\n/, 1)[0] ?? "";
  const sep = (primera.match(/;/g)?.length ?? 0) > (primera.match(/,/g)?.length ?? 0) ? ";" : ",";
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let entre = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entre) {
      if (c === '"' && limpio[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') entre = false;
      else celda += c;
    } else if (c === '"') entre = true;
    else if (c === sep) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && limpio[i + 1] === "\n") i++;
      fila.push(celda);
      celda = "";
      if (fila.some((x) => x.trim() !== "")) filas.push(fila);
      fila = [];
    } else celda += c;
  }
  fila.push(celda);
  if (fila.some((x) => x.trim() !== "")) filas.push(fila);
  return filas;
}

/** "1234.50" o "1.234,50" → centavos enteros, sin pasar por float. */
export function montoACentavos(valor: string | undefined): number | null {
  if (!valor) return null;
  let t = valor.trim().replace(/[^\d.,-]/g, "");
  if (!t) return null;
  const ultimaComa = t.lastIndexOf(",");
  const ultimoPunto = t.lastIndexOf(".");
  if (ultimaComa > ultimoPunto) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  const m = /^(-?)(\d*)(?:\.(\d+))?$/.exec(t);
  if (!m || (!m[2] && !m[3])) return null;
  const centavos = Number(m[2] || "0") * 100 + Number((m[3] ?? "").slice(0, 2).padEnd(2, "0"));
  return m[1] ? -centavos : centavos;
}

const ALIAS: Record<string, string[]> = {
  fecha: ["date", "fecha", "release_date", "fecha_de_liberacion"],
  id: ["source_id", "id_de_origen", "id_origen", "operation_id", "id_de_operacion"],
  tipoRegistro: ["record_type", "tipo_de_registro"],
  descripcion: ["description", "descripcion"],
  debito: ["net_debit_amount", "monto_neto_debitado", "monto_debitado"],
  bruto: ["gross_amount", "monto_bruto"],
  referencia: ["external_reference", "referencia_externa"],
  metodo: ["payment_method", "medio_de_pago", "metodo_de_pago"],
  destinatario: ["receiver_name", "nombre_del_destinatario", "bank_account_holder", "titular"],
  cbu: ["cbu", "bank_account", "cuenta_bancaria", "destination_account"],
};

function enmascarar(cbu: string): string {
  const d = cbu.replace(/\s/g, "");
  return d.length > 4 ? `****${d.slice(-4)}` : d;
}

/**
 * Salidas de plata del reporte entre `inicio` (incluido) y `fin` (excluido).
 * Son «salida» las filas `payout` (retiros y transferencias a bancos) y
 * cualquier otra con débito neto > 0 que no sea un pago ya cubierto por
 * `/v1/payments` (esos se descartan por `idsYaListados`).
 */
export function salidasDelReporte(
  csv: string,
  inicio: Date,
  fin: Date,
  idsYaListados: ReadonlySet<string> = new Set(),
): SalidaDeCuenta[] {
  const filas = partirCsv(csv);
  if (filas.length < 2) return [];
  const encabezado = filas[0].map(normalizar);
  const col = (clave: string) => {
    for (const a of ALIAS[clave]) {
      const i = encabezado.indexOf(a);
      if (i >= 0) return i;
    }
    return -1;
  };
  const i = Object.fromEntries(Object.keys(ALIAS).map((k) => [k, col(k)])) as Record<string, number>;
  if (i.fecha < 0 || i.descripcion < 0) return [];
  const leer = (f: string[], k: string) => (i[k] >= 0 ? (f[i[k]] ?? "").trim() || undefined : undefined);

  const salida: SalidaDeCuenta[] = [];
  for (const f of filas.slice(1)) {
    const cuando = leer(f, "fecha");
    const ms = cuando ? Date.parse(cuando) : NaN;
    if (!Number.isFinite(ms) || ms < inicio.getTime() || ms >= fin.getTime()) continue;
    const descripcion = leer(f, "descripcion") ?? "";
    const esPayout = normalizar(descripcion).startsWith("payout");
    const debito = montoACentavos(leer(f, "debito"));
    const montoCentavos = debito !== null && debito !== 0 ? Math.abs(debito) : montoACentavos(leer(f, "bruto"));
    if (!esPayout && !(debito !== null && debito > 0)) continue;
    const id = leer(f, "id") ?? `${cuando}-${montoCentavos}`;
    if (idsYaListados.has(id)) continue;
    const cbu = leer(f, "cbu");
    salida.push({
      id,
      cuando: cuando!,
      montoCentavos: montoCentavos === null ? null : Math.abs(montoCentavos),
      tipo: esPayout ? "payout" : normalizar(descripcion) || "salida",
      descripcion: leer(f, "tipoRegistro") ? `${descripcion} (${leer(f, "tipoRegistro")})` : descripcion || null,
      destinatario: leer(f, "destinatario") ?? (cbu ? enmascarar(cbu) : null),
      estado: "liberado",
    });
  }
  return salida.sort((a, b) => b.cuando.localeCompare(a.cuando));
}
