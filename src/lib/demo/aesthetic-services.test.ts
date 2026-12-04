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

describe("el horario que se carga a pedido", () => {
  it("entiende los horarios como se escriben y la demo los usa", async () => {
    const { hoursFromText } = await import("./profile");
    expect(hoursFromText("Horario: lunes a viernes de 14 a 20 h. Dirección: Olazábal 1515")).toEqual({
      horarios: [1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "14:00", hasta: "20:00" })),
      texto: "lunes a viernes de 14 a 20 h. Dirección: Olazábal 1515",
    });
    expect(hoursFromText("Atendemos lun a vie 9:30 a 19 hs, sábados de 10 a 14").horarios).toEqual([
      ...[1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "09:30", hasta: "19:00" })),
      { dia: 6, desde: "10:00", hasta: "14:00" },
    ]);
    expect(hoursFromText("Horario: martes y jueves de 15 a 21").horarios.map((h) => h.dia)).toEqual([2, 4]);
    // Como lo escriben las webs: abreviado y con coma.
    expect(hoursFromText("Horario: Lun a vie, 14 a 20 h.").horarios).toEqual([1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "14:00", hasta: "20:00" })));
    expect(hoursFromText("Botox: $280.000")).toEqual({ horarios: [], texto: null });
    const p = manualProfile({ nombre: "AUREA", direccion: null, especialidad: "Medicina estética" }, "Botox: $796.600\nHorario: lunes a viernes de 14 a 20 h");
    expect(p.horarios).toHaveLength(5);
    expect(p.horario_texto).toBe("lunes a viernes de 14 a 20 h");
    // Sin horario cargado, el de ejemplo de siempre.
    expect(manualProfile({ nombre: "X", direccion: null, especialidad: "Medicina estética" }).horario_texto).toContain("horario de ejemplo");
  });
});
