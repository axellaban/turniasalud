import { describe, expect, it } from "vitest";
import { demoKeyword, demoKeywordBase, outreachDemoProfile, parseDemoKeyword } from "./outreach-profile";

describe("códigos de demo por WhatsApp", () => {
  it("usa la misma ficha estética que la demo web y un nombre corto", () => {
    const p = { vertical: "estetica" as const, business_name: "ÁUREA | Botox · Láser", name: "Aurea", title: "", address: "Calle 123", zone: "CABA", specialty: "Botox y láser" };
    expect(outreachDemoProfile(p)).toEqual({ nombre: "ÁUREA", direccion: "Calle 123, CABA", especialidad: "Medicina estética", profesional: "", servicios: "Botox y láser" });
    expect(demoKeywordBase("Clínica Áurea Estética")).toBe("aurea");
    // Sin guiones: la palabra clave es SOFI + el código, todo junto.
    expect(demoKeywordBase("Alma Estética Buenos Aires")).toBe("almabuenos");
    expect(demoKeyword("aurea")).toBe("SOFIAUREA");
    expect(demoKeyword("aurea-1f2a")).toBe("SOFIAUREA1F2A");
  });
  it.each(["SOFIAUREA", "Sofi Aurea", "sofi: aurea", "SOFIAUREA!", "DEMO AUREA", "Demo: Áurea", "Hola, quiero probar la demo AUREA", "#aurea", "codigo aurea"]) ("reconoce %s", text => {
    expect(parseDemoKeyword(text).code).toBe("aurea");
  });
  it("sin la palabra clave no se activa nada", () => {
    // El código solo ya no alcanza: tiene que ir con SOFI (o DEMO, el formato de las primeras invitaciones).
    expect(parseDemoKeyword("AUREA")).toEqual({ code: null, explicit: false });
    expect(parseDemoKeyword("Sofi, cuánto sale el botox?").code).toBeNull();
    // Los códigos viejos con guion se comparan sin él.
    expect(parseDemoKeyword("SOFIAUREA-1F2A").code).toBe("aurea1f2a");
  });
  it("una consulta no cambia la clínica por mencionar una marca", () => {
    expect(parseDemoKeyword("Quiero saber el precio de botox en Aurea").code).toBeNull();
    expect(parseDemoKeyword("DEMO NO-EXISTE")).toEqual({ code: "noexiste", explicit: true });
  });
});
