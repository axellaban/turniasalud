import { describe, expect, it } from "vitest";
import { smilePatientPatch, smileSeenOf, type TurniaPatientData } from "./smile-connect-patient-patch";
import type { ScPatient } from "./smile-connect-api";

// Qué se manda a Smile Connect cuando cambian en Turnia los datos de un paciente que ya está allá.
// Datos ficticios.

const turnia = (over: Partial<TurniaPatientData> = {}): TurniaPatientData => ({
  full_name: "Juana Ficticia", dni: "30111222", email: "juana@example.com", phone: "5492235550101", birth_date: "1990-05-20",
  sex: "femenino", address: "Calle Falsa 123", coverage: "OSDE", coverage_plan: "310", member_number: "6123456", ...over,
});
const smile = (over: Partial<ScPatient> = {}): ScPatient => ({
  patient_id: 5001, name: "Juana", surname: "Ficticia", id_number: "30111222", email: null, phone_country_code: "54", phone_number: "2235550101",
  birth_day: null, sex: null, address: null, medical_insurance_name: null, medical_insurance_plan: null, medical_insurance_number: null, ...over,
});

describe("smilePatientPatch", () => {
  it("completa lo que falta allá", () => {
    const fields = ["email", "birth_date", "sex", "address", "coverage", "coverage_plan", "member_number"];
    const { body, before, skipped } = smilePatientPatch(turnia(), fields, smile(), null);
    expect(body).toEqual({
      email: "juana@example.com", birth_day: "1990-05-20", sex: "female", address: "Calle Falsa 123",
      medical_insurance_name: "OSDE", medical_insurance_plan: "310", medical_insurance_number: "6123456",
    });
    expect(before).toMatchObject({ email: null, medical_insurance_name: null });
    expect(skipped).toEqual([]);
  });

  it("manda solo lo que cambió en Turnia", () => {
    const { body } = smilePatientPatch(turnia(), ["email"], smile(), null);
    expect(body).toEqual({ email: "juana@example.com" });
  });

  it("no pisa nombre, DNI ni nacimiento cargados allá", () => {
    const current = smile({ name: "Juana María", id_number: "30111999", birth_day: "1991-01-01" });
    const { body, skipped } = smilePatientPatch(turnia(), ["full_name", "dni", "birth_date"], current, smileSeenOf(current));
    expect(body).toEqual({});
    expect(skipped.map((s) => s.campo)).toEqual(["nombre", "DNI", "nacimiento"]);
  });

  it("reemplaza el nombre provisorio que puso Turnia cuando no lo sabía", () => {
    const { body } = smilePatientPatch(turnia({ full_name: "Juana Ficticia" }), ["full_name"], smile({ name: "Juana", surname: "Sin apellido" }), null);
    expect(body).toEqual({ name: "Juana", surname: "Ficticia" });
  });

  it("actualiza mail, celular y obra social si allá siguen como la última vez que se leyeron", () => {
    const current = smile({ email: "vieja@example.com", phone_number: "2235559999", medical_insurance_name: "Swiss Medical", medical_insurance_plan: "SMG20", medical_insurance_number: "111" });
    const { body } = smilePatientPatch(turnia({ coverage_plan: null, member_number: null }), ["email", "phone", "coverage", "coverage_plan", "member_number"], current, smileSeenOf(current));
    // Otra obra social: el plan y el afiliado viejos se borran (eran de la otra).
    expect(body).toEqual({
      email: "juana@example.com", phone_country_code: "54", phone_number: "2235550101",
      medical_insurance_name: "OSDE", medical_insurance_plan: null, medical_insurance_number: null,
    });
  });

  it("si recepción lo cambió desde la última lectura, gana Smile Connect", () => {
    const seen = smileSeenOf(smile({ email: "vieja@example.com", medical_insurance_name: "Swiss Medical" }));
    const current = smile({ email: "nueva@example.com", medical_insurance_name: "Galeno" });
    const { body, skipped } = smilePatientPatch(turnia(), ["email", "coverage"], current, seen);
    expect(body).toEqual({});
    expect(skipped.map((s) => s.campo)).toEqual(["mail", "obra social"]);
  });

  it("sin una lectura anterior, solo completa vacíos", () => {
    const current = smile({ email: "otra@example.com" });
    const { body, skipped } = smilePatientPatch(turnia(), ["email"], current, null);
    expect(body).toEqual({});
    expect(skipped).toHaveLength(1);
  });

  it("con la misma obra social, cambia solo plan y afiliado", () => {
    const current = smile({ medical_insurance_name: "osde", medical_insurance_plan: "210", medical_insurance_number: null });
    const { body } = smilePatientPatch(turnia(), ["coverage_plan", "member_number"], current, smileSeenOf(current));
    expect(body).toEqual({ medical_insurance_plan: "310", medical_insurance_number: "6123456" });
  });

  it("no manda un plan de una obra social que no es la de Smile Connect", () => {
    const current = smile({ medical_insurance_name: "Galeno" });
    const { body, skipped } = smilePatientPatch(turnia(), ["coverage_plan"], current, smileSeenOf(current));
    expect(body).toEqual({});
    expect(skipped[0].campo).toBe("obra social");
  });

  it("lo que ya está igual o lo que Smile Connect no aceptaría no se manda", () => {
    const current = smile({ email: "JUANA@example.com" });
    expect(smilePatientPatch(turnia(), ["email", "dni", "phone"], current, null).body).toEqual({});
    expect(smilePatientPatch(turnia({ email: "no-es-un-mail", phone: "+1 555 0100" }), ["email", "phone"], smile(), null).body).toEqual({});
  });

  it("si Smile Connect no devuelve un dato, no lo toca", () => {
    const current = smile();
    delete current.birth_day;
    const { body, skipped } = smilePatientPatch(turnia(), ["birth_date"], current, null);
    expect(body).toEqual({});
    expect(skipped[0].campo).toBe("nacimiento");
  });
});
