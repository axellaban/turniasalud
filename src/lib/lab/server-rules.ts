// Las reglas del servidor aplicadas a las respuestas fijas del laboratorio (PLAN_LABORATORIO_SOFI.md).
//
// Los casos guardados traen respuestas fijas con fechas del día en que se armaron. Sin esto, el
// simulador le devolvía a Sofi un horario de ayer, un día en que el profesional no atiende o un horario
// que no cumple el filtro pedido, y la dejaba cancelar un turno de hoy: cosas que en producción la
// herramienta nunca devuelve. Acá se recortan igual que lo hace el servidor (src/lib/agent/service.ts),
// para que el laboratorio mida a Sofi y no a la respuesta fija. Todo puro: se prueba sin base ni modelos.

import { addDaysKey, humanSlot, localDateKey, parseDateKey, timeToMinutes, weekdayOfKey, zonedParts, zonedTimeToUtc } from "../time";
import { PAST_APPOINTMENT, pastAppointmentDate } from "../agent/past-date";
import { URGENT_TASK_CREATED, cancelNeedsReception, goesByPhone, receptionPhone, rescheduleNeedsReception, taskNotCreated, urgentNoSlots, withoutOutdated } from "../agent/tool-messages";
import { hasTimeWindow, nearestMessage, nearestToWindow } from "../agent/nearest-slots";
import { sameDayText } from "../booking-rules";

/** Un horario de atención cargado: día de la semana y minutos desde la medianoche (de «from» a «to»). */
export type SimHours = { weekday: number; from: number; to: number };

export type SimProfessional = {
  name: string;
  gender: "mujer" | "hombre" | null;
  weekdays: number[];
  /** Sus horarios de atención. Sin cargar, alcanza con el día de la semana. */
  hours?: SimHours[];
  /** Sus días sin atención (feriados, vacaciones y bloqueos de agenda, también los de toda la clínica): [inicio, fin) en ms. */
  blocked?: Array<[number, number]>;
};

export type SimWorld = {
  now: number;
  timeZone: string;
  professionals: SimProfessional[];
  cancelNoticeHours: number | null;
  rescheduleNoticeHours: number | null;
  /** El teléfono de recepción que Sofi le pasa al paciente cuando el plazo no alcanza (vacío: deja una tarea). */
  receptionPhone?: string | null;
  /** False: el servidor no da turnos para el mismo día (agent_same_day). */
  sameDay?: boolean;
};

/**
 * El mundo del simulador con lo cargado en la clínica: los horarios de cada profesional (solo los días en que
 * Sofi da turnos) y sus días sin atención, los suyos y los de toda la clínica. Mejora del laboratorio 4f0bdfb0:
 * sin los días sin atención, el simulador devolvía como libres días que Sofi veía bloqueados en el catálogo. Puro.
 */
export function simWorldOf(
  clinic: {
    timezone: string; booking_weekdays: number[] | null; cancel_notice_hours: number | null; reschedule_notice_hours: number | null;
    handoff_phone?: string | null; phone?: string | null; agent_same_day?: boolean;
  },
  catalog: {
    professionals: Array<{ id: string; full_name: string; gender: "mujer" | "hombre" | null }>;
    schedules: Array<{ professional_id: string; weekday: number; start_time: string; end_time: string }>;
  },
  blocks: Array<{ professional_id: string | null; starts_at: string | Date; ends_at: string | Date }>,
  now: number,
): SimWorld {
  const allowed = clinic.booking_weekdays;
  const ms = (v: string | Date) => (v instanceof Date ? v.getTime() : Date.parse(v));
  return {
    now,
    timeZone: clinic.timezone,
    cancelNoticeHours: clinic.cancel_notice_hours,
    rescheduleNoticeHours: clinic.reschedule_notice_hours,
    receptionPhone: receptionPhone(clinic),
    ...(clinic.agent_same_day === false && { sameDay: false }),
    professionals: catalog.professionals.map((p) => {
      const own = catalog.schedules.filter((s) => s.professional_id === p.id && (allowed == null || allowed.includes(s.weekday)));
      return {
        name: p.full_name,
        gender: p.gender,
        weekdays: [...new Set(own.map((s) => s.weekday))],
        hours: own.map((s) => ({ weekday: s.weekday, from: timeToMinutes(s.start_time), to: timeToMinutes(s.end_time) })),
        // Sin profesional, el bloqueo es de toda la clínica (como expandBlocks en src/lib/slots.ts).
        blocked: blocks
          .filter((b) => b.professional_id === null || b.professional_id === p.id)
          .map((b) => [ms(b.starts_at), ms(b.ends_at)] as [number, number]),
      };
    }),
  };
}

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

