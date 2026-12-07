import { and, asc, desc, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tareas, type Tarea } from "@/db/schema";
import { enviarAlAsistente, quienValido, type Quien } from "@/lib/asistente";
import { avisarA, avisosConfigurados } from "@/lib/avisos";

/**
 * Tareas con dueño y aviso al celular (Agus, 07/12): «contar las bebidas»
 * para D mañana a las 10. Se cargan desde la pantalla o desde el chat del
 * asistente (`crearTarea` en acciones.ts). No se borran: se hacen o se anulan.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TareaACrear = {
  titulo: string;
  detalle?: string | null;
  /** «p» o «d» */
  para: Quien;
  /** «p», «d» o «asistente» */
  creadaPor: string;
  /**
   * Cuándo avisar. ISO con zona («2026-12-08T10:00:00-03:00») o fecha y hora
   * sin zona («2026-12-08T10:00», como la da un input), que se toma como hora
   * de Argentina. Vacío = sin aviso.
   */
  avisarEn?: string | null;
  /** insistir cada tantos minutos hasta que esté hecha (mínimo 15) */
  repetirCadaMin?: number | null;
};

/** Una hora sin zona es hora de Argentina (UTC−3, sin horario de verano). */
export function leerHora(texto: string): Date {
  const t = texto.trim();
  const conZona = /(Z|[+-]\d{2}:?\d{2})$/.test(t);
  const sinSegundos = /T\d{2}:\d{2}$/.test(t);
  const d = new Date(conZona ? t : `${t}${sinSegundos ? ":00" : ""}-03:00`);
  if (Number.isNaN(d.getTime())) throw new Error(`No entiendo la hora «${texto}»`);
  return d;
}

export async function crearTarea(t: TareaACrear): Promise<Tarea> {
  const titulo = t.titulo?.trim();
  if (!titulo) throw new Error("La tarea necesita un título");
  const para = quienValido(t.para);
  const creadaPor = ["p", "d", "asistente"].includes(t.creadaPor) ? t.creadaPor : "asistente";
  const repetir = t.repetirCadaMin ? Math.round(Number(t.repetirCadaMin)) : null;
  if (repetir !== null && !(repetir >= 15)) throw new Error("Para insistir, cada 15 minutos o más");

  const db = await getDb();
  const [fila] = await db
    .insert(tareas)
    .values({
      titulo: titulo.slice(0, 140),
      detalle: t.detalle?.trim() || null,
      para,
      creadaPor,
      avisarEn: t.avisarEn ? leerHora(t.avisarEn) : null,
      repetirCadaMin: repetir,
    })
    .returning();
  return fila;
}

export async function marcarHecha(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const db = await getDb();
  const filas = await db
    .update(tareas)
    .set({ hechaEn: new Date() })
    .where(and(eq(tareas.id, id), isNull(tareas.hechaEn), isNull(tareas.anuladaEn)))
    .returning({ id: tareas.id });
  return filas.length > 0;
}

/** Volver a abrir una que se marcó hecha por error. */
export async function reabrir(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const db = await getDb();
  const filas = await db
    .update(tareas)
    .set({ hechaEn: null })
    .where(and(eq(tareas.id, id), isNotNull(tareas.hechaEn), isNull(tareas.anuladaEn)))
    .returning({ id: tareas.id });
  return filas.length > 0;
}

export async function anularTarea(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const db = await getDb();
  const filas = await db
    .update(tareas)
    .set({ anuladaEn: new Date() })
    .where(and(eq(tareas.id, id), isNull(tareas.anuladaEn)))
    .returning({ id: tareas.id });
  return filas.length > 0;
}

/**
 * Las pendientes (de los dos, o de uno) primero las que vencen antes, y las
 * hechas de los últimos 7 días, para ver qué se cerró.
 */
