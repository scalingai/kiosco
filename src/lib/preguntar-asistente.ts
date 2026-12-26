import { escribirAlAsistente } from "@/app/acciones";

/**
 * Claudio le pasa al asistente de P lo que no es una venta ni un precio
 * (26/12, pedido de Agus) y espera la respuesta para leerla en voz alta.
 *
 * Usa el mismo camino que el chat: escribe con la acción y lee la charla por
 * /api/asistente/stream. El mensaje lleva una marca única para reconocer, en
 * una charla que puede venir de cualquier lado, cuál es SU respuesta.
 *
 * El asistente marca con 🔊 lo que es para decir en voz alta: lo demás (los
 * pasos, el detalle, los botones) queda en el chat. Sabe además que quien
 * habla en el mostrador puede ser cualquiera.
 */

const LIMITE = 4 * 60_000;
/** Hasta dónde ya se leyó la charla: no se vuelve a bajar entera cada vez. */
let siguiente = -1;
let epoca = "";

export function paraDecir(texto: string): string {
  return texto
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>|]/g, "")
    .replace(/\$\s?(\d[\d.]*)/g, (_, n: string) => `${n.replace(/\./g, "")} pesos`)
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

type Evento = { t: string; n?: number; texto?: string; delta?: string; epoca?: string; reinicio?: boolean; terminada?: boolean };

/** Devuelve lo que hay que decir, o null si no contestó a tiempo. */
export async function preguntarAlAsistente(dicho: string): Promise<string | null> {
  const marca = Math.random().toString(36).slice(2, 7);
  const form = new FormData();
  form.set("quien", "p");
  form.set("texto", `[Claudio · voz · ${marca}] ${dicho}`);
  const r = await escribirAlAsistente(form);
  if (!r.ok) throw new Error(r.error);

  const hasta = Date.now() + LIMITE;
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), LIMITE);
  let mio = false;
  let ultimo = "";
  try {
    while (Date.now() < hasta) {
      try {
        const q = new URLSearchParams({ q: "p", desde: String(siguiente), epoca });
        const s = await fetch(`/api/asistente/stream?${q}`, { cache: "no-store", signal: corte.signal });
        if (!s.ok || !s.body) throw new Error();
        const lector = s.body.getReader();
        const letras = new TextDecoder();
        let resto = "";
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          resto += letras.decode(value, { stream: true });
          const lineas = resto.split("\n");
          resto = lineas.pop() ?? "";
          for (const l of lineas) {
            let e: Evento;
            try {
              e = JSON.parse(l);
            } catch {
              continue;
            }
            if (e.t === "inicio") epoca = String(e.epoca ?? "");
            if (typeof e.n !== "number") continue;
            siguiente = e.n + 1;
            if (e.t === "usuario" && e.texto?.includes(marca)) mio = true;
            if (!mio) continue;
            if (e.t === "texto" && e.delta) {
              const voz = /🔊\s*(.+)/u.exec(e.delta);
              if (voz) {
                corte.abort();
                return paraDecir(voz[1]);
              }
              ultimo = e.delta;
            }
            // Terminó sin marcar nada: se lee el primer párrafo y el resto queda en el chat.
            if (e.t === "fin" && ultimo) {
              corte.abort();
              return paraDecir(ultimo.split(/\n\s*\n|\nOpciones:/)[0]);
            }
          }
        }
      } catch {
        if (corte.signal.aborted) return null;
      }
      // Estaba dormido o se cortó: se despierta solo con el mensaje.
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    return null;
  } finally {
    clearTimeout(reloj);
  }
}
