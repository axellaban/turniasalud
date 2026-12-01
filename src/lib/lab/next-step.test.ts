import { describe, expect, it } from "vitest";
import { implementationPrompt, nextStep, statusLabel } from "./next-step";

const base = { experiment_run_id: null, analysis: null };

describe("próximo paso de cada mejora", () => {
  it("una aprobada de código no dice «Aprobada»: dice que falta programarla y cómo", () => {
    expect(statusLabel({ status: "aprobada", layer: "herramienta" }).label).toBe("Falta programar");
    expect(statusLabel({ status: "aprobada", layer: "configuracion" }).label).toBe("Falta programar");
    expect(statusLabel({ status: "aprobada", layer: "prompt" }).label).toBe("Publicándose");
    expect(statusLabel({ status: "aplicada", layer: "herramienta" }).label).toBe("En Sofi");
    const step = nextStep({ ...base, status: "aprobada", layer: "herramienta" });
    expect(step.text).toMatch(/Claude Code/);
    expect(step.text).toMatch(/Ya está programada/);
  });

  it("un cambio de prompt que ya no encaja lo dice y propone rechazarlo", () => {
    const step = nextStep({ ...base, status: "pendiente", layer: "prompt" }, { patchProblem: "El texto a reemplazar ya no está en el prompt." });
    expect(step.label).toBe("Ya no encaja");
    expect(step.text).toMatch(/Rechazala/);
  });

  it("un cambio de prompt sigue el experimento: probar, evaluar, aprobar o rechazar", () => {
    expect(nextStep({ ...base, status: "pendiente", layer: "prompt" }).text).toMatch(/Probala/);
    expect(nextStep({ ...base, status: "pendiente", layer: "prompt", experiment_run_id: "x" }).text).toMatch(/Evaluar/);
    const analysis = (resultado: "gana" | "pierde" | "sin_efecto") => ({ resultado, diferencia: 0, mejoran: [], empeoran: [], no_concluyentes: [], texto: "" });
    expect(nextStep({ status: "pendiente", layer: "prompt", experiment_run_id: "x", analysis: analysis("gana") }, { experimentReady: true }).text).toMatch(/aprobala/);
    expect(nextStep({ status: "pendiente", layer: "prompt", experiment_run_id: "x", analysis: analysis("pierde") }, { experimentReady: true }).text).toMatch(/rechazala/);
  });

  it("el pedido para Claude Code trae el cambio, el porqué, la evidencia y las reglas", () => {
    const text = implementationPrompt({
      id: "abc", title: "Validar fechas", why: "Ofrece fechas pasadas.", change: { text: "Validar en el servidor." },
      evidence: [{ cita: "el lunes 30/11 a las 11", fuente: "laboratorio" }], layer: "herramienta", level: "B", dimension: "exactitud",
    }, "Consultorio X");
    for (const part of ["Validar fechas", "Ofrece fechas pasadas.", "Validar en el servidor.", "el lunes 30/11", "Consultorio X", "policy.ts", "Ya está programada"]) {
      expect(text).toContain(part);
    }
  });
});
