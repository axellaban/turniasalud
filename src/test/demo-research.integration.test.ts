import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// La demo de una clínica estética se investiga y se arma sola cuando responde con interés: lee su web y su
// agenda de AgendaPro y completa «Datos para la demo» (src/lib/demo/research.ts). Web y AgendaPro simulados.

const mocks = vi.hoisted(() => ({ after: [] as Array<() => unknown>, scraped: [] as string[] }));
vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => {}) }));
vi.mock("@/lib/analytics-server", () => ({ captureLater: () => {} }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => mocks.after.push(fn),
}));
vi.mock("@/lib/demo/scraper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/demo/scraper")>()),
  scrapeSite: async (url: string) => {
    mocks.scraped.push(url);
    return {
      url,
      pages: [{ url, title: "Clínica Lumen", text: "Medicina estética. Lunes a viernes de 14 a 20." }],
      text: "Medicina estética. Lunes a viernes de 14 a 20.",
      links: ["https://instagram.com/lumen", "https://lumen.site.agendapro.com/ar/sucursal/111222"],
    };
  },
}));
vi.mock("@/lib/demo/profile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/demo/profile")>()),
  buildProfile: async () => ({
    nombre: "Lumen",
    especialidad: "Medicina estética",
    descripcion: "",
    direccion: "Cabildo 100, CABA",
    telefono: null,
    horario_texto: null,
    horarios: [1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "14:00", hasta: "20:00" })),
    coberturas: [],
    profesionales: [{ nombre: "Dra. Lucía Prueba", especialidad: "Medicina estética", dias: [], bio: null }],
    prestaciones: [],
    preguntas_frecuentes: "",
    politicas: null,
  }),
}));

const CATALOG = {
  categories: [{ category: "Faciales", services: [
    { name: "Botox - Full Face", price: 700000, show_price: true, duration: 30 },
    { name: "Labios", price: 300000, show_price: true, duration: 45 },
  ] }],
};

const base = testDatabaseUrl();

describe.runIf(base)("la demo de estética se arma sola cuando responden", () => {
  let sql: typeof import("@/lib/db").sql;
  let outreach: typeof import("@/lib/sales/outreach");
  const runAfter = async () => {
    for (const fn of mocks.after.splice(0)) await fn();
  };
  const id = async (code: string) => (await sql<Array<{ id: string }>>`select id from sales_outreach where code = ${code}`)[0].id;

  beforeAll(async () => {
    const url = await scratchDatabase(base!, "turnia_test_demo_research");
    await resetTestDatabase(url);
    for (const [key, value] of Object.entries({ DATABASE_URL: url, SESSION_SECRET: "test-session", AGENT_TOOLS_SECRET: "test-tools", APP_URL: "https://turnia.example" })) vi.stubEnv(key, value);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u.startsWith("https://ap-api.agendapro.com/") && u.includes("location_id=111222") && u.includes("web_address=lumen")) return Response.json(CATALOG);
      throw new Error(`Sin simular: ${u}`);
    });
    ({ sql } = await import("@/lib/db"));
    outreach = await import("@/lib/sales/outreach");
    await sql`insert into sales_outreach (code, name, business_name, vertical, specialty, website, status) values
      ('lumen-a1b', 'Clínica Lumen', 'Clínica Lumen', 'estetica', 'Medicina estética', 'https://lumen.example', 'contactado'),
      ('sinweb-c2d', 'Estética Sin Web', 'Estética Sin Web', 'estetica', '', null, 'contactado'),
      ('cargada-e3f', 'Estética Cargada', 'Estética Cargada', 'estetica', 'Botox', 'https://cargada.example', 'contactado'),
      ('dentista-g4h', 'Dr. Muela', 'Consultorio Muela', 'odontologia', 'Ortodoncia', 'https://muela.example', 'contactado')`;
    await sql`update sales_outreach set demo_info = 'Botox: lo que cargó Axel' where code = 'cargada-e3f'`;
  }, 60000);

  afterAll(async () => {
    await (await import("@/lib/db")).closeDb();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("al pasar a «Respondió», investiga su web y su AgendaPro y completa la demo", async () => {
    const lumen = await id("lumen-a1b");
    await outreach.setOutreachStatus(lumen, "respondio", "le interesa");
    await runAfter();
    const [row] = await sql`select demo_info, specialty, demo_research_status, demo_research_note from sales_outreach where id = ${lumen}`;
    expect(row.demo_research_status).toBe("lista");
    expect(row.demo_info.split("\n")).toEqual([
      "Botox - Full Face (30 min): $700.000",
      "Labios (45 min): $300.000",
      "Horario: lunes a viernes de 14 a 20 h.",
      "Equipo: Dra. Lucía Prueba.",
      "Dirección: Cabildo 100, CABA.",
      "Turnos online: https://lumen.site.agendapro.com/ar/sucursal/111222",
    ]);
    // «Medicina estética» no dice qué hace: pasan a ser sus tratamientos (arman los turnos de la demo).
    expect(row.specialty).toBe("Botox - Full Face, Labios");
    expect(row.demo_research_note).toContain("2 tratamientos (2 con precio), horario, de su web y su agenda de AgendaPro");
    const events = await outreach.outreachEvents(lumen);
    expect(events.some((e) => e.kind === "nota" && e.detail.startsWith("Demo armada sola:"))).toBe(true);
    // La demo usa esos datos: la agenda de prueba atiende en su horario.
    const { manualProfile } = await import("@/lib/demo/profile");
    const { outreachDemoProfile } = await import("@/lib/demo/outreach-profile");
    const p = (await outreach.getOutreach(lumen))!;
    expect(manualProfile(outreachDemoProfile(p), p.demo_info).horarios).toHaveLength(5);
  });

  it("no pisa lo que ya se cargó, avisa si no hay de dónde sacar datos y no toca a los odontólogos", async () => {
    mocks.scraped.length = 0;
    await outreach.setOutreachStatus(await id("cargada-e3f"), "respondio");
    await outreach.setOutreachStatus(await id("sinweb-c2d"), "respondio");
    await outreach.setOutreachStatus(await id("dentista-g4h"), "respondio");
    await runAfter();
    const rows = await sql`select code, demo_info, demo_research_status, demo_research_note from sales_outreach where code in ('cargada-e3f', 'sinweb-c2d', 'dentista-g4h') order by code`;
    expect(rows[0]).toMatchObject({ code: "cargada-e3f", demo_info: "Botox: lo que cargó Axel", demo_research_status: null });
    expect(rows[1]).toMatchObject({ code: "dentista-g4h", demo_info: "", demo_research_status: null });
    expect(rows[2]).toMatchObject({ code: "sinweb-c2d", demo_info: "", demo_research_status: "sin_datos" });
    expect(rows[2].demo_research_note).toContain("Pedile 3 o 4 precios");
    expect(mocks.scraped).toEqual([]);
  });

  it("«Investigar y armar la demo» la rehace aunque ya tenga datos", async () => {
    const { researchOutreachDemo } = await import("@/lib/demo/research");
    const cargada = await id("cargada-e3f");
    expect(await researchOutreachDemo(cargada, { force: true })).toMatchObject({ status: "lista" });
    const [row] = await sql`select demo_info from sales_outreach where id = ${cargada}`;
    expect(row.demo_info).toContain("Botox - Full Face (30 min): $700.000");
  });
});
