import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// Prospección por rubro (02/12/2026): odontólogos y clínicas estéticas con su cola, sus números, sus
// metas y sus mensajes; la ficha y la demo de una clínica estética, con los datos cargados a pedido.

const mocks = vi.hoisted(() => ({ session: undefined as string | undefined, after: [] as Array<() => unknown> }));
vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => {}) }));
vi.mock("@/lib/analytics-server", () => ({ captureLater: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "turnia_session" && mocks.session ? { value: mocks.session } : undefined), set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
  usePathname: () => "/panel/prospeccion",
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => mocks.after.push(fn),
}));

const base = testDatabaseUrl();
const form = (data: Record<string, string>) => {
  const out = new FormData();
  for (const [key, value] of Object.entries(data)) out.set(key, value);
  return out;
};

const DENTISTAS = [
  "codigo,nombre,tratamiento,consultorio,zona,especialidad,telefono,tipo_telefono,prioridad",
  "moreta-ab3,Myriam Moreta,Dra.,Consultorio Odontológico Moreta,Mar del Plata,Ortodoncia,+5492236602433,movil,1",
].join("\n");
const CLINICAS = [
  "codigo,nombre,consultorio,zona,especialidad,telefono,tipo telefono,prioridad,senales",
  "alma-x2y,Alma Estética Buenos Aires,Alma Estética Buenos Aires | Botox · Láser,CABA,Medicina estética,+5491150000001,celular del consultorio,1,Google Ads activo",
  "piel-k3m,Centro Piel y Estética,Centro Piel y Estética,CABA,Botox y depilación láser,+5491150000002,celular del consultorio,2,píxel de Meta",
].join("\n");

