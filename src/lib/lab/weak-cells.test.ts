import { describe, expect, it } from "vitest";
import type { LabCase } from "./cases";
import { weakCellCases } from "./weak-cells";

const c = (id: string, intent: string, situation: string) => ({ id, intent, situation }) as unknown as LabCase;

describe("celdas flojas", () => {
  it("toma toda celda de menos de 85 y los casos que todavía no corrieron", () => {
    const cases = [c("a", "agendar", "pide_franja"), c("b", "agendar", "pide_franja"), c("d", "cancelar", "sin_agenda"), c("e", "agendar", "sin_agenda")];
    const scores = new Map([["a", 60], ["b", 95], ["d", 97]]);
    expect(weakCellCases(cases, scores).map((x) => x.id)).toEqual(["a", "b", "e"]);
  });
});
