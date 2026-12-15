import { describe, expect, it } from "vitest";
import { smileNewPatientBody } from "./smile-connect-push";

const patient = {
  full_name: "Lucía Prueba", phone: "5491100002222", dni: "30123456", email: null,
  birth_date: null, sex: null, address: null,
  coverage: "Cobertura de Prueba", coverage_plan: "Plan Demo", member_number: "0004321",
};

describe("obra social de la ficha nueva en Smile Connect", () => {
  it("conserva la cobertura real y la credencial aunque el turno se atienda como Particular", () => {
    expect(smileNewPatientBody(patient, "Particular", 334)).toMatchObject({
      medical_insurance_name: "Cobertura de Prueba",
      medical_insurance_plan: "Plan Demo", medical_insurance_number: "0004321",
    });
  });

  it("no mezcla la obra social de la ficha con la modalidad o cobertura de un turno", () => {
    expect(smileNewPatientBody(patient, "Otra cobertura", 334)).toMatchObject({
      medical_insurance_name: "Cobertura de Prueba",
      medical_insurance_plan: "Plan Demo", medical_insurance_number: "0004321",
    });
  });

  it("usa la cobertura del turno solo si no fue informada en la ficha", () => {
    expect(smileNewPatientBody({ ...patient, coverage: null }, "Particular", 334))
      .toMatchObject({ medical_insurance_name: "Particular" });
    expect(smileNewPatientBody({ ...patient, coverage: null }, "Otra cobertura", 334))
      .not.toHaveProperty("medical_insurance_number");
  });
});
