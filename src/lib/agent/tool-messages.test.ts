import { describe, expect, it } from "vitest";
import { TOOL_TECHNICAL_ERROR, URGENT_TASK_CREATED, URGENT_TASK_CREATED_CLOSED, taskCreatedMessage, withoutOutdated } from "./tool-messages";

describe("crear_tarea: lo que le dice la herramienta a Sofi", () => {
  it("en una urgencia no le pone en la boca la prioridad ni la palabra tarea", () => {
    for (const msg of [taskCreatedMessage({ tipo: "urgencia", openNow: true }), taskCreatedMessage({ tipo: "urgencia", openNow: false })]) {
      expect(msg).toMatch(/sin usar las palabras prioridad, urgente ni tarea/);
      expect(msg).not.toMatch(/con prioridad|tarea de urgencia creada|Tarea creada/i);
    }
    expect(taskCreatedMessage({ tipo: "urgencia", openNow: true })).toBe(URGENT_TASK_CREATED);
    expect(taskCreatedMessage({ tipo: "urgencia", openNow: false })).toBe(URGENT_TASK_CREATED_CLOSED);
  });

  it("cualquier tarea con prioridad urgente también", () => {
    expect(taskCreatedMessage({ tipo: "derivacion_humana", prioridad: "urgente", openNow: true })).toBe(URGENT_TASK_CREATED);
  });

  it("las demás tareas siguen igual", () => {
    expect(taskCreatedMessage({ tipo: "receta", prioridad: "normal", openNow: true })).toContain("a la brevedad");
    expect(taskCreatedMessage({ tipo: "receta", prioridad: "alta", openNow: false })).toContain("apenas abramos");
  });

  it("el texto viejo de los casos guardados se cambia por el de hoy", () => {
    expect(withoutOutdated("Tarea de urgencia creada para el equipo con prioridad urgente. Avisale al paciente cuándo lo contacta el consultorio."))
      .toBe(URGENT_TASK_CREATED);
    expect(withoutOutdated("Tarea creada para el equipo.")).toBe("Tarea creada para el equipo.");
  });
});

describe("una herramienta que falla por un problema técnico (mejora 3a2a9a9d)", () => {
  const OLD = "Hubo un problema técnico. Disculpate y creá una tarea de derivacion_humana con el pedido.";

  it("ofrece que recepción le escriba y crea el pedido recién con el sí", () => {
    expect(TOOL_TECHNICAL_ERROR).toBe("Hubo un problema técnico. Disculpate una vez, sin detalles, y ofrecé que recepción le escriba por este WhatsApp; con su sí, creá una tarea de derivacion_humana con el pedido.");
  });

  it("el texto viejo de los casos guardados se cambia por el de hoy", () => {
    expect(withoutOutdated(OLD)).toBe(TOOL_TECHNICAL_ERROR);
    expect(withoutOutdated(TOOL_TECHNICAL_ERROR)).toBe(TOOL_TECHNICAL_ERROR);
  });
});
