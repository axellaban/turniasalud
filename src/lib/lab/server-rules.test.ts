import { describe, expect, it } from "vitest";
import { applyServerRules, rememberAppointments, slotStart, type SimMemory, type SimWorld } from "./server-rules";
import { pastAppointmentDate } from "../agent/past-date";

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

  it("cambia el texto viejo de una herramienta por el de hoy", () => {
    const old = { ok: true, turnos: [], mensaje: "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia» con prioridad «urgente» para que el equipo lo contacte hoy, y decile qué hacer mientras tanto según el protocolo de urgencias." };
    const r = applyServerRules("consultar_disponibilidad", {}, old, world, new Map()) as { mensaje: string };
    expect(r.mensaje).not.toContain("mientras tanto");
    expect(r.mensaje).toContain("no le nombres la guardia");
  });
});
