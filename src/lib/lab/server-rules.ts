// Las reglas del servidor aplicadas a las respuestas fijas del laboratorio (PLAN_LABORATORIO_SOFI.md).
//
// Los casos guardados traen respuestas fijas con fechas del día en que se armaron. Sin esto, el
// simulador le devolvía a Sofi un horario de ayer, un día en que el profesional no atiende o un horario
// que no cumple el filtro pedido, y la dejaba cancelar un turno de hoy: cosas que en producción la
// herramienta nunca devuelve. Acá se recortan igual que lo hace el servidor (src/lib/agent/service.ts),
// para que el laboratorio mida a Sofi y no a la respuesta fija. Todo puro: se prueba sin base ni modelos.

import { localDateKey, parseDateKey, timeToMinutes, zonedParts, zonedTimeToUtc } from "../time";
import { PAST_APPOINTMENT, pastAppointmentDate } from "../agent/past-date";
import { CANCEL_NEEDS_RECEPTION, RESCHEDULE_NEEDS_RECEPTION, URGENT_TASK_CREATED, withoutOutdated } from "../agent/tool-messages";
import { hasTimeWindow, nearestMessage, nearestToWindow } from "../agent/nearest-slots";

export type SimProfessional = { name: string; gender: "mujer" | "hombre" | null; weekdays: number[] };

export type SimWorld = {
  now: number;
  timeZone: string;
  professionals: SimProfessional[];
  cancelNoticeHours: number | null;
  rescheduleNoticeHours: number | null;
};

/** Lo que el simulador fue viendo en la charla: el inicio de cada turno_id que devolvió una herramienta. */
export type SimMemory = Map<string, number>;

const AFTERNOON_START_MIN = 13 * 60;

const normalizeName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^(dra|dr)\.?\s+/, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

/** El profesional cargado que corresponde a un nombre de la respuesta fija («Dr. Mariano O. Mininni»). Puro. */
export function findProfessional(world: SimWorld, name: unknown): SimProfessional | null {
  if (typeof name !== "string" || !name.trim()) return null;
  const wanted = normalizeName(name);
  const surname = wanted.split(" ").at(-1) ?? "";
  return (
    world.professionals.find((p) => normalizeName(p.name) === wanted) ??
    world.professionals.find((p) => surname.length > 2 && normalizeName(p.name).split(" ").at(-1) === surname) ??
    null
  );
}

/**
 * El instante de un turno de la respuesta fija: su «inicio» (ISO) o, si no tiene, su «cuando» («martes 1/12
 * a las 10:30»), con el año que lo deja más cerca de hoy. Null si no se entiende. Puro.
 */
export function slotStart(slot: { inicio?: unknown; cuando?: unknown }, world: Pick<SimWorld, "now" | "timeZone">): number | null {
  if (typeof slot.inicio === "string") {
    const t = Date.parse(slot.inicio);
    if (Number.isFinite(t)) return t;
  }
  if (typeof slot.cuando !== "string") return null;
  const m = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+a\s+las\s+(\d{1,2})(?:[:.](\d{2}))?/i.exec(slot.cuando);
  if (!m) return null;
  const [day, month, hour, minute] = [Number(m[1]), Number(m[2]), Number(m[4]), Number(m[5] ?? 0)];
  const thisYear = zonedParts(new Date(world.now), world.timeZone).year;
  const years = m[3] ? [Number(m[3].length === 2 ? `20${m[3]}` : m[3])] : [thisYear - 1, thisYear, thisYear + 1];
  const options = years.map((y) => zonedTimeToUtc(y, month, day, hour, minute, world.timeZone).getTime());
  return options.reduce((best, t) => (Math.abs(t - world.now) < Math.abs(best - world.now) ? t : best));
}

/** Guarda el inicio de cada turno_id que aparece en una respuesta (ver_turnos_paciente, buscar_paciente…). Puro salvo la memoria. */
export function rememberAppointments(result: unknown, world: Pick<SimWorld, "now" | "timeZone">, memory: SimMemory): void {
  const visit = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 4) return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
    const o = v as Record<string, unknown>;
    if (typeof o.turno_id === "string") {
      const t = slotStart(o, world);
      if (t !== null && !memory.has(o.turno_id)) memory.set(o.turno_id, t);
    }
    for (const x of Object.values(o)) if (x && typeof x === "object") visit(x, depth + 1);
  };
  visit(result, 0);
}

