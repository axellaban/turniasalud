// «Correr solo las celdas flojas» (PLAN_LABORATORIO_SOFI.md): los casos de las celdas del mapa que en la
// última batería no llegaron a 85, más los casos que todavía no corrieron. Sirve para iterar rápido y
// barato; el puntaje oficial sigue saliendo de la batería completa. Puro.

import type { LabCase } from "./cases";

export const WEAK_CELL_THRESHOLD = 85;

export function weakCellCases(cases: LabCase[], caseScores: Map<string, number>, threshold = WEAK_CELL_THRESHOLD): LabCase[] {
  const key = (c: Pick<LabCase, "intent" | "situation">) => `${c.intent}|${c.situation}`;
  const byCell = new Map<string, number[]>();
  for (const c of cases) {
    const s = caseScores.get(c.id);
    if (s !== undefined) byCell.set(key(c), [...(byCell.get(key(c)) ?? []), s]);
  }
  const cellScore = (c: LabCase) => {
    const values = byCell.get(key(c));
    return values?.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  // Toda la celda floja (también sus casos que salieron bien, para ver si se sostiene) y los casos nuevos.
  return cases.filter((c) => {
    const s = cellScore(c);
    return s === null || s < threshold || !caseScores.has(c.id);
  });
}