describe.runIf(base)("prospección por rubro", () => {
  let sql: typeof import("@/lib/db").sql;
  let outreach: typeof import("@/lib/sales/outreach");
  let actions: typeof import("@/app/panel/(app)/prospeccion/actions");
  const id = async (code: string) => (await sql<Array<{ id: string }>>`select id from sales_outreach where code = ${code}`)[0].id;
  const runAfter = async () => {
    for (const fn of mocks.after.splice(0)) await fn();
  };

  beforeAll(async () => {
    const url = await scratchDatabase(base!, "turnia_test_outreach_rubros");
    await resetTestDatabase(url);
    for (const [key, value] of Object.entries({ DATABASE_URL: url, SESSION_SECRET: "test-session", AGENT_TOOLS_SECRET: "test-tools", ELEVENLABS_API_KEY: "fake", APP_URL: "https://turnia.example" })) vi.stubEnv(key, value);
    ({ sql } = await import("@/lib/db"));
    outreach = await import("@/lib/sales/outreach");
    actions = await import("@/app/panel/(app)/prospeccion/actions");
    mocks.session = (await import("@/lib/session")).createSessionToken();
  }, 60000);

  afterAll(async () => {
    await (await import("@/lib/db")).closeDb();
    vi.unstubAllEnvs();
  });

  it("importa cada lista en su rubro y no mezcla colas, números ni zonas", async () => {
    expect(await actions.importOutreachAction(undefined, form({ text: DENTISTAS }))).toMatchObject({ ok: true, created: 1 });
    expect(await actions.importOutreachAction(undefined, form({ text: CLINICAS, rubro: "estetica" }))).toMatchObject({ ok: true, created: 2 });
    const rubros = await sql`select code, vertical from sales_outreach order by code`;
    expect(rubros).toEqual([
      { code: "alma-x2y", vertical: "estetica" },
      { code: "moreta-ab3", vertical: "odontologia" },
      { code: "piel-k3m", vertical: "estetica" },
    ]);
    // Reimportar a un odontólogo con el rubro de estética elegido no le cambia el rubro.
    await actions.importOutreachAction(undefined, form({ text: DENTISTAS, rubro: "estetica" }));
    expect((await sql`select vertical from sales_outreach where code = 'moreta-ab3'`)[0].vertical).toBe("odontologia");

    expect(await outreach.outreachVerticalCounts()).toEqual({ odontologia: 1, estetica: 2 });
    expect((await outreach.outreachStats()).total).toBe(1);
    expect((await outreach.outreachStats("estetica")).total).toBe(2);
    expect((await outreach.outreachQueue({}, 50)).fresh.map((p) => p.code)).toEqual(["moreta-ab3"]);
    expect((await outreach.outreachQueue({ vertical: "estetica" }, 50)).fresh.map((p) => p.code)).toEqual(["alma-x2y", "piel-k3m"]);
    expect((await outreach.listOutreach({ view: "todos", vertical: "estetica" })).total).toBe(2);
    expect(await outreach.outreachZones("estetica")).toEqual([{ zone: "CABA", count: 2 }]);
    // Follow-up (y la cola de Chapa Labs) sigue siendo la de odontólogos.
    const { rows } = await import("@/lib/sales/followup");
    expect((await rows()).map((r) => r.code)).toEqual(["moreta-ab3"]);
  });

  it("cada rubro tiene sus mensajes y sus metas", async () => {
    expect(await outreach.outreachSettings("estetica")).toMatchObject({ daily_goal: 20, weekly_goal: 100 });
    expect(await actions.saveTemplatesAction(undefined, form({ rubro: "estetica", daily_goal: "15", weekly_goal: "75", whatsapp_abridor: "Hola! ¿Es {consultorio}?" }))).toMatchObject({ ok: true });
    const estetica = await outreach.outreachSettings("estetica");
    expect(estetica).toMatchObject({ daily_goal: 15, weekly_goal: 75 });
    expect(estetica.templates.whatsapp_abridor).toBe("Hola! ¿Es {consultorio}?");
    // Los de odontología no cambian.
    const odontologia = await outreach.outreachSettings();
    expect(odontologia).toMatchObject({ daily_goal: 50, weekly_goal: 250 });
    expect(odontologia.templates.whatsapp_abridor).toBe("Buenas! Hablo con la recepción de {destinatario}?");
    const [stored] = await sql`select outreach_templates, outreach_by_vertical from sales_settings where id = 1`;
    expect(stored.outreach_templates).toEqual({});
    expect(stored.outreach_by_vertical.estetica).toEqual({ templates: { whatsapp_abridor: "Hola! ¿Es {consultorio}?" }, daily_goal: 15, weekly_goal: 75 });
    await actions.saveTemplatesAction(undefined, form({ rubro: "estetica", daily_goal: "20", weekly_goal: "100" }));
  });

  it("el panel separa los rubros y la ficha pide los datos para la demo antes del link", async () => {
    const page = (await import("@/app/panel/(app)/prospeccion/page")).default;
    const dentistas = renderToStaticMarkup(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
    expect(dentistas).toContain('data-rubro="estetica"');
    expect(dentistas).toContain("Myriam Moreta");
    expect(dentistas).not.toContain("Alma Estética");
    const clinicas = renderToStaticMarkup(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({ rubro: "estetica" }) }));
    expect(clinicas).toContain("La demo va a pedido");
    expect(clinicas).toContain("Alma Estética Buenos Aires");
    expect(clinicas).not.toContain("Myriam Moreta");
    // El saludo de estética, honesto y con el nombre de la clínica sin lo que suma Google Maps.
    expect(clinicas).toContain(encodeURIComponent("Hola! Soy Axel, de Turnia, no es por un turno 🙂 Una pregunta rápida para Alma Estética Buenos Aires:"));
    expect(clinicas).toContain("/panel/prospeccion/importar?rubro=estetica");

    const alma = await id("alma-x2y");
    // Saludó y respondió el Paso 2: le toca la entrega, que en estética espera los datos para la demo.
    await sql`update sales_outreach set status = 'contactado', greeted_at = now() - interval '2 hours', permission_at = now() - interval '1 hour' where id = ${alma}`;
    await sql`insert into sales_followup_audit (outreach_id, subject, actor, new_value) values (${alma}, 'reply', 'Axel', 'Dale, armala')`;
    const detail = (await import("@/app/panel/(app)/prospeccion/[id]/page")).default;
    const ficha = renderToStaticMarkup(await detail({ params: Promise.resolve({ id: alma }), searchParams: Promise.resolve({}) }));
    expect(ficha).toContain("Antes de mandar el link, cargá sus tratamientos y precios");
    expect(ficha).toContain("Datos para la demo");
    expect(ficha).toContain("Preparé a Sofi con los datos de Alma Estética Buenos Aires");

    const info = "Toxina botulínica tercio superior: $280.000\nDepilación láser axilas: $25.000";
    const edit = { id: alma, name: "Alma Estética Buenos Aires", business_name: "Alma Estética Buenos Aires | Botox · Láser", zone: "CABA", specialty: "Botox, láser", phone: "+5491150000001", phone_kind: "consultorio", priority: "1", vertical: "estetica", demo_info: info };
    expect(await actions.updateOutreachAction(undefined, form(edit))).toMatchObject({ ok: true });
    const conDatos = renderToStaticMarkup(await detail({ params: Promise.resolve({ id: alma }), searchParams: Promise.resolve({}) }));
    expect(conDatos).not.toContain("Antes de mandar el link, cargá sus tratamientos y precios");
  });

  it("su demo se arma con los tratamientos estéticos y los datos cargados a pedido", async () => {
    const pub = (await outreach.publicOutreach("alma-x2y"))!;
    expect(pub.vertical).toBe("estetica");
    const page = (await import("@/app/(personal)/p/[code]/page")).default;
    const html = renderToStaticMarkup(await page({ params: Promise.resolve({ code: "alma-x2y" }), searchParams: Promise.resolve({ vista: "panel" }) }));
    expect(html).toContain("La ficha de tu clínica");
    expect(html).toContain("Alma Estética Buenos Aires");
    expect(html).toContain("Medicina estética");
    expect(html).toContain("Aplicación de toxina botulínica");
    expect(html).toContain("Sesión de depilación láser");
    expect(html).not.toContain("Limpieza dental");
    // El mensaje para reenviar es el de estética.
    expect(await outreach.doctorsMessage(pub)).toContain("Nos prepararon esta demo gratis de Sofi con los datos de Alma Estética Buenos Aires");
    expect(await outreach.doctorsMessage(pub)).toContain("https://turnia.example/p/alma-x2y");
    const { generateMetadata } = await import("@/app/(personal)/p/[code]/page");
    expect(JSON.stringify(await generateMetadata({ params: Promise.resolve({ code: "alma-x2y" }), searchParams: Promise.resolve({}) }))).toContain("las consultas que llegan de tus anuncios");

    // Empieza la demo desde su link: la ficha de la demo suma lo que se cargó a pedido.
    await sql`update messaging_settings set active_channel = 'pausado' where id`;
    const iniciar = (await import("@/app/api/demo/iniciar/route")).POST;
    const res = await iniciar(
      new Request("https://turnia.example/api/demo/iniciar", {
        method: "POST",
        headers: { "x-real-ip": "190.1.1.10" },
        body: JSON.stringify({ nombre: "Alma Estética Buenos Aires", direccion: "CABA", especialidad: "Medicina estética", profesional: "", servicios: "Botox, láser", via: "navegador", ref: "alma-x2y" }),
      }),
    );
    expect(res.status).toBe(200);
    await runAfter();
    const [clinic] = await sql`select c.faq from demo_sessions s join clinics c on c.id = s.clinic_id where s.outreach_code = 'alma-x2y' order by s.created_at desc limit 1`;
    expect(clinic.faq).toContain("Toxina botulínica tercio superior: $280.000\nDepilación láser axilas: $25.000");
    const types = await sql`select t.name from appointment_types t join demo_sessions s on s.clinic_id = t.clinic_id where s.outreach_code = 'alma-x2y' order by t.name`;
    expect(types.map((t) => t.name)).toEqual(expect.arrayContaining(["Consulta de evaluación", "Aplicación de toxina botulínica", "Sesión de depilación láser"]));
  }, 30000);
});
