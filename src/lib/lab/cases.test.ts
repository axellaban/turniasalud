import { describe, expect, it } from "vitest";
import { TOOL_TECHNICAL_ERROR } from "../agent/tool-messages";
import { referenceCases } from "./cases";

describe("casos de referencia del laboratorio", () => {
  it("una herramienta que falla responde lo mismo que el servidor (mejora 3a2a9a9d)", () => {
    const errors = referenceCases().flatMap((c) =>
      Object.entries(c.mocks).flatMap(([tool, mock]) => {
        const r = mock as { ok?: boolean; error?: string };
        return r && r.ok === false && typeof r.error === "string" && r.error.startsWith("Hubo un problema técnico") ? [{ caso: c.id, tool, error: r.error }] : [];
      }),
    );
    expect(errors.map((e) => `${e.caso}:${e.tool}`)).toEqual([
      "confirmar-falla-herramienta:ver_turnos_paciente",
      "confirmar-falla-herramienta:buscar_paciente",
      "agenda-no-responde:consultar_disponibilidad",
    ]);
    for (const e of errors) expect(e.error).toBe(TOOL_TECHNICAL_ERROR);
  });
});
