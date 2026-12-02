import { describe, expect, it } from "vitest";
import { composeDemoInfo, findAgendaPro, hoursFromSiteText, hoursLine, parseAgendaProCatalog } from "./research-parse";

// Con la forma del catálogo público de AgendaPro (ap-api.agendapro.com/…/minisite/catalog). Los paquetes con
// nombre de paciente son inventados: en los catálogos reales aparecen así y no tienen que pasar a la demo.
const CATALOG = {
  categories: [
    {
      category: "Tratamientos Faciales",
      services: [
        { name: "Botox - Full Face", price: 796600, show_price: true, duration: 30 },
        { name: "Ojeras", price: 333400, show_price: true, duration: 45 },
        { name: "Labios", price: null, show_price: false, duration: 45 },
        { name: "Pérez, Juana María", price: 801900, show_price: true, duration: 75 },
        { name: "pack IPL x 3 Gómez Ana", price: 3, show_price: true, duration: 90 },
        { name: "Ojeras", price: 333400, show_price: true, duration: 45 },
      ],
    },
    {
      category: "Otros",
      services: [
        { name: "Membresía Personalizada López", price: 4, show_price: true, duration: 180 },
        { name: "Membresía Básica", price: 949998, show_price: true, duration: 270 },
        { name: "Facu Prueba", price: 3, show_price: true, duration: 120 },
        { name: "Consulta Medicina Estética", price: 65000, show_price: true, duration: 60 },
      ],
    },
  ],
};

describe("la investigación de la demo", () => {
  it("encuentra su agenda de AgendaPro en los links de la web", () => {
    expect(findAgendaPro(["https://instagram.com/x", "https://aureaesthetics.site.agendapro.com/ar/sucursal/534877"])).toEqual({
      webAddress: "aureaesthetics",
      country: "ar",
      locationId: "534877",
    });
    expect(findAgendaPro(["https://agendapro.com/site/ar/dermaskin/82609"])).toEqual({ webAddress: "dermaskin", country: "ar", locationId: "82609" });
    // Los links cortos no traen la sucursal.
    expect(findAgendaPro(["https://link.agendapro.com/ar/antheiaspa/ea1e8088", null])).toBeNull();
  });

  it("lee el catálogo sin paquetes de pacientes, membresías ni precios de relleno", () => {
    const services = parseAgendaProCatalog(CATALOG);
    expect(services.map((s) => s.name)).toEqual(["Botox - Full Face", "Ojeras", "Labios", "Consulta Medicina Estética"]);
    expect(services[0]).toEqual({ category: "Tratamientos Faciales", name: "Botox - Full Face", price: 796600, duration: 30 });
    expect(services[2].price).toBeNull();
    expect(parseAgendaProCatalog(null)).toEqual([]);
  });

  it("escribe el horario como lo diría una persona", () => {
    const week = [1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "14:00", hasta: "20:00" }));
    expect(hoursLine(week)).toBe("lunes a viernes de 14 a 20 h");
    expect(hoursLine([...week, { dia: 6, desde: "10:00", hasta: "13:30" }])).toBe("lunes a viernes de 14 a 20 h, sábados de 10 a 13:30 h");
    expect(hoursLine([])).toBeNull();
  });

  it("saca el horario del texto de la web cuando la ficha no lo trae", () => {
    expect(hoursFromSiteText("Olazábal 1515\nLun a vie, 14 a 20 h\nReservas")).toBe("Lun a vie, 14 a 20 h");
    expect(hoursFromSiteText("Horario de atención: lunes a viernes de 9:30 a 19 hs.")).toBe("lunes a viernes de 9:30 a 19 hs");
    expect(hoursFromSiteText("Botox $1000")).toBeNull();
  });

  it("arma «Datos para la demo»: lo que más se pregunta primero, el horario que usa la agenda y los tratamientos", () => {
    const profile = {
      nombre: "AUREA",
      especialidad: "Medicina estética",
      descripcion: "Medicina estética con criterio médico.",
      direccion: "Av. Olazábal 1515",
      telefono: null,
      horario_texto: null,
      horarios: [1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "14:00", hasta: "20:00" })),
      coberturas: [],
      profesionales: [{ nombre: "Dra. Eugenia Montanelli", especialidad: "Medicina estética", dias: [], bio: null }],
      prestaciones: [],
      preguntas_frecuentes: "",
      politicas: null,
    };
    const out = composeDemoInfo({ catalog: parseAgendaProCatalog(CATALOG), profile, agendaUrl: "https://aureaesthetics.site.agendapro.com/ar/sucursal/534877" });
    // Primero la consulta y la toxina; los que no tienen precio, al final.
    expect(out.info.split("\n")).toEqual([
      "Consulta Medicina Estética (60 min): $65.000",
      "Botox - Full Face (30 min): $796.600",
      "Ojeras (45 min): $333.400",
      "Labios (45 min): el valor se confirma en la consulta",
      "Horario: lunes a viernes de 14 a 20 h.",
      "Equipo: Dra. Eugenia Montanelli.",
      "Dirección: Av. Olazábal 1515.",
      "Sobre la clínica: Medicina estética con criterio médico.",
      "Turnos online: https://aureaesthetics.site.agendapro.com/ar/sucursal/534877",
    ]);
    expect(out).toMatchObject({ treatments: 4, priced: 3, specialty: "Consulta Medicina Estética, Botox - Full Face, Ojeras, Labios" });
    // Sin horario en la ficha, el de la web.
    const sinFicha = composeDemoInfo({ catalog: parseAgendaProCatalog(CATALOG), profile: null, agendaUrl: null, siteText: "Lun a vie, 14 a 20 h" });
    expect(sinFicha.info).toContain("Horario: Lun a vie, 14 a 20 h.");
    // Sin catálogo, salen de la web; sin nada, no se inventa.
    expect(composeDemoInfo({ catalog: [], profile: null, agendaUrl: null })).toEqual({ info: "", specialty: null, treatments: 0, priced: 0 });
  });
});
