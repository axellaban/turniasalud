import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ sql: {}, json: (v: unknown) => v }));

const { clinicChange, editInstructionProblem, instructionsPatchProblem } = await import("./proposals");

// Los siete pedidos de edición que quedaron pegados al final de FORMATO en Guerra–Mininni (11/12/2026).
const ORDERS = [
  "En ESTUDIOS Y ÓRDENES, agregar: «Preguntar por radiografías actuales…»",
  "- En A QUIÉN DAR EL TURNO, después de «Paciente del consultorio: control solo con el Dr. Mininni», agregar: «Si pide una profesional mujer…»",
  "En A QUIÉN DAR EL TURNO, reemplazar «Paciente del consultorio: control solo con el Dr. Mininni.» por «…»",
  "En ESTUDIOS Y ÓRDENES, agregar: «Si el pedido es solo una orden, receta o certificado, creá la tarea»",
  "En DÍAS Y HORARIOS, reemplazar «Si piden viernes…» por «…»",
  "En DATOS PARA AGENDAR, agregar: «Al pedir los datos, preguntá solo por día u horario»",
  "Reemplazar «limpieza» por «mantenimiento periodontal» en todo el texto.",
];

describe("reglas del consultorio que propone el Laboratorio", () => {
  it("rechaza los pedidos de edición", () => {
    for (const t of ORDERS) expect(editInstructionProblem(t), t).toMatch(/pedido de edición/);
  });

  it("acepta reglas escritas para Sofi", () => {
    for (const t of [
      "No le preguntes si tiene preferencia de profesional (de horario sí).",
      "- En una urgencia, pasale el teléfono de recepción.",
      "En negrita el turno y el nombre del profesional.",
      "Si pide viernes, ofrecé de lunes a jueves.",
      "Pasale el link de la aplicación de recetas a los pacientes de primera vez.",
    ]) expect(editInstructionProblem(t), t).toBeNull();
  });

  it("un reemplazo tiene que estar una sola vez en las instrucciones", () => {
    const text = "- Regla A.\n- Regla B.";
    expect(instructionsPatchProblem(text, { old_str: "Regla A.", new_str: "Regla A2." })).toBeNull();
    expect(instructionsPatchProblem(text, { old_str: "Regla C.", new_str: "x" })).toMatch(/ya no está/);
    expect(instructionsPatchProblem(text, { old_str: "Regla", new_str: "x" })).toMatch(/más de una vez/);
    expect(clinicChange(text, { reemplazar: "Regla B.", por: "Regla B2." })).toEqual({ change: { old_str: "Regla B.", new_str: "Regla B2." }, problem: null });
    expect(clinicChange(text, { texto: "Regla C." })).toEqual({ change: { text: "Regla C." }, problem: null });
    expect(clinicChange(text, { texto: "" }).problem).toMatch(/Falta/);
  });
});
