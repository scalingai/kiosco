import { Fragment, type ReactNode } from "react";

/**
 * El markdown que escribe el asistente, dibujado sin dependencias: párrafos,
 * títulos, listas, negrita, cursiva, código, links y tablas simples. Lo que no
 * entiende lo muestra como texto: nunca se inyecta HTML (todo pasa por React,
 * que escapa), así que un texto raro no puede romper la pantalla.
 */

function enLinea(texto: string, clave: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\(https?:\/\/[^)\s]+\))|(https?:\/\/[^\s)]+)/g;
  let desde = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(texto))) {
    if (m.index > desde) out.push(texto.slice(desde, m.index));
    const k = `${clave}-${i++}`;
    const s = m[0];
    if (m[1]) {
      out.push(
        <code key={k} className="rounded bg-papel-hondo px-1 py-0.5 font-mono text-[0.85em]">
          {s.slice(1, -1)}
        </code>,
      );
    } else if (m[2]) {
      out.push(<strong key={k}>{s.slice(2, -2)}</strong>);
    } else if (m[3]) {
      out.push(<em key={k}>{s.slice(1, -1)}</em>);
    } else {
      const link = m[4] ? /\[([^\]]+)\]\(([^)]+)\)/.exec(s) : null;
      const href = link ? link[2] : s;
      out.push(
        <a
          key={k}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className="font-medium text-acento underline decoration-acento/30 underline-offset-2 hover:decoration-acento"
        >
          {link ? link[1] : s.replace(/^https?:\/\//, "")}
        </a>,
      );
    }
    desde = m.index + s.length;
  }
  if (desde < texto.length) out.push(texto.slice(desde));
  return out;
}

function celdas(linea: string): string[] {
  return linea
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());
}

export default function Markdown({ md }: { md: string }) {
  const lineas = md.replace(/\r\n/g, "\n").split("\n");
  const bloques: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lineas.length) {
    const linea = lineas[i];
    const clave = `b${k++}`;
    if (!linea.trim()) {
      i++;
      continue;
    }
    if (linea.startsWith("```")) {
      const cuerpo: string[] = [];
      i++;
      while (i < lineas.length && !lineas[i].startsWith("```")) cuerpo.push(lineas[i++]);
      i++;
      bloques.push(
        <pre
          key={clave}
          className="whitespace-pre-wrap break-words rounded-xl bg-papel-hondo px-3 py-2 font-mono text-[0.8rem] leading-relaxed"
        >
          {cuerpo.join("\n")}
        </pre>,
      );
      continue;
    }
    const titulo = /^(#{1,4})\s+(.*)$/.exec(linea);
    if (titulo) {
      bloques.push(
        <p key={clave} className="pt-1 font-semibold text-tinta">
          {enLinea(titulo[2], clave)}
        </p>,
      );
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(linea) && /^\s*\|[\s:|-]+\|\s*$/.test(lineas[i + 1] ?? "")) {
      const cabeza = celdas(linea);
      const filas: string[][] = [];
      i += 2;
      while (i < lineas.length && /^\s*\|.*\|\s*$/.test(lineas[i])) filas.push(celdas(lineas[i++]));
      bloques.push(
        // Entra siempre en el ancho: el texto baja de renglón y los números no se
        // parten. Una tabla que scrollea de costado adentro del chat no se lee.
        <div key={clave} className="-mx-1">
          <table className="w-full border-collapse text-[0.82rem]">
            <thead>
              <tr>
                {cabeza.map((c, j) => (
                  <th key={j} className="border-b border-linea px-1.5 py-1 text-left align-bottom font-medium text-tinta-suave">
                    {enLinea(c, `${clave}h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, r) => (
                <tr key={r} className="border-b border-linea/60 last:border-0">
                  {f.map((c, j) => (
                    <td key={j} className={"px-1.5 py-1 align-top " + (/^[*$\d.,\s%—−+-]+$/.test(c) ? "cifra whitespace-nowrap text-right" : "[overflow-wrap:anywhere]")}>
                      {c ? enLinea(c, `${clave}${r}-${j}`) : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const item = /^\s*([-*•]|\d+[.)])\s+/;
    if (item.test(linea)) {
      const ordenada = /^\s*\d/.test(linea);
      const items: string[] = [];
      while (i < lineas.length && item.test(lineas[i])) items.push(lineas[i++].replace(item, ""));
      const Lista = ordenada ? "ol" : "ul";
      bloques.push(
        <Lista
          key={clave}
          className={(ordenada ? "list-decimal" : "list-disc") + " space-y-0.5 pl-5 marker:text-tinta-suave"}
        >
          {items.map((t, j) => (
            <li key={j}>{enLinea(t, `${clave}-${j}`)}</li>
          ))}
        </Lista>,
      );
      continue;
    }
    const parrafo: string[] = [];
    while (
      i < lineas.length &&
      lineas[i].trim() &&
      !lineas[i].startsWith("```") &&
      !/^#{1,4}\s/.test(lineas[i]) &&
      !item.test(lineas[i])
    ) {
      parrafo.push(lineas[i++]);
    }
    bloques.push(
      <p key={clave}>
        {parrafo.map((l, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {enLinea(l, `${clave}-${j}`)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return <div className="space-y-2 leading-relaxed">{bloques}</div>;
}