export async function listarTareas(para?: Quien | null) {
  const db = await getDb();
  const filtroPara = para ? eq(tareas.para, quienValido(para)) : undefined;
  const pendientes = await db
    .select()
    .from(tareas)
    .where(and(isNull(tareas.hechaEn), isNull(tareas.anuladaEn), filtroPara))
    .orderBy(sql`${tareas.avisarEn} asc nulls last`, asc(tareas.creadoEn));
  const hechas = await db
    .select()
    .from(tareas)
    .where(
      and(
        isNotNull(tareas.hechaEn),
        isNull(tareas.anuladaEn),
        sql`${tareas.hechaEn} > now() - interval '7 days'`,
        filtroPara,
      ),
    )
    .orderBy(desc(tareas.hechaEn));
  return { pendientes, hechas };
}

export async function contarPendientes(): Promise<number> {
  const db = await getDb();
  const [f] = await db
    .select({ n: sql<string>`count(*)` })
    .from(tareas)
    .where(and(isNull(tareas.hechaEn), isNull(tareas.anuladaEn)));
  return Number(f?.n ?? 0);
}

function horaCorta(d: Date): string {
  return d.toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

/**
 * Lo que corre cada minuto (instrumentation.ts): manda los avisos que tocan.
 * Una tarea toca si no está hecha ni anulada, ya llegó su hora y, o nunca se
 * avisó, o insiste y pasó su intervalo desde el último aviso.
 *
 * Se marca el aviso ANTES de mandarlo y con la condición del valor anterior:
 * si dos vueltas se pisan, la segunda no encuentra la fila y no duplica.
 */
export async function mandarAvisosPendientes(ahora = new Date()): Promise<number> {
  const db = await getDb();
  const tocan = await db
    .select()
    .from(tareas)
    .where(
      and(
        isNull(tareas.hechaEn),
        isNull(tareas.anuladaEn),
        lte(tareas.avisarEn, ahora),
        or(
          isNull(tareas.ultimoAvisoEn),
          and(
            isNotNull(tareas.repetirCadaMin),
            sql`${tareas.ultimoAvisoEn} <= ${ahora.toISOString()}::timestamptz - make_interval(mins => ${tareas.repetirCadaMin})`,
          ),
        ),
      ),
    );

  let mandados = 0;
  for (const t of tocan) {
    const tomada = await db
      .update(tareas)
      .set({ ultimoAvisoEn: ahora, avisosEnviados: sql`${tareas.avisosEnviados} + 1` })
      .where(
        and(
          eq(tareas.id, t.id),
          t.ultimoAvisoEn
            ? eq(tareas.ultimoAvisoEn, t.ultimoAvisoEn)
            : isNull(tareas.ultimoAvisoEn),
        ),
      )
      .returning({ id: tareas.id });
    if (!tomada.length) continue;

    const insistencia = t.avisosEnviados > 0 ? ` (aviso ${t.avisosEnviados + 1})` : "";
    const texto = t.detalle || (t.avisarEn ? `Para las ${horaCorta(t.avisarEn)}` : "Pendiente");
    // Dos caminos, y uno no depende del otro: el push al celular y el
    // recordatorio en el chat de su asistente (Agus, 07/12: «que traigan acá
    // al chat, como un mensaje tuyo»). El asistente lo recibe y se lo dice al
    // socio en su burbuja, con los botones para marcarla hecha.
    if (avisosConfigurados()) {
      try {
        await avisarA(t.para as Quien, {
          titulo: `Tarea${insistencia}: ${t.titulo}`,
          texto,
          url: "/tareas",
          etiqueta: `tarea-${t.id}`,
        });
        mandados++;
      } catch (error) {
        console.error("[tareas] no salió el aviso de", t.id, error);
      }
    }
    try {
      await enviarAlAsistente(
        t.para as Quien,
        `[Recordatorio de tarea${insistencia}] «${t.titulo}»${t.detalle ? ` — ${t.detalle}` : ""}. ` +
          `Id ${t.id}. Recordáselo en una línea, con botones «! Ya la hice» (marcarTareaHecha) y «Más tarde».`,
        [],
      );
    } catch (error) {
      console.error("[tareas] no llegó al chat del asistente", t.id, error);
    }
  }
  return mandados;
}