/** Un caso guardado puede traer el texto viejo de una herramienta (en «mensaje» o en «error»): se cambia por el que dice hoy. Puro. */
export function withCurrentMessages(result: unknown): unknown {
  if (!result || typeof result !== "object" || Array.isArray(result)) return result;
  let r = result as Record<string, unknown>;
  for (const field of ["mensaje", "error"] as const) {
    const text = r[field];
    if (typeof text !== "string") continue;
    const current = withoutOutdated(text);
    if (current !== text) r = { ...r, [field]: current };
  }
  return r;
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
      const phone = world.receptionPhone ?? null;
      return { ok: false, error: tool === "cancelar_turno" ? cancelNeedsReception(phone) : rescheduleNeedsReception(phone) };
    }
  }

  // reservar_turno y reprogramar_turno: sin turnos para el mismo día, el mismo rechazo que el servidor.
  if ((tool === "reservar_turno" || tool === "reprogramar_turno") && world.sameDay === false) {
    const start = slotStart({ inicio: params[tool === "reservar_turno" ? "inicio" : "nuevo_inicio"] }, world);
    if (start !== null && localDateKey(new Date(start), world.timeZone) <= today) {
      return { ok: false, error: `${sameDayText(world.receptionPhone ?? null)} No reserves ni muevas el turno a hoy. El turno original, si existe, se conserva.` };
    }
  }

  // crear_tarea urgente: el mismo texto que el servidor (sin «prioridad urgente» para repetir).
  if (tool === "crear_tarea" && result && typeof result === "object" && (result as Record<string, unknown>).ok === true
    && (result as Record<string, unknown>).estado !== "ya_existia") {
    const tipo = typeof params.tipo === "string" ? params.tipo : "";
    const prioridad = typeof params.prioridad === "string" ? params.prioridad : null;
    // Con teléfono de recepción, lo mismo que el servidor: no se anota y Sofi pasa el teléfono (10 y 11/12/2026).
    if (world.receptionPhone && goesByPhone({ tipo, prioridad })) {
      return { ok: false, sin_tarea: true, error: taskNotCreated({ tipo, prioridad }, world.receptionPhone) };
    }
    if (tipo === "urgencia" || prioridad === "urgente") return { ...(result as Record<string, unknown>), mensaje: URGENT_TASK_CREATED };
  }

  // Urgencia sin lugar: con teléfono, el mismo texto que el servidor (que llame, sin tarea).
  if (tool === "consultar_disponibilidad" && world.receptionPhone && result && typeof result === "object"
    && String((result as Record<string, unknown>).mensaje ?? "").startsWith("No hay lugar de urgencia hoy ni mañana")) {
    return filterSlots(params, { ...(result as Record<string, unknown>), mensaje: urgentNoSlots(world.receptionPhone) }, world);
  }
  if (tool === "consultar_disponibilidad") return filterSlots(params, result, world);
  if (tool === "reservar_turno" || tool === "reprogramar_turno") return withBookedTime(params[tool === "reservar_turno" ? "inicio" : "nuevo_inicio"], result, world);
  return result;
}

const WHEN = /\b(?:lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo) \d{1,2}\/\d{1,2} a las \d{1,2}(?:[:.]\d{2})?/i;

