import { describe, expect, it } from "vitest";
import { demoKeywordBase, outreachDemoProfile, parseDemoKeyword } from "./outreach-profile";

describe("códigos de demo por WhatsApp", () => {
  it("usa la misma ficha estética que la demo web y un nombre corto", () => {
    const p = { vertical: "estetica" as const, business_name: "ÁUREA | Botox · Láser", name: "Aurea", title: "", address: "Calle 123", zone: "CABA", specialty: "Botox y láser" };
    expect(outreachDemoProfile(p)).toEqual({ nombre: "ÁUREA", direccion: "Calle 123, CABA", especialidad: "Medicina estética", profesional: "", servicios: "Botox y láser" });
    expect(demoKeywordBase("Clínica Áurea Estética")).toBe("aurea");
  });
  it.each(["AUREA", "DEMO AUREA", "Demo: Áurea", "Hola, quiero probar la demo AUREA", "#aurea", "codigo aurea"]) ("reconoce %s", text => {
    expect(parseDemoKeyword(text).code).toBe("aurea");
  });
  it("una consulta no cambia la clínica por mencionar una marca", () => {
    expect(parseDemoKeyword("Quiero saber el precio de botox en Aurea").code).toBeNull();
    expect(parseDemoKeyword("DEMO NO-EXISTE")).toEqual({ code: "no-existe", explicit: true });
  });
});
