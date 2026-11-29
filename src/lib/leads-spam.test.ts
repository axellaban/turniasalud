import { describe, expect, it } from "vitest";
import { impersonatesBrand, looksLikeSpamLead } from "./leads-spam";

describe("looksLikeSpamLead", () => {
  it("descarta los avisos falsos de dominios con nuestra marca", () => {
    expect(looksLikeSpamLead({ email: "domains@search-turniasalud.app", nombre: "Domain Service" })).toBe(true);
    expect(looksLikeSpamLead({ email: "info@turniasalud-seo.com" })).toBe(true);
    expect(looksLikeSpamLead({ email: "seo@agencia.com" })).toBe(true);
    expect(looksLikeSpamLead({ web: "https://search-turniasalud.app/" })).toBe(true);
    expect(looksLikeSpamLead({ email: "ana@gmail.com", mensaje: "Your domain registration expires soon" })).toBe(true);
  });
  it("deja pasar a los consultorios de verdad", () => {
    expect(looksLikeSpamLead({ email: "turnos@odontosur.com.ar", nombre: "Dra. Ana", mensaje: "Quiero que atienda el WhatsApp" })).toBe(false);
    expect(looksLikeSpamLead({ email: "admin@clinica.com", web: "https://clinica.com" })).toBe(false);
    expect(looksLikeSpamLead({ email: "axel@turniasalud.app" })).toBe(false);
    expect(looksLikeSpamLead({ mensaje: "Hacemos implantes y ortodoncia" })).toBe(false);
  });
  it("reconoce nuestros dominios", () => {
    expect(impersonatesBrand("www.turniasalud.app")).toBe(false);
    expect(impersonatesBrand("turniasalud.vercel.app")).toBe(false);
    expect(impersonatesBrand("search-turniasalud.app")).toBe(true);
  });
});
