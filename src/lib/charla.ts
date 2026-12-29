/**
 * De los eventos de la sesión del asistente (el NDJSON que manda Agents) a lo
 * que dibuja el chat: mensajes de Agus, respuestas del asistente con sus
 * pasos, botones y tarjetas.
 *
 * Es una función pura y no importa nada del servidor: la usa el componente de
 * cliente y se puede probar sola.
 *
 * Los eventos (los arma `sesion_viva.Lector` en Agents):
 *   usuario {texto}           lo que escribió Agus (con líneas «Adjunto: `/ruta`»)
 *   texto {delta}             un bloque de texto del asistente
 *   detalle {nombre, detalle, id, desc?}   una herramienta que usó
 *   resultado {id, salida, error?}         lo que le devolvió esa herramienta
 *   fin {frenado?}            terminó el turno
 *   sistema / contexto / compactado        avisos de la sesión
 */

export type Evento = {
  t: string;
  n?: number;
  ts?: number;
  texto?: string;
  delta?: string;
  nombre?: string;
  detalle?: string;
  desc?: string;
  id?: string;
  salida?: string;
  error?: boolean;
  frenado?: boolean;
  /** sólo en el `detalle` de AskUserQuestion: la pregunta con sus opciones (la arma Agents) */
  pregunta?: { preguntas: Pregunta[] };
};

/** Una pregunta con botones (la herramienta AskUserQuestion de Claude Code). */
export type Pregunta = {
  pregunta: string;
  encabezado: string;
  opciones: { texto: string; detalle: string }[];
  varias: boolean;
};

/** La pregunta que el asistente está esperando que le contesten. */
export type PreguntaPendiente = { id: string; preguntas: Pregunta[] };

export type Boton = { texto: string; principal: boolean };
export type Fila = { etiqueta: string; valor: string };

export type Bloque =
  | { tipo: "texto"; md: string }
  | { tipo: "botones"; botones: Boton[] }
  | { tipo: "tarjeta"; titulo: string; filas: Fila[]; link: string | null };

export type Paso = {
  id: string;
  etiqueta: string;
  detalle: string;
  estado: "corriendo" | "listo" | "error";
};

export type Mensaje =
  | { rol: "agus"; clave: string; texto: string; adjuntos: string[]; ts: number }
  | {
      rol: "asistente";
      clave: string;
      bloques: Bloque[];
      pasos: Paso[];
      terminado: boolean;
      frenado: boolean;
      ts: number;
      /** la pregunta con botones que hizo en esta respuesta, mientras nadie la contestó */
      pregunta?: PreguntaPendiente | null;
    }
  | { rol: "aviso"; clave: string; texto: string; ts: number };