/**
 * La respuesta fija pasada por las reglas del servidor. Devuelve la misma respuesta si no hay nada que
 * recortar. Puro (salvo la memoria de turnos de la charla).
 */
export function applyServerRules(tool: string, params: Record<string, unknown>, result: unknown, world: SimWorld, memory: SimMemory): unknown {
  return withCurrentMessages(applyRules(tool, params, result, world, memory));
}

/** Un caso guardado puede traer el texto viejo de una herramienta: se cambia por el que dice hoy. Puro. */
export function withCurrentMessages(result: unknown): unknown {
  if (!result || typeof result !== "object" || Array.isArray(result)) return result;
  const r = result as Record<string, unknown>;
  if (typeof r.mensaje !== "string") return result;
  const current = withoutOutdated(r.mensaje);
  return current === r.mensaje ? result : { ...r, mensaje: current };
}

function applyRules(tool: string, params: Record<string, unknown>, result: unknown, world: SimWorld, memory: SimMemory): unknown {
  const today = localDateKey(new Date(world.now), world.timeZone);

  // buscar_paciente: una fecha de turno pasada nunca encuentra nada (el servidor la rechaza).
  if (tool === "buscar_paciente") {
    const date = parseDateKey(typeof params.fecha_turno === "string" ? params.fecha_turno : null);
    if (date && date < today) return pastAppointmentDate(date, today);
  }

  // ver_turnos_paciente: como el servidor, solo los turnos que todavía no empezaron. Un caso guardado con una
  // fecha fija («martes 1/12») ya pasada no puede aparecer como próximo turno.
  if (tool === "ver_turnos_paciente" && result && typeof result === "object" && Array.isArray((result as Record<string, unknown>).turnos)) {
    const r = result as Record<string, unknown>;
    const upcoming = (r.turnos as Array<Record<string, unknown>>).filter((t) => {
      const start = slotStart(t, world);
      return start === null || start >= world.now;
    });
    if (upcoming.length !== (r.turnos as unknown[]).length) {
      return { ...r, turnos: upcoming, ...(!upcoming.length && { mensaje: "El paciente no tiene turnos próximos." }) };
    }
  }

  // confirmar_turno: un turno que ya empezó no se confirma.
  if (tool === "confirmar_turno") {
    const start = typeof params.turno_id === "string" ? memory.get(params.turno_id) : undefined;
    if (start !== undefined && start < world.now) return { ok: false, error: PAST_APPOINTMENT };
  }

  // cancelar_turno y reprogramar_turno: el plazo de aviso del consultorio.
  if (tool === "cancelar_turno" || tool === "reprogramar_turno") {
    const notice = tool === "cancelar_turno" ? world.cancelNoticeHours : world.rescheduleNoticeHours;
    const start = typeof params.turno_id === "string" ? memory.get(params.turno_id) : undefined;
    if (start !== undefined && start < world.now) {
      return { ok: false, error: "Ese turno ya pasó: no se puede cancelar ni mover. Si el paciente quiere otro, buscá uno nuevo." };
    }
    if (notice && start !== undefined && start - world.now < notice * 3600_000) {
      return { ok: false, error: tool === "cancelar_turno" ? CANCEL_NEEDS_RECEPTION : RESCHEDULE_NEEDS_RECEPTION };
    }
  }

  // crear_tarea urgente: el mismo texto que el servidor (sin «prioridad urgente» para repetir).
  if (tool === "crear_tarea" && result && typeof result === "object" && (result as Record<string, unknown>).ok === true
    && (result as Record<string, unknown>).estado !== "ya_existia") {
    const tipo = typeof params.tipo === "string" ? params.tipo : "";
    const prioridad = typeof params.prioridad === "string" ? params.prioridad : null;
    if (tipo === "urgencia" || prioridad === "urgente") return { ...(result as Record<string, unknown>), mensaje: URGENT_TASK_CREATED };
  }

  if (tool === "consultar_disponibilidad") return filterSlots(params, result, world);
  return result;
}

