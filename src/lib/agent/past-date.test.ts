import { describe, expect, it } from "vitest";
import { PAST_APPOINTMENT, pastAppointmentDate } from "./past-date";

describe("buscar_paciente con una fecha de turno pasada", () => {
  it("un turno de hace unos días ya pasó: no sugiere el año siguiente", () => {
    const r = pastAppointmentDate("2026-12-01", "2026-12-04");
    expect(r).toMatchObject({ encontrado: null, ya_paso: true });
    expect(r.mensaje).toContain(PAST_APPOINTMENT);
    expect(r.mensaje).not.toContain("2027");
  });

  it("también con el año anterior mal escrito, si ese día fue hace poco", () => {
    expect(pastAppointmentDate("2025-12-01", "2026-12-04")).toMatchObject({ ya_paso: true, mensaje: expect.stringContaining("2026-12-01") });
    // Fin de año: el 28/12 visto el 3/1.
    expect(pastAppointmentDate("2026-12-28", "2027-01-03")).toMatchObject({ ya_paso: true });
  });

  it("una fecha de hace meses es el año mal escrito: sugiere la próxima", () => {
    const r = pastAppointmentDate("2026-01-15", "2026-12-04");
    expect(r.ya_paso).toBeUndefined();
    expect(r.mensaje).toContain("Volvé a buscar con 2027-01-15");
    expect(pastAppointmentDate("2025-12-20", "2026-12-04").mensaje).toContain("Volvé a buscar con 2026-12-20");
    // El año anterior con el día de hoy: hoy.
    expect(pastAppointmentDate("2025-12-04", "2026-12-04").mensaje).toContain("Volvé a buscar con 2026-12-04");
  });
});