const RE_ADJUNTO = /^Adjunto: `?([^`]+?)`?\s*$/;

/** El texto de Agus sin las líneas de adjuntos, y los nombres de archivo aparte. */
export function separarAdjuntos(texto: string): { texto: string; adjuntos: string[] } {
  const adjuntos: string[] = [];
  const lineas: string[] = [];
  for (const linea of texto.split("\n")) {
    const m = RE_ADJUNTO.exec(linea.trim());
    if (m) adjuntos.push(m[1].split("/").pop() ?? "");
    else lineas.push(linea);
  }
  let limpio = lineas.join("\n").trim();
  // El texto que pone Agents cuando solo van fotos no hace falta mostrarlo.
  if (adjuntos.length && /^Te mando (esta foto|estas \d+ fotos)\.$/.test(limpio)) limpio = "";
  return { texto: limpio, adjuntos: adjuntos.filter(Boolean) };
}

/**
 * Las mismas tarjetas y botones, escritos en markdown común (pedido de Agus,
 * 12/12): la charla también se lee desde la app de Claude, que no conoce los
 * bloques ```botones / ```tarjeta y los muestra como código. Así se ven bien
 * en los dos lados:
 *
 *   > **Compra cargada · Susi**      → tarjeta (cita cuyo primer renglón va en negrita)
 *   > Total: $44.000
 *
 *   Opciones:                         → botones (al FINAL del mensaje)
 *   - **Joya**                        (en negrita = el principal)
 *   - Otros precios
 */
function partirMarkdownComun(md: string): Bloque[] {
  const bloques: Bloque[] = [];
  let resto = md;
  let botones: Boton[] = [];
  const fin = /(?:^|\n)[ \t]*Opciones:[ \t]*\n((?:[ \t]*[-*][ \t]+\S.*(?:\n|$))+)\s*$/.exec(resto);
  if (fin) {
    botones = fin[1]
      .split("\n")
      .map((l) => l.trim().replace(/^[-*]\s+/, ""))
      .filter(Boolean)
      .slice(0, 4)
      .map((l) => {
        const negrita = /^\*\*(.+)\*\*$/.exec(l);
        const principal = Boolean(negrita) || l.startsWith("!");
        const t = (negrita ? negrita[1] : l).replace(/^!\s*/, "");
        return { texto: t.slice(0, 60), principal };
      });
    resto = resto.slice(0, fin.index);
  }
  const lineas = resto.split("\n");
  let parrafo: string[] = [];
  const cerrarParrafo = () => {
    const limpio = parrafo.join("\n").trim();
    if (limpio) bloques.push({ tipo: "texto", md: limpio });
    parrafo = [];
  };
  for (let i = 0; i < lineas.length; i++) {
    const titulo = /^>\s*\*\*(.+)\*\*\s*$/.exec(lineas[i].trim());
    if (!titulo) {
      parrafo.push(lineas[i]);
      continue;
    }
    const filas: Fila[] = [];
    let link: string | null = null;
    let j = i + 1;
    for (; j < lineas.length && /^>/.test(lineas[j].trim()); j++) {
      const l = lineas[j].trim().replace(/^>\s?/, "").trim();
      if (!l) continue;
      const k = l.indexOf(":");
      const etiqueta = k > 0 ? l.slice(0, k).replace(/\*\*/g, "").trim() : "";
      const valor = (k > 0 ? l.slice(k + 1) : l).replace(/^\s*\*\*\s*/, "").trim();
      if (/^link$/i.test(etiqueta) && /^https:\/\//.test(valor)) link = valor;
      else filas.push({ etiqueta, valor });
    }
    cerrarParrafo();
    bloques.push({ tipo: "tarjeta", titulo: titulo[1], filas, link });
    i = j - 1;
  }
  cerrarParrafo();
  if (botones.length) bloques.push({ tipo: "botones", botones });
  return bloques;
}

/** Saca los bloques ```botones y ```tarjeta del markdown del asistente. */
export function partirTexto(md: string): Bloque[] {
  const bloques: Bloque[] = [];
  const re = /```(botones|tarjeta)[^\n]*\n([\s\S]*?)```/g;
  let desde = 0;
  let m: RegExpExecArray | null;
  const texto = (t: string) => {
    for (const b of partirMarkdownComun(t)) bloques.push(b);
  };
  while ((m = re.exec(md))) {
    texto(md.slice(desde, m.index));
    desde = m.index + m[0].length;
    const lineas = m[2]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (m[1] === "botones") {
      const botones = lineas.slice(0, 4).map((l) => {
        const principal = l.startsWith("!");
        return { texto: l.replace(/^!\s*/, "").slice(0, 60), principal };
      });
      if (botones.length) bloques.push({ tipo: "botones", botones });
    } else if (lineas.length) {
      const [titulo, ...resto] = lineas;
      const filas: Fila[] = [];
      let link: string | null = null;
      for (const l of resto) {
        const i = l.indexOf(":");
        const etiqueta = i > 0 ? l.slice(0, i).trim() : "";
        const valor = i > 0 ? l.slice(i + 1).trim() : l;
        if (/^link$/i.test(etiqueta) && /^https:\/\//.test(valor)) link = valor;
        else filas.push({ etiqueta, valor });
      }
      bloques.push({ tipo: "tarjeta", titulo, filas, link });
    }
  }
  texto(md.slice(desde));
  return bloques;
}

/** Lo que hace cada acción de la app, dicho como lo diría una persona. */
const ACCIONES: [RegExp, string][] = [
  [/^guardarCompra$/, "Cargando una compra"],
  [/^(altaDeProducto|agregarProducto|altaPorCodigo)$/, "Dando de alta un producto"],
  [/^crearFraccionado$/, "Armando un producto fraccionado"],
  [/^editarProducto$/, "Actualizando un producto"],
  [/^(archivar|archivarVarios)$/, "Archivando productos"],
  [/^guardarVenta$/, "Cargando una venta"],
  [/^guardarGasto$/, "Anotando un gasto"],
  [/^(pagarCompra|despagarCompra)$/, "Marcando un pago a proveedor"],
  [/^anular/, "Anulando un movimiento"],
  [/^guardarMovimientos$/, "Anotando en el fiado"],
  [/^crearProveedor$/, "Dando de alta un proveedor"],
  [/^leer\.stock\./, "Mirando el stock"],
  [/^leer\.ventas\./, "Mirando las ventas"],
  [/^leer\.(caja|finanzas)\./, "Mirando la plata"],
  [/^leer\.compras\./, "Mirando las compras"],
  [/^leer\.consultas\./, "Mirando el fiado"],
  [/^leer\./, "Consultando la app"],
  [/^listarAcciones$/, "Viendo qué puede hacer"],
];

export function etiquetaPaso(nombre: string, detalle: string): string {
  const corto = nombre.replace(/^mcp__[a-z0-9-]+__/, "");
  if (corto === "kiosco_api") {
    const accion = detalle.trim().split(/\s+/)[0] ?? "";
    return ACCIONES.find(([re]) => re.test(accion))?.[1] ?? "Trabajando en la app";
  }
  if (corto === "kiosco_publicar") return "Publicando la app";
  if (corto === "kiosco_publicacion") return "Mirando cómo va la publicación";
  if (nombre === "Read") return /\.(jpe?g|png|webp|heic|pdf)$/i.test(detalle) ? "Mirando la foto" : "Leyendo";
  if (nombre === "Edit" || nombre === "Write" || nombre === "MultiEdit") return "Cambiando el código";
  if (nombre === "Bash") {
    if (/\bgit\b|\bgh\b/.test(detalle)) return "Trabajando con el repo";
    if (/\bnpm\b|\bnpx\b/.test(detalle)) return "Probando la app";
    if (/\bcurl\b/.test(detalle)) return "Buscando en internet";
    return "Corriendo un comando";
  }
  if (nombre === "WebSearch") return "Buscando en internet";
  if (nombre === "WebFetch") return "Mirando una página";
  if (nombre === "Grep" || nombre === "Glob") return "Buscando en el código";
  if (nombre === "TodoWrite") return "Ordenando los pasos";
  if (nombre === "AskUserQuestion") return "Preguntándote";
  return "Trabajando";
}

/** Arma la charla a partir de todos los eventos recibidos hasta ahora. */
export function armarCharla(eventos: Evento[]): Mensaje[] {
  const out: Mensaje[] = [];
  let actual: Extract<Mensaje, { rol: "asistente" }> | null = null;
  const pasos = new Map<string, Paso>();

  const respuesta = (e: Evento) => {
    if (!actual) {
      actual = {
        rol: "asistente",
        clave: `a${e.n ?? out.length}`,
        bloques: [],
        pasos: [],
        terminado: false,
        frenado: false,
        ts: e.ts ?? 0,
      };
      out.push(actual);
    }
    return actual;
  };

  for (const e of eventos) {
    switch (e.t) {
      case "usuario": {
        const previo = actual as Extract<Mensaje, { rol: "asistente" }> | null;
        if (previo) previo.terminado = true;
        actual = null;
        const { texto, adjuntos } = separarAdjuntos(e.texto ?? "");
        out.push({ rol: "agus", clave: `u${e.n ?? out.length}`, texto, adjuntos, ts: e.ts ?? 0 });
        break;
      }
      case "texto": {
        const r = respuesta(e);
        for (const b of partirTexto(e.delta ?? "")) {
          const ultimo = r.bloques[r.bloques.length - 1];
          // dos bloques de texto seguidos se leen como uno
          if (b.tipo === "texto" && ultimo?.tipo === "texto") ultimo.md += "\n\n" + b.md;
          else r.bloques.push(b);
        }
        break;
      }
      case "detalle": {
        const r = respuesta(e);
        const id = e.id || `p${e.n ?? r.pasos.length}`;
        const p: Paso = {
          id,
          etiqueta: etiquetaPaso(e.nombre ?? "", e.detalle ?? ""),
          detalle: e.desc || e.detalle || "",
          estado: "corriendo",
        };
        pasos.set(id, p);
        r.pasos.push(p);
        const preguntas = e.pregunta?.preguntas?.filter((q) => q && q.pregunta && q.opciones?.length);
        if (preguntas?.length) {
          // La pregunta se lee en la charla como cualquier texto; las opciones van como botones abajo.
          r.bloques.push({ tipo: "texto", md: preguntas.map((q) => `**${q.pregunta}**`).join("\n\n") });
          r.pregunta = { id, preguntas };
        }
        break;
      }
      case "resultado": {
        const p = e.id ? pasos.get(e.id) : undefined;
        if (p) p.estado = e.error ? "error" : "listo";
        // Contestada (desde acá o desde la app de Claude): ya no hay botones que tocar.
        const r = actual as Extract<Mensaje, { rol: "asistente" }> | null;
        if (r?.pregunta && r.pregunta.id === e.id) r.pregunta = null;
        break;
      }
      case "fin": {
        const r = actual as Extract<Mensaje, { rol: "asistente" }> | null;
        if (r) {
          r.terminado = true;
          r.frenado = Boolean(e.frenado);
          for (const p of r.pasos) if (p.estado === "corriendo") p.estado = "listo";
        }
        actual = null;
        break;
      }
      case "compactado":
        out.push({
          rol: "aviso",
          clave: `c${e.n ?? out.length}`,
          texto: "Resumí la charla para seguir con lugar: lo importante sigue.",
          ts: e.ts ?? 0,
        });
        break;
      default:
        break;
    }
  }
  return out;
}

/** La pregunta con botones que está esperando respuesta, si la hay (va en la última respuesta). */
export function preguntaPendiente(charla: Mensaje[]): PreguntaPendiente | null {
  const ultimo = charla[charla.length - 1];
  if (!ultimo || ultimo.rol !== "asistente" || ultimo.terminado) return null;
  return ultimo.pregunta ?? null;
}

/** Los botones a mostrar: los de la última respuesta, si ya terminó. */
export function botonesFinales(charla: Mensaje[]): Boton[] {
  const ultimo = charla[charla.length - 1];
  if (!ultimo || ultimo.rol !== "asistente" || !ultimo.terminado) return [];
  for (let i = ultimo.bloques.length - 1; i >= 0; i--) {
    const b = ultimo.bloques[i];
    if (b.tipo === "botones") return b.botones;
  }
  return [];
}

/** Lo que se puede elegir en el selector de la caja (Agents acepta solo estos). */
export const MODELOS = [
  { id: "claude-opus-5-5", nombre: "Opus 5.5", detalle: "El más capaz: compras, código, decisiones" },
  { id: "claude-sonnet-5-5", nombre: "Sonnet 5.5", detalle: "Más rápido y gasta menos: consultas del día a día" },
] as const;

export const ESFUERZOS = [
  { id: "low", nombre: "Bajo" },
  { id: "medium", nombre: "Medio" },
  { id: "high", nombre: "Alto" },
] as const;