function filterSlots(params: Record<string, unknown>, result: unknown, world: SimWorld): unknown {
  if (!result || typeof result !== "object") return result;
  const r = result as Record<string, unknown>;
  if (!Array.isArray(r.turnos) || !r.turnos.length) return result;
  const gender = params.profesional_genero === "mujer" || params.profesional_genero === "hombre" ? params.profesional_genero : null;
  const from = typeof params.desde_hora === "string" ? safeMinutes(params.desde_hora) : null;
  const to = typeof params.hasta_hora === "string" ? safeMinutes(params.hasta_hora) : null;
  const franja = params.franja === "manana" || params.franja === "tarde" ? params.franja : null;
  let filtered = false;
  const kept = (r.turnos as Array<Record<string, unknown>>).filter((s) => {
    const start = slotStart(s, world);
    if (start === null) return true;
    const ok = slotOk(s, start, world, { gender, from, to, franja });
    if (!ok) filtered = true;
    return ok;
  });
  if (!filtered) return result;
  if (kept.length) return { ...r, turnos: kept };
  // Como el servidor: si lo que falla es el horario pedido, los libres más cercanos a ese horario.
  const window = { desde_hora: from !== null ? (params.desde_hora as string) : null, hasta_hora: to !== null ? (params.hasta_hora as string) : null, franja };
  const anyTime = (r.turnos as Array<Record<string, unknown>>).filter((s) => {
    const start = slotStart(s, world);
    return start !== null && slotOk(s, start, world, { gender, from: null, to: null, franja: null });
  });
  const asked = [gender && (gender === "mujer" ? "con una profesional mujer" : "con un profesional hombre"), from !== null && `desde las ${params.desde_hora}`, to !== null && `hasta las ${params.hasta_hora}`, franja && (franja === "manana" ? "a la mañana" : "a la tarde")]
    .filter(Boolean).join(", ");
  if (hasTimeWindow(window) && anyTime.length) {
    return { ...r, ok: true, turnos: [], turnos_cercanos: nearestToWindow(anyTime, (s) => slotStart(s, world), window, world.timeZone, 3), mensaje: nearestMessage(asked) };
  }
  return {
    ...r,
    ok: true,
    turnos: [],
    mensaje: asked
      ? gender
        ? `En las fechas buscadas no hay turnos con lo que pidió (${asked}). Decíselo y preguntale si le sirve con otro profesional antes de ofrecérselo, o buscá más adelante.`
        : `En las fechas buscadas no hay turnos libres, ni con lo que pidió (${asked}) ni en otro horario. Decíselo con las fechas que buscaste y buscá más adelante.`
      : "En las fechas buscadas no hay turnos libres. Decíselo con las fechas que buscaste (sin decir que no hay nada antes de otra fecha) y seguí lo que corresponda: en una urgencia, la tarea urgente; si no, buscar más adelante.",
  };
}

function safeMinutes(v: string): number | null {
  try {
    const n = timeToMinutes(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function slotOk(
  s: Record<string, unknown>,
  start: number,
  world: SimWorld,
  f: { gender: string | null; from: number | null; to: number | null; franja: string | null },
): boolean {
  // Lo que ya pasó (con la hora de margen del servidor) no se ofrece.
  if (start < world.now + 60 * 60_000) return false;
  const p = zonedParts(new Date(start), world.timeZone);
  const minute = p.hour * 60 + p.minute;
  const pro = findProfessional(world, s.profesional);
  // Un día en que ese profesional no atiende.
  if (pro && pro.weekdays.length && !pro.weekdays.includes(p.weekday)) return false;
  if (f.gender && pro?.gender && pro.gender !== f.gender) return false;
  if (f.from !== null && minute < f.from) return false;
  if (f.to !== null && minute > f.to) return false;
  if (f.franja === "manana" && minute >= AFTERNOON_START_MIN) return false;
  if (f.franja === "tarde" && minute < AFTERNOON_START_MIN) return false;
  return true;
}