/**
 * La confirmación fija dice el día y la hora del primer horario del caso: con el que se reservó de verdad, como el
 * servidor. Si no, al reservar otro horario (o uno que se buscó más adelante porque el del caso caía en un día sin
 * atención) Sofi le confirmaba al paciente un día que no es. Puro.
 */
function withBookedTime(inicio: unknown, result: unknown, world: SimWorld): unknown {
  if (!result || typeof result !== "object" || Array.isArray(result) || typeof inicio !== "string") return result;
  const r = result as Record<string, unknown>;
  const start = Date.parse(inicio);
  if (r.ok !== true || typeof r.mensaje !== "string" || !Number.isFinite(start) || !WHEN.test(r.mensaje)) return result;
  const mensaje = r.mensaje.replace(WHEN, humanSlot(new Date(start), world.timeZone));
  return mensaje === r.mensaje ? result : { ...r, mensaje };
}

type SimSlot = Record<string, unknown>;

function filterSlots(params: Record<string, unknown>, result: unknown, world: SimWorld): unknown {
  if (!result || typeof result !== "object") return result;
  const original = result as Record<string, unknown>;
  const durationMin = typeof original.duracion_min === "number" && original.duracion_min > 0 ? original.duracion_min : 0;
  // Mejora del laboratorio 4f0bdfb0: lo que se puede dar de verdad (sin días sin atención ni horas fuera de la
  // agenda del profesional), en turnos y en turnos_cercanos. Si no queda nada, se sigue buscando hacia adelante.
  let r = original;
  let filtered = false;
  for (const field of ["turnos_cercanos", "turnos"] as const) {
    const list = r[field];
    if (!Array.isArray(list) || !list.length) continue;
    const open = openSlots(list as SimSlot[], world, durationMin);
    if (open === list) continue;
    filtered = true;
    r = { ...r, [field]: open, ...(field === "turnos" && searchedUntil(r.buscado, open, world)) };
  }
  if (!Array.isArray(original.turnos) || !original.turnos.length) return filtered ? r : result;
  const gender = params.profesional_genero === "mujer" || params.profesional_genero === "hombre" ? params.profesional_genero : null;
  const from = typeof params.desde_hora === "string" ? safeMinutes(params.desde_hora) : null;
  const to = typeof params.hasta_hora === "string" ? safeMinutes(params.hasta_hora) : null;
  const franja = params.franja === "manana" || params.franja === "tarde" ? params.franja : null;
  const kept = ((r.turnos ?? []) as SimSlot[]).filter((s) => {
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
  const anyTime = ((r.turnos ?? []) as SimSlot[]).filter((s) => {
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

/** Hasta dónde se buscó, como el servidor: los días que se siguieron buscando hacia adelante también cuentan. */
function searchedUntil(buscado: unknown, open: SimSlot[], world: SimWorld): { buscado?: Record<string, unknown> } {
  if (!buscado || typeof buscado !== "object" || !open.length) return {};
  const b = buscado as Record<string, unknown>;
  const until = typeof b.hasta === "string" ? slotStart({ cuando: `${b.hasta} a las 23:59` }, world) : null;
  const last = Math.max(...open.map((s) => slotStart(s, world) ?? 0));
  if (until === null || last <= until) return {};
  const p = zonedParts(new Date(last), world.timeZone);
  return { buscado: { ...b, hasta: `${p.day}/${p.month}` } };
}

/** Lo que el servidor nunca devuelve: lo que ya pasó (con su hora de margen), un día u hora en que el profesional no atiende, o un día sin atención. */
function openAt(pro: SimProfessional | null, start: number, world: SimWorld, durationMin: number): boolean {
  if (start < world.now + 60 * 60_000) return false;
  if (world.sameDay === false && localDateKey(new Date(start), world.timeZone) <= localDateKey(new Date(world.now), world.timeZone)) return false;
  if (!pro) return true;
  const p = zonedParts(new Date(start), world.timeZone);
  const minute = p.hour * 60 + p.minute;
  const length = Math.max(durationMin, 1);
  if (pro.hours?.length) {
    if (!pro.hours.some((h) => h.weekday === p.weekday && minute >= h.from && minute + length <= h.to)) return false;
  } else if (pro.weekdays.length && !pro.weekdays.includes(p.weekday)) return false;
  const end = start + length * 60_000;
  return !(pro.blocked ?? []).some(([from, to]) => start < to && end > from);
}

/**
 * Los horarios de la respuesta fija que se pueden dar. Si ninguno se puede, sigue buscando hacia adelante, como el
 * servidor: para cada uno, el próximo día en que su profesional atiende y no está bloqueado (a la misma hora si
 * entra en su horario; si no, a la más parecida de ese día), hasta 60 días. Devuelve la misma lista si
 * todos se pueden dar. Puro.
 */
function openSlots(list: SimSlot[], world: SimWorld, durationMin: number): SimSlot[] {
  const ok = list.filter((s) => {
    const start = slotStart(s, world);
    return start === null || openAt(findProfessional(world, s.profesional), start, world, durationMin);
  });
  if (ok.length === list.length) return list;
  if (ok.length) return ok;
  const today = localDateKey(new Date(world.now), world.timeZone);
  const taken = new Set<string>();
  const out: SimSlot[] = [];
  for (const s of list) {
    const start = slotStart(s, world);
    if (start === null) continue;
    const pro = findProfessional(world, s.profesional);
    const who = pro?.name ?? String(s.profesional ?? "");
    const p = zonedParts(new Date(start), world.timeZone);
    const asked = p.hour * 60 + p.minute;
    const fromKey = localDateKey(new Date(start), world.timeZone) > today ? localDateKey(new Date(start), world.timeZone) : today;
    let found: number | null = null;
    for (let key = fromKey; found === null && key <= addDaysKey(today, 60); key = addDaysKey(key, 1)) {
      if (taken.has(`${who}|${key}`)) continue;
      const weekday = weekdayOfKey(key);
      const ranges = pro?.hours?.filter((h) => h.weekday === weekday).sort((a, b) => a.from - b.from) ?? [];
      // La misma hora; si no entra, la más parecida de su horario de ese día (de a media hora).
      const minutes = [asked, ...ranges.flatMap((h) => Array.from({ length: Math.max(0, Math.ceil((h.to - h.from) / 30)) }, (_, i) => h.from + i * 30))
        .sort((a, b) => Math.abs(a - asked) - Math.abs(b - asked) || a - b)];
      const [y, m, d] = key.split("-").map(Number);
      for (const minute of minutes) {
        const at = zonedTimeToUtc(y, m, d, Math.floor(minute / 60), minute % 60, world.timeZone).getTime();
        if (openAt(pro, at, world, durationMin)) { found = at; taken.add(`${who}|${key}`); break; }
      }
    }
    if (found === null) continue;
    const when = new Date(found);
    out.push({ ...s, inicio: when.toISOString(), cuando: humanSlot(when, world.timeZone) });
  }
  return out.sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
}

function slotOk(
  s: Record<string, unknown>,
  start: number,
  world: SimWorld,
  f: { gender: string | null; from: number | null; to: number | null; franja: string | null },
): boolean {
  const pro = findProfessional(world, s.profesional);
  if (!openAt(pro, start, world, 0)) return false;
  const p = zonedParts(new Date(start), world.timeZone);
  const minute = p.hour * 60 + p.minute;
  if (f.gender && pro?.gender && pro.gender !== f.gender) return false;
  if (f.from !== null && minute < f.from) return false;
  if (f.to !== null && minute > f.to) return false;
  if (f.franja === "manana" && minute >= AFTERNOON_START_MIN) return false;
  if (f.franja === "tarde" && minute < AFTERNOON_START_MIN) return false;
  return true;
}
