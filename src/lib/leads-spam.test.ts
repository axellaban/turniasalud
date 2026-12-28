import { describe, expect, it } from "vitest";
import { hasBrokenText, impersonatesBrand, looksLikeSpamLead } from "./leads-spam";

describe("looksLikeSpamLead", () => {
  it("descarta los avisos falsos de dominios con nuestra marca", () => {
    expect(looksLikeSpamLead({ email: "domains@search-turniasalud.app", nombre: "Domain Service" })).toBe(true);
    expect(looksLikeSpamLead({ email: "info@turniasalud-seo.com" })).toBe(true);
    expect(looksLikeSpamLead({ email: "seo@agencia.com" })).toBe(true);
    expect(looksLikeSpamLead({ web: "https://search-turniasalud.app/" })).toBe(true);
    expect(looksLikeSpamLead({ email: "ana@gmail.com", mensaje: "Your domain registration expires soon" })).toBe(true);
  });
  it("descarta las ofertas de SEO y de aparecer en buscadores que llegaron desde casillas comunes", () => {
    expect(looksLikeSpamLead({ email: "rose@gmail.com", mensaje: "strengthen their online presence through effective SEO strategies" })).toBe(true);
    expect(looksLikeSpamLead({ email: "rose@gmail.com", mensaje: "Add your site in Google's Search Index" })).toBe(true);
    expect(looksLikeSpamLead({ email: "ana@gmail.com", mensaje: "Los pacientes nos buscan en Google y no llegamos a contestar" })).toBe(false);
  });
  it("reconoce el texto mal codificado de los bots", () => {
    expect(hasBrokenText(["Cl\uFFFDnica médica"])).toBe(true);
    expect(hasBrokenText(["Clínica médica", undefined, "Más de 50"])).toBe(false);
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
