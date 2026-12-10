import { describe, expect, it } from "vitest";
import { TOOL_TECHNICAL_ERROR, URGENT_NO_SLOTS, URGENT_TASK_CREATED, URGENT_TASK_CREATED_CLOSED, receptionOnly, receptionPhone, taskCreatedMessage, technicalErrorMessage, urgentNoSlots, withoutOutdated } from "./tool-messages";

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

// Decisión de Axel (10/12/2026): nada queda esperando una tarea que nadie mira. Con teléfono, que llame.
describe("con el teléfono del consultorio, Sofi se lo pasa al paciente", () => {
  const phone = "223 555-0100";

  it("usa el de derivaciones y, si no hay, el del consultorio", () => {
    expect(receptionPhone({ handoff_phone: "223 555-0100", phone: "223 400-0000" })).toBe("223 555-0100");
    expect(receptionPhone({ handoff_phone: " ", phone: "223 400-0000" })).toBe("223 400-0000");
    expect(receptionPhone({ handoff_phone: null, phone: null })).toBeNull();
  });

  it("urgencias y pedidos de hablar con una persona: que llame, sin prometer que lo contactan", () => {
    for (const msg of [
      taskCreatedMessage({ tipo: "urgencia", openNow: true, phone }),
      taskCreatedMessage({ tipo: "derivacion_humana", openNow: false, phone }),
      urgentNoSlots(phone),
      receptionOnly("El cambio de un turno de implante lo coordina recepción.", phone, "Creá una tarea."),
      technicalErrorMessage(phone),
    ]) {
      expect(msg).toContain(phone);
      expect(msg).toMatch(/No (le digas que lo van a contactar|crees tarea)/);
    }
    expect(taskCreatedMessage({ tipo: "derivacion_humana", openNow: false, phone })).toContain("apenas abra");
    expect(urgentNoSlots(phone)).not.toMatch(/Creá una tarea/);
  });

  it("las otras tareas y los consultorios sin teléfono siguen como antes", () => {
    expect(taskCreatedMessage({ tipo: "receta", openNow: true, phone })).toContain("a la brevedad");
    expect(taskCreatedMessage({ tipo: "urgencia", openNow: true, phone: null })).toBe(URGENT_TASK_CREATED);
    expect(urgentNoSlots(null)).toBe(URGENT_NO_SLOTS);
    expect(technicalErrorMessage(null)).toBe(TOOL_TECHNICAL_ERROR);
    expect(receptionOnly("Lo coordina recepción.", null, "Creá una tarea.")).toBe("Lo coordina recepción. Creá una tarea.");
  });
});
