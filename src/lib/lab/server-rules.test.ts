import { describe, expect, it } from "vitest";
import { applyServerRules, rememberAppointments, simWorldOf, slotStart, type SimMemory, type SimWorld } from "./server-rules";
import { pastAppointmentDate } from "../agent/past-date";
import { TOOL_TECHNICAL_ERROR, cancelNeedsReception, rescheduleNeedsReception, taskNotCreated, urgentNoSlots } from "../agent/tool-messages";

// Martes 1/12/2026 a las 9 (Buenos Aires).
const NOW = Date.parse("2026-12-01T09:00:00-03:00");
const world: SimWorld = {
  now: NOW,
  timeZone: "America/Argentina/Buenos_Aires",
  cancelNoticeHours: 24,
  rescheduleNoticeHours: 24,
  professionals: [
    { name: "Dr. Mariano O. Mininni", gender: "hombre", weekdays: [3, 4] },
    { name: "Dra. María Emilia Coldeira", gender: "mujer", weekdays: [1, 2, 3] },
  ],
};
const turno = (inicio: string, profesional = "Dr. Mariano O. Mininni") => ({ profesional_id: "pro-simulado", profesional, inicio, cuando: inicio });

describe("reglas del servidor sobre las respuestas fijas", () => {
  it("crear_tarea urgente responde como el servidor, sin «prioridad urgente»", () => {
    const mock = { ok: true, tarea_id: "t", mensaje: "Tarea de urgencia creada para el equipo con prioridad urgente. Avisale al paciente cuándo lo contacta el consultorio." };
    const urgent = applyServerRules("crear_tarea", { tipo: "urgencia" }, mock, world, new Map()) as { mensaje: string };
    expect(urgent.mensaje).toMatch(/^Listo\. Decile al paciente solo cuándo/);
    const other = applyServerRules("crear_tarea", { tipo: "receta" }, { ok: true, mensaje: "Tarea creada para el equipo." }, world, new Map()) as { mensaje: string };
    expect(other.mensaje).toBe("Tarea creada para el equipo.");
  });

  it("no devuelve horarios pasados ni días en que el profesional no atiende", () => {
    const mock = { ok: true, turnos: [turno("2026-11-30T11:00:00-03:00"), turno("2026-12-03T11:00:00-03:00"), turno("2026-12-07T12:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, world, new Map()) as { turnos: Array<{ inicio: string }> };
    expect(r.turnos.map((t) => t.inicio)).toEqual(["2026-12-03T11:00:00-03:00"]);
  });

  it("sin turnos para el mismo día, como el servidor: no ofrece hoy ni reserva o mueve a hoy", () => {
    const noToday: SimWorld = { ...world, sameDay: false, receptionPhone: "+54 9 11 2403-7668" };
    const coldeira = "Dra. María Emilia Coldeira";
    const mock = { ok: true, turnos: [turno("2026-12-01T15:00:00-03:00", coldeira), turno("2026-12-02T11:00:00-03:00", coldeira)] };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, noToday, new Map()) as { turnos: Array<{ inicio: string }> };
    expect(r.turnos.map((t) => t.inicio)).toEqual(["2026-12-02T11:00:00-03:00"]);
    expect(applyServerRules("reservar_turno", { inicio: "2026-12-01T15:00:00-03:00" }, { ok: true, mensaje: "Listo" }, noToday, new Map()))
      .toMatchObject({ ok: false, error: expect.stringContaining("+54 9 11 2403-7668") });
    expect(applyServerRules("reservar_turno", { inicio: "2026-12-02T11:00:00-03:00" }, { ok: true, mensaje: "Listo" }, noToday, new Map())).toMatchObject({ ok: true });
    // Con la opción prendida (lo de siempre), hoy se ofrece.
    expect((applyServerRules("consultar_disponibilidad", {}, mock, world, new Map()) as { turnos: unknown[] }).turnos).toHaveLength(2);
  });

  it("si el filtro deja la lista vacía, lo dice en vez de devolver lo que no cumple", () => {
    const mock = { ok: true, turnos: [turno("2026-12-03T11:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", { profesional_genero: "mujer" }, mock, world, new Map()) as { turnos: unknown[]; mensaje: string };
    expect(r.turnos).toEqual([]);
    expect(r.mensaje).toContain("profesional mujer");
    const late = applyServerRules("consultar_disponibilidad", { desde_hora: "18:00" }, mock, world, new Map()) as { turnos: unknown[]; turnos_cercanos: Array<{ inicio: string }>; mensaje: string };
    expect(late.turnos).toEqual([]);
    // Como el servidor: lo más cercano a lo que pidió, en vez de solo «no hay».
    expect(late.turnos_cercanos.map((t) => t.inicio)).toEqual(["2026-12-03T11:00:00-03:00"]);
    expect(late.mensaje).toContain("turnos_cercanos");
  });

  it("después de las 18 ofrece las 17:30 que había", () => {
    const mock = { ok: true, turnos: [turno("2026-12-03T09:00:00-03:00"), turno("2026-12-03T17:30:00-03:00"), turno("2026-12-09T10:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", { desde_hora: "18:00" }, mock, world, new Map()) as { turnos_cercanos: Array<{ inicio: string }> };
    expect(r.turnos_cercanos[0].inicio).toBe("2026-12-03T17:30:00-03:00");
  });

  it("deja igual la respuesta que ya cumple", () => {
    const mock = { ok: true, turnos: [turno("2026-12-02T10:00:00-03:00", "Dra. María Emilia Coldeira")] };
    expect(applyServerRules("consultar_disponibilidad", { profesional_genero: "mujer" }, mock, world, new Map())).toBe(mock);
  });

  it("no cancela ni mueve con menos aviso que el del consultorio", () => {
    const memory: SimMemory = new Map();
    rememberAppointments({ ok: true, turnos: [{ turno_id: "t1", cuando: "martes 1/12 a las 10" }, { turno_id: "t2", cuando: "jueves 10/12 a las 11:30" }] }, world, memory);
    const ok = { ok: true, mensaje: "Turno cancelado." };
    expect(applyServerRules("cancelar_turno", { turno_id: "t1" }, ok, world, memory)).toMatchObject({ ok: false, error: expect.stringContaining("recepción") });
    expect(applyServerRules("reprogramar_turno", { turno_id: "t1" }, ok, world, memory)).toMatchObject({ ok: false });
    expect(applyServerRules("cancelar_turno", { turno_id: "t2" }, ok, world, memory)).toBe(ok);
    // Sin plazo cargado, cancela como en producción.
    expect(applyServerRules("cancelar_turno", { turno_id: "t1" }, ok, { ...world, cancelNoticeHours: null }, memory)).toBe(ok);
    // Con el teléfono de recepción, el mismo texto que en producción: que llame, sin tarea.
    const withPhone = { ...world, receptionPhone: "223 555-0100" };
    expect(applyServerRules("cancelar_turno", { turno_id: "t1" }, ok, withPhone, memory))
      .toMatchObject({ ok: false, error: cancelNeedsReception("223 555-0100") });
    expect(applyServerRules("reprogramar_turno", { turno_id: "t1" }, ok, withPhone, memory))
      .toMatchObject({ ok: false, error: rescheduleNeedsReception("223 555-0100") });
  });

  it("con teléfono de la clínica, una urgencia no queda como tarea: igual que en producción (11/12/2026)", () => {
    const withPhone = { ...world, receptionPhone: "223 555-0100" };
    const created = { ok: true, tarea_id: "t", mensaje: "Tarea creada para el equipo." };
    expect(applyServerRules("crear_tarea", { tipo: "urgencia", prioridad: "urgente" }, created, withPhone, new Map()))
      .toEqual({ ok: false, sin_tarea: true, error: taskNotCreated({ tipo: "urgencia", prioridad: "urgente" }, "223 555-0100") });
    expect(applyServerRules("crear_tarea", { tipo: "receta" }, created, withPhone, new Map())).toBe(created);
    const full = { ok: true, turnos: [], mensaje: "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia»." };
    expect(applyServerRules("consultar_disponibilidad", {}, full, withPhone, new Map())).toMatchObject({ mensaje: urgentNoSlots("223 555-0100") });
  });

  it("entiende el «cuando» de una respuesta fija con el año más cercano", () => {
    expect(slotStart({ cuando: "martes 1/12 a las 10" }, world)).toBe(Date.parse("2026-12-01T10:00:00-03:00"));
    expect(slotStart({ cuando: "lunes 4/1 a las 9:30" }, world)).toBe(Date.parse("2027-01-04T09:30:00-03:00"));
  });

  it("buscar_paciente con una fecha pasada avisa el año en vez de buscar", () => {
    const r = applyServerRules("buscar_paciente", { fecha_turno: "2025-12-01", nombre_completo: "Tomás Ruiz" }, { ok: true, encontrado: true }, world, new Map());
    expect(r).toMatchObject({ encontrado: null, mensaje: expect.stringContaining("2026-12-01") });
    // El 20/11 fue hace 11 días: es un turno que ya pasó, no un año mal escrito (mejora 9be678f6).
    expect(pastAppointmentDate("2025-11-20", "2026-12-01")).toMatchObject({ ya_paso: true });
  });

  it("ver_turnos_paciente no muestra como próximo un turno que ya pasó, y no se confirma", () => {
    const memory: SimMemory = new Map();
    const mock = { ok: true, turnos: [
      { turno_id: "viejo", cuando: "lunes 30/11 a las 16:30", inicio: "2026-11-30T16:30:00-03:00" },
      { turno_id: "nuevo", cuando: "jueves 3/12 a las 11", inicio: "2026-12-03T11:00:00-03:00" },
    ] };
    const r = applyServerRules("ver_turnos_paciente", {}, mock, world, memory) as { turnos: Array<{ turno_id: string }> };
    expect(r.turnos.map((t) => t.turno_id)).toEqual(["nuevo"]);
    const empty = applyServerRules("ver_turnos_paciente", {}, { ok: true, turnos: [mock.turnos[0]] }, world, memory) as { turnos: unknown[]; mensaje: string };
    expect(empty.turnos).toEqual([]);
    expect(empty.mensaje).toContain("no tiene turnos próximos");
    memory.set("viejo", Date.parse("2026-11-30T16:30:00-03:00"));
    expect(applyServerRules("confirmar_turno", { turno_id: "viejo" }, { ok: true }, world, memory)).toMatchObject({ ok: false, error: expect.stringContaining("ya pasó") });
  });

  it("la confirmación fija dice el horario que se reservó, no el primero del caso", () => {
    const mock = { ok: true, turno_id: "t", mensaje: "Turno confirmado: Control con Dr. Mariano O. Mininni el miércoles 2/12 a las 12:30.", direccion: "Aráoz 2879" };
    const r = applyServerRules("reservar_turno", { inicio: "2026-12-10T11:00:00-03:00" }, mock, world, new Map()) as { mensaje: string };
    expect(r.mensaje).toBe("Turno confirmado: Control con Dr. Mariano O. Mininni el jueves 10/12 a las 11:00.");
    const moved = applyServerRules("reprogramar_turno", { turno_id: "x", nuevo_inicio: "2026-12-09T12:00:00-03:00" }, { ok: true, mensaje: "Turno movido: Control el jueves 3/12 a las 11." }, world, new Map()) as { mensaje: string };
    expect(moved.mensaje).toBe("Turno movido: Control el miércoles 9/12 a las 12:00.");
    expect(applyServerRules("reservar_turno", { inicio: "2026-12-10T11:00:00Z" }, { ok: false, error: "x" }, world, new Map())).toEqual({ ok: false, error: "x" });
  });

  it("el error viejo de una herramienta que falla se cambia por el de hoy (mejora 3a2a9a9d)", () => {
    const old = { ok: false, error: "Hubo un problema técnico. Disculpate y creá una tarea de derivacion_humana con el pedido." };
    for (const tool of ["buscar_paciente", "ver_turnos_paciente", "consultar_disponibilidad"]) {
      expect(applyServerRules(tool, {}, old, world, new Map())).toEqual({ ok: false, error: TOOL_TECHNICAL_ERROR });
    }
    const current = { ok: false, error: TOOL_TECHNICAL_ERROR };
    expect(applyServerRules("ver_turnos_paciente", {}, current, world, new Map())).toBe(current);
  });

  it("cambia el texto viejo de una herramienta por el de hoy", () => {
    const old = { ok: true, turnos: [], mensaje: "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia» con prioridad «urgente» para que el equipo lo contacte hoy, y decile qué hacer mientras tanto según el protocolo de urgencias." };
    const r = applyServerRules("consultar_disponibilidad", {}, old, world, new Map()) as { mensaje: string };
    expect(r.mensaje).not.toContain("mientras tanto");
    expect(r.mensaje).toContain("no le nombres la guardia");
  });
});

describe("días sin atención y horario del profesional en el simulador (mejora 4f0bdfb0)", () => {
  // Sábado 5/12/2026 a las 10. Lo de la charla del laboratorio: la herramienta ofreció el lunes 7/12 a las 12 y el
  // martes 8/12 a las 11 con el Dr. Mininni, días que Sofi veía «sin atención» en el catálogo.
  const NOW_SAT = Date.parse("2026-12-05T10:00:00-03:00");
  const at = (iso: string) => Date.parse(iso);
  const guerra = simWorldOf(
    { timezone: "America/Argentina/Buenos_Aires", booking_weekdays: [1, 2, 3, 4], cancel_notice_hours: 24, reschedule_notice_hours: 24 },
    {
      professionals: [
        { id: "mininni", full_name: "Dr. Mariano O. Mininni", gender: "hombre" },
        { id: "coldeira", full_name: "Dra. María Emilia Coldeira", gender: "mujer" },
      ],
      schedules: [
        ...[1, 2, 3, 4].map((weekday) => ({ professional_id: "mininni", weekday, start_time: "09:00:00", end_time: "13:00:00" })),
        ...[1, 2, 3].map((weekday) => ({ professional_id: "coldeira", weekday, start_time: "14:00", end_time: "19:00" })),
        // El viernes es del equipo (booking_weekdays): Sofi no da turnos.
        { professional_id: "mininni", weekday: 5, start_time: "09:00", end_time: "13:00" },
      ],
    },
    [
      // Vacaciones del Dr. Mininni el lunes y el martes, y el feriado del 8/12 para toda la clínica.
      { professional_id: "mininni", starts_at: "2026-12-07T00:00:00-03:00", ends_at: new Date("2026-12-09T00:00:00-03:00") },
      { professional_id: null, starts_at: "2026-12-08T00:00:00-03:00", ends_at: "2026-12-09T00:00:00-03:00" },
    ],
    NOW_SAT,
  );
  const mininni = (inicio: string) => ({ profesional_id: "pro-simulado", profesional: "Dr. Mariano O. Mininni", inicio, cuando: inicio });
  const coldeira = (inicio: string) => ({ ...mininni(inicio), profesional: "Dra. María Emilia Coldeira" });
  type Out = { turnos: Array<{ inicio: string; cuando: string; profesional: string }>; turnos_cercanos?: Array<{ inicio: string }>; mensaje?: string; buscado?: { desde: string; hasta: string } };

  it("arma el mundo con los horarios de los días en que Sofi da turnos y los días sin atención, también los de toda la clínica", () => {
    const [m, c] = guerra.professionals;
    expect(m.weekdays).toEqual([1, 2, 3, 4]);
    expect(m.hours).toContainEqual({ weekday: 1, from: 540, to: 780 });
    expect(m.blocked).toEqual([[at("2026-12-07T00:00:00-03:00"), at("2026-12-09T00:00:00-03:00")], [at("2026-12-08T00:00:00-03:00"), at("2026-12-09T00:00:00-03:00")]]);
    expect(c.blocked).toEqual([[at("2026-12-08T00:00:00-03:00"), at("2026-12-09T00:00:00-03:00")]]);
  });

  it("no devuelve los días sin atención: si no queda nada, sigue buscando hacia adelante", () => {
    const mock = { ok: true, turnos: [mininni("2026-12-07T12:00:00-03:00"), mininni("2026-12-08T11:00:00-03:00")], buscado: { desde: "5/12", hasta: "8/12" } };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, guerra, new Map()) as Out;
    expect(r.turnos.map((t) => t.inicio)).toEqual([new Date("2026-12-09T12:00:00-03:00").toISOString(), new Date("2026-12-10T11:00:00-03:00").toISOString()]);
    expect(r.turnos.map((t) => t.cuando)).toEqual(["miércoles 9/12 a las 12:00", "jueves 10/12 a las 11:00"]);
    expect(r.turnos.every((t) => t.profesional === "Dr. Mariano O. Mininni")).toBe(true);
    // Dice hasta dónde buscó de verdad.
    expect(r.buscado).toEqual({ desde: "5/12", hasta: "10/12" });
  });

  it("si quedan horarios que se pueden dar, devuelve solo esos (fuera de su horario o en un día sin atención, no)", () => {
    const mock = { ok: true, turnos: [mininni("2026-12-07T12:00:00-03:00"), mininni("2026-12-09T15:00:00-03:00"), coldeira("2026-12-08T15:00:00-03:00"), mininni("2026-12-10T11:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, guerra, new Map()) as Out;
    expect(r.turnos.map((t) => t.inicio)).toEqual(["2026-12-10T11:00:00-03:00"]);
  });

  it("con la duración de la prestación, el turno tiene que terminar dentro del horario", () => {
    const mock = { ok: true, duracion_min: 60, turnos: [mininni("2026-12-09T12:30:00-03:00"), mininni("2026-12-10T12:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, guerra, new Map()) as Out;
    expect(r.turnos.map((t) => t.inicio)).toEqual(["2026-12-10T12:00:00-03:00"]);
  });

  it("a una hora en que no atiende, busca la más parecida de su horario de ese día", () => {
    const r = applyServerRules("consultar_disponibilidad", {}, { ok: true, turnos: [mininni("2026-12-09T18:00:00-03:00")] }, guerra, new Map()) as Out;
    expect(r.turnos.map((t) => t.cuando)).toEqual(["miércoles 9/12 a las 12:30"]);
    const early = applyServerRules("consultar_disponibilidad", {}, { ok: true, turnos: [mininni("2026-12-10T07:00:00-03:00")] }, guerra, new Map()) as Out;
    expect(early.turnos.map((t) => t.cuando)).toEqual(["jueves 10/12 a las 09:00"]);
  });

  it("los turnos_cercanos tampoco caen en días sin atención", () => {
    const mock = { ok: true, turnos: [], turnos_cercanos: [mininni("2026-12-07T12:00:00-03:00"), mininni("2026-12-10T12:30:00-03:00")], mensaje: "Con lo que pidió no hay…" };
    const r = applyServerRules("consultar_disponibilidad", { desde_hora: "17:00" }, mock, guerra, new Map()) as Out;
    expect(r.turnos_cercanos!.map((t) => t.inicio)).toEqual(["2026-12-10T12:30:00-03:00"]);
    expect(r.mensaje).toBe("Con lo que pidió no hay…");
    // Todos en días sin atención: los siguientes que se pueden dar.
    const all = applyServerRules("consultar_disponibilidad", { desde_hora: "17:00" }, { ...mock, turnos_cercanos: [mininni("2026-12-08T12:30:00-03:00")] }, guerra, new Map()) as Out;
    expect(all.turnos_cercanos!.map((t) => t.inicio)).toEqual([new Date("2026-12-09T12:30:00-03:00").toISOString()]);
  });

  it("lo pedido por el paciente se aplica sobre lo que se puede dar: después de las 17, lo más cercano en un día que atiende", () => {
    const mock = { ok: true, turnos: [mininni("2026-12-07T12:00:00-03:00"), mininni("2026-12-08T11:00:00-03:00")] };
    const r = applyServerRules("consultar_disponibilidad", { desde_hora: "17:00" }, mock, guerra, new Map()) as Out;
    expect(r.turnos).toEqual([]);
    expect(r.turnos_cercanos!.map((t) => t.inicio)).toEqual([new Date("2026-12-09T12:00:00-03:00").toISOString(), new Date("2026-12-10T11:00:00-03:00").toISOString()]);
    expect(r.mensaje).toContain("turnos_cercanos");
  });

  it("si en 60 días no hay ningún día que se pueda dar, dice que no hay en vez de ofrecer uno bloqueado", () => {
    const away = { ...guerra, professionals: guerra.professionals.map((p) => ({ ...p, blocked: [[NOW_SAT, NOW_SAT + 90 * 86400_000] as [number, number]] })) };
    const mock = { ok: true, turnos: [mininni("2026-12-07T12:00:00-03:00")], mensaje: "Ofrecé hasta 3 opciones al paciente." };
    const r = applyServerRules("consultar_disponibilidad", {}, mock, away, new Map()) as Out;
    expect(r.turnos).toEqual([]);
    expect(r.mensaje).toContain("En las fechas buscadas no hay turnos libres");
  });

  it("deja igual la respuesta que ya se puede dar", () => {
    const mock = { ok: true, turnos: [mininni("2026-12-09T11:00:00-03:00"), coldeira("2026-12-09T15:00:00-03:00")] };
    expect(applyServerRules("consultar_disponibilidad", {}, mock, guerra, new Map())).toBe(mock);
  });
});
