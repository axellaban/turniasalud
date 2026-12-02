import { describe, expect, it } from "vitest";
import { aestheticChatSuggestions, aestheticDemoServices, aestheticExample, aestheticPhrase, aestheticServices } from "./aesthetic-services";
import { manualProfile } from "./profile";

describe("tratamientos de una clínica estética", () => {
  it("reconoce los tratamientos de la especialidad o de la web, en el orden en que se consultan", () => {
    expect(aestheticServices("Depilación láser, Botox y ácido hialurónico").map((s) => s.key)).toEqual(["toxina", "hialuronico", "laser"]);
    expect(aestheticServices("Criolipólisis y HIFU").map((s) => s.key)).toEqual(["corporal"]);
    expect(aestheticServices("")).toEqual([]);
    // Sin tratamientos reconocidos, la demo ofrece los más pedidos.
    expect(aestheticDemoServices("Centro de estética").map((s) => s.key)).toEqual(["toxina", "hialuronico", "laser", "facial"]);
    expect(aestheticPhrase(aestheticServices("botox y láser"))).toBe("toxina botulínica y depilación láser");
  });

  it("el ejemplo es una paciente que viene del anuncio, sin precios inventados", () => {
    const ejemplo = aestheticExample(aestheticServices("botox"), "la Dra. Pérez");
    expect(ejemplo.paciente).toContain("anuncio del botox");
    expect(ejemplo.agente).toContain("con la Dra. Pérez");
    expect(ejemplo.agente).not.toMatch(/\$\s?\d/);
    // Sin profesional conocido, no nombra a nadie.
    expect(aestheticExample(aestheticServices("relleno de labios"), "").agente).not.toContain(" con ");
    expect(aestheticChatSuggestions(ejemplo.paciente)[0]).toBe(ejemplo.paciente);
  });

  it("la demo sin web arma los turnos de estética y usa los datos cargados a pedido", () => {
    const sin = manualProfile({ nombre: "Alma Estética", direccion: "Palermo, CABA", especialidad: "Medicina estética", servicios: "Botox, láser" });
    expect(sin.especialidad).toBe("Medicina estética");
    expect(sin.prestaciones.map((p) => p.nombre)).toEqual(["Consulta de evaluación", "Aplicación de toxina botulínica", "Sesión de depilación láser", "Control"]);
    expect(sin.preguntas_frecuentes).toContain("Clínica de medicina estética");
    expect(sin.preguntas_frecuentes).toContain("Precios, profesionales y obras sociales no figuran");

    const info = "Toxina botulínica tercio superior: $280.000\nDepilación láser axilas: $25.000 la sesión";
    const con = manualProfile({ nombre: "Alma Estética", direccion: null, especialidad: "Medicina estética", servicios: "Botox, láser" }, info);
    // Cada precio en su renglón, tal cual se cargó.
    expect(con.preguntas_frecuentes).toContain(`Información que dio la clínica (usarla tal cual; lo que no esté acá no se inventa):\n${info}`);
    expect(con.preguntas_frecuentes).not.toContain("Precios, profesionales y obras sociales no figuran");
    // Los odontólogos no cambian.
    expect(manualProfile({ nombre: "X", direccion: null, especialidad: "Odontología" }).prestaciones[1].nombre).toBe("Limpieza dental");
  });
});
