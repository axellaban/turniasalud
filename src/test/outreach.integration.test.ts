import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// Prospección a odontólogos: la lista se importa, la cola del día respeta la meta y los números
// compartidos, cada contacto programa su seguimiento, la baja vale para siempre y el link de la
// demo registra quién la abrió y quién la probó (con su nombre como profesional).

const mocks = vi.hoisted(() => ({
  session: undefined as string | undefined,
  after: [] as Array<() => unknown>,
  capture: [] as Array<{ event: string; distinctId: string; properties: Record<string, unknown>; person?: { set?: Record<string, unknown>; setOnce?: Record<string, unknown> } }>,
}));
vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => {}) }));
vi.mock("@/lib/analytics-server", () => ({
  captureLater: (event: string, distinctId: string, properties: Record<string, unknown> = {}, person?: (typeof mocks.capture)[number]["person"]) =>
    mocks.capture.push({ event, distinctId, properties, person }),
}));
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

const LIST = [
  "codigo,nombre,saludo,tratamiento,consultorio,zona,direccion,especialidad,telefono,tipo_telefono,prioridad,senales,fuente",
  "moreta-ab3,Myriam Daniela Moreta,Myriam,Dra.,Consultorio Odontológico Moreta,Mar del Plata,Av Juan José Paso 2121,Ortodoncia,+5492236602433,movil,1,celular propio,Círculo",
  "secreti-c4d,Fernando A. Secreti,Fernando,Dr.,Consultorio Odontológico Secreti,Mar del Plata,Mitre 2947,Implantes,+5492233046072,movil,2,celular del consultorio,Círculo",
  "jan-e5f,Fausto Rodrigo Jan,Fausto,,Consultorio Odontológico Jan,Mar del Plata,Mitre 2947,Odontología,+5492233046072,movil,3,mismo teléfono,Círculo",
  "pirera-g6h,Oscar Antonio Pirera,Oscar,,Consultorio Odontológico Pirera,Miramar,Calle 26 950,Odontología,+542291420128,fijo,2,,Círculo",
  "lopez-j7k,María Elvira López Sánchez,María,Dra.,Consultorio Odontológico López,Mar del Plata,Saavedra 3527,Ortodoncia,+5492236147600,movil,2,,Círculo",
  "sinc-m8n,Paula Sin Contacto,Paula,,,Mar del Plata,,Odontología,,,3,,Doctoralia",
].join("\n");

describe.runIf(base)("prospección a odontólogos", () => {
  let sql: typeof import("@/lib/db").sql;
  let outreach: typeof import("@/lib/sales/outreach");
  let actions: typeof import("@/app/panel/(app)/prospeccion/actions");
  const id = async (code: string) => (await sql<Array<{ id: string }>>`select id from sales_outreach where code = ${code}`)[0].id;
  const runAfter = async () => {
    for (const fn of mocks.after.splice(0)) await fn();
  };

  beforeAll(async () => {
    const url = await scratchDatabase(base!, "turnia_test_outreach");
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

  it("importa la lista y, al volver a importarla, solo completa lo que falta", async () => {
    expect(await actions.importOutreachAction(undefined, form({ text: "" }))).toMatchObject({ ok: false });
    expect(await actions.importOutreachAction(undefined, form({ text: LIST }))).toMatchObject({ ok: true, created: 6, updated: 0 });
    // Lo corregido en el panel no se pisa.
    await sql`update sales_outreach set greeting = 'Myri' where code = 'moreta-ab3'`;
    const again = await actions.importOutreachAction(undefined, form({ text: LIST.replace("Calle 26 950", "Calle 26 N 950") }));
    expect(again).toMatchObject({ ok: true, created: 0, updated: 6 });
    const [moreta] = await sql`select greeting, title, phone, phone_kind, priority from sales_outreach where code = 'moreta-ab3'`;
    expect(moreta).toEqual({ greeting: "Myri", title: "Dra.", phone: "+5492236602433", phone_kind: "movil", priority: 1 });
    // Sin código, se reconoce por nombre y teléfono y no se duplica.
    const sinCodigo = "nombre,telefono,tipo_telefono,zona\nMaría Elvira López Sánchez,+5492236147600,movil,Mar del Plata\nNueva Persona,223 6000000,movil,Batán";
    expect(await actions.importOutreachAction(undefined, form({ text: sinCodigo }))).toMatchObject({ created: 1, updated: 1 });
    const [nueva] = await sql<Array<{ code: string }>>`select code from sales_outreach where name = 'Nueva Persona'`;
    expect(nueva.code).toMatch(/^persona-[a-z2-9]{5}$/);
    await sql`delete from sales_outreach where name = 'Nueva Persona'`;
  });

  it("al actualizar con el archivo, lo que trae reemplaza a lo cargado; al celular del consultorio le escribe a la recepción", async () => {
    const alta = "codigo,nombre,saludo,tratamiento,consultorio,zona,telefono,tipo_telefono,prioridad,notas\narias-k2m,Rodrigo Arias,Rodrigo,Dr.,Consultorio Odontológico Arias,Mar del Plata,223 4123000,fijo,3,Del Círculo";
    await actions.importOutreachAction(undefined, form({ text: alta }));
    const web = [
      "codigo,nombre,consultorio,telefono,tipo_telefono,web,instagram,notas",
      "arias-k2m,Rodrigo Arias,AB Consultorios Odontológicos,223 562-7681,consultorio,abconsultorios.com,@ab.consultorios,Dueño de AB Consultorios (web)",
    ].join("\n");
    const read = async () =>
      (await sql`select business_name, phone, phone_kind, website, instagram, notes, greeting, priority from sales_outreach where code = 'arias-k2m'`)[0];
    // Sin marcar la casilla: completa la web y el Instagram y suma la nota; el consultorio y el teléfono quedan.
    expect(await actions.importOutreachAction(undefined, form({ text: web }))).toMatchObject({ ok: true, created: 0, updated: 1 });
    expect(await read()).toEqual({
      business_name: "Consultorio Odontológico Arias", phone: "+542234123000", phone_kind: "fijo", website: "https://abconsultorios.com/",
      instagram: "ab.consultorios", notes: "Del Círculo\nDueño de AB Consultorios (web)", greeting: "Rodrigo", priority: 3,
    });
    // Marcada: manda el archivo. Lo que no trae (saludo, prioridad) queda y la nota no se repite.
    expect(await actions.importOutreachAction(undefined, form({ text: web, actualizar: "1" }))).toMatchObject({
      ok: true, created: 0, updated: 1, message: expect.stringContaining("con los datos del archivo"),
    });
    expect(await read()).toEqual({
      business_name: "AB Consultorios Odontológicos", phone: "+5492235627681", phone_kind: "consultorio", website: "https://abconsultorios.com/",
      instagram: "ab.consultorios", notes: "Del Círculo\nDueño de AB Consultorios (web)", greeting: "Rodrigo", priority: 3,
    });
    // Todos los mensajes le hablan a la recepción: el Paso 1 la confirma y el Paso 2 nombra al Dr. Arias.
    const { rows } = await outreach.listOutreach({ view: "todos", channel: "consultorio" });
    expect(rows.map((p) => p.code)).toEqual(["arias-k2m"]);
    const detail = (await import("@/app/panel/(app)/prospeccion/[id]/page")).default;
    const ficha = renderToStaticMarkup(await detail({ params: Promise.resolve({ id: await id("arias-k2m") }), searchParams: Promise.resolve({}) }));
    expect(ficha).toContain("Buenas! Hablo con la recepción del Dr. Arias?");
    await actions.touchAction(form({ id: await id("arias-k2m"), channel: "whatsapp" }));
    const despues = renderToStaticMarkup(await detail({ params: Promise.resolve({ id: await id("arias-k2m") }), searchParams: Promise.resolve({}) }));
    expect(despues).toContain("una ayudante virtual cargada con los datos del Dr. Arias.");
    expect(ficha).toContain('<option value="consultorio" selected="">Celular del consultorio</option>');
    await sql`delete from sales_outreach where code = 'arias-k2m'`;
  });

  it("la cola de hoy va por prioridad, respeta la meta y no repite un número compartido", async () => {
    const { fresh } = await outreach.outreachQueue({}, 50);
    // Sin contacto no entra, el fijo (Pirera) tampoco: no tiene WhatsApp. Los demás, por prioridad.
    // Secreti y Jan comparten número: entra solo Secreti, que tiene mejor prioridad.
    expect(fresh.map((p) => p.code)).toEqual(["moreta-ab3", "secreti-c4d", "lopez-j7k"]);
    const todos = await outreach.listOutreach({ view: "todos", q: "Jan" });
    expect(todos.rows.find((p) => p.code === "jan-e5f")?.shared).toEqual([{ name: "Fernando A. Secreti", touched: false }]);
    expect((await outreach.outreachQueue({}, 2)).fresh).toHaveLength(2);
    expect((await outreach.outreachQueue({ zone: "Miramar" }, 50)).fresh).toEqual([]);
    expect((await outreach.outreachStats()).pending).toBe(4);

    // Le escribimos a Secreti: Jan (mismo número) sale de la cola.
    expect(await actions.touchAction(form({ id: await id("secreti-c4d"), channel: "whatsapp" }))).toMatchObject({ ok: true });
    expect((await outreach.outreachQueue({}, 50)).fresh.map((p) => p.code)).toEqual(["moreta-ab3", "lopez-j7k"]);
  });

  it("la secuencia: el saludo y el Paso 2 sin link, la demo cuando responde (o a las 24 h) y a los tres toques se frena", async () => {
    const moreta = await id("moreta-ab3");
    const today = outreach.todayKey();
    const { addBusinessDays, nextFollowUp } = await import("@/lib/sales/outreach-messages");
    // Paso 1, el saludo: no gasta un toque y el Paso 2 toca hoy mismo (cuando responde).
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    let [row] = await sql`select status, touches, next_action_on, last_channel, greeted_at is not null as greeted from sales_outreach where id = ${moreta}`;
    expect(row).toEqual({ status: "contactado", touches: 0, next_action_on: today, last_channel: "whatsapp", greeted: true });
    // Secreti (saludado en el test anterior) también espera.
    expect(await outreach.outreachStats()).toMatchObject({ today_new: 2, week_new: 2, contacted: 2, due_followups: 2 });
    const { followups } = await outreach.outreachQueue({}, 0);
    expect(followups.map((p) => p.code)).toEqual(["moreta-ab3", "secreti-c4d"]);
    const { contactPlan } = await import("@/app/panel/(app)/prospeccion/outreach-row");
    const settings = await outreach.outreachSettings();
    const link = "https://turnia.example/p/moreta-ab3";
    const plan = async () => contactPlan((await outreach.getOutreach(moreta))!, settings.templates, link, today);
    expect((await plan()).whatsapp).toMatchObject({ key: "whatsapp_permiso", text: expect.not.stringContaining(link) });

    // Respondió el saludo: el Paso 2 pide permiso, sin link. Tampoco gasta un toque; el Seguimiento 1 toca en un día hábil.
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    [row] = await sql`select touches, next_action_on, permission_at is not null as asked from sales_outreach where id = ${moreta}`;
    expect(row).toEqual({ touches: 0, next_action_on: addBusinessDays(today, 1), asked: true });
    expect(await outreach.outreachStats()).toMatchObject({ today_new: 2, due_followups: 1 });
    // Sin respuesta, el Seguimiento 1 (todavía no: espera 24 horas). Si responde, el Paso 3 con su demo.
    expect(await plan()).toMatchObject({ early: true, whatsapp: { key: "whatsapp_sin_respuesta" } });
    await sql`insert into sales_whatsapp_chats (outreach_id, sender_phone, chat_id, sent, received, last_received_at, last_received_text, last_from_me)
              values (${moreta}, '5492235000000', '5492236602433@c.us', 3, 2, now() + interval '1 second', 'Dale, pasame', false)`;
    expect(await plan()).toMatchObject({ early: false, whatsapp: { key: "whatsapp_entrega", text: expect.stringContaining(link) } });

    // El Paso 3 es el primero de los tres mensajes.
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    [row] = await sql`select status, touches, next_action_on, last_channel from sales_outreach where id = ${moreta}`;
    expect(row).toMatchObject({ status: "contactado", touches: 1, last_channel: "whatsapp", next_action_on: nextFollowUp(today, 1) });
    expect(await outreach.outreachStats()).toMatchObject({ today_new: 2, week_new: 2, contacted: 2, due_followups: 1 });
    await sql`delete from sales_whatsapp_chats where outreach_id = ${moreta}`;

    // Llega el día del Seguimiento 2: aparece en la cola y se le manda; después, el 3 (dos mensajes).
    await sql`update sales_outreach set next_action_on = ${today} where id = ${moreta}`;
    expect((await outreach.outreachQueue({}, 0)).followups.map((p) => p.code)).toEqual(["moreta-ab3", "secreti-c4d"]);
    expect((await plan()).whatsapp).toMatchObject({ key: "whatsapp_seguimiento" });
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    [row] = await sql`select touches, next_action_on from sales_outreach where id = ${moreta}`;
    expect(row).toEqual({ touches: 2, next_action_on: nextFollowUp(today, 2) });
    expect((await plan()).whatsapp).toMatchObject({ key: "whatsapp_reenviable", parts: [expect.stringMatching(/^Buenas! Para no robarte/), expect.stringMatching(/^Hola Doc!/)] });
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    [row] = await sql`select touches, next_action_on from sales_outreach where id = ${moreta}`;
    expect(row).toEqual({ touches: 3, next_action_on: null });
    expect(await actions.touchAction(form({ id: moreta, channel: "whatsapp" }))).toMatchObject({ ok: false, message: expect.stringContaining("tres veces") });
    const stats = await outreach.outreachStats();
    expect(stats).toMatchObject({ today_new: 2, today_followups: 2 });

    // Una llamada queda en la historia sin gastar mensajes; «ya le había escrito» no suma a la meta de hoy.
    // Pirera es un fijo: aunque se lo haya intentado contactar, no cuenta, no aparece y no se le ofrece WhatsApp.
    const pirera = await id("pirera-g6h");
    await actions.touchAction(form({ id: pirera, channel: "telefono" }));
    await actions.touchAction(form({ id: pirera, channel: "whatsapp" }));
    [row] = await sql`select status, touches from sales_outreach where id = ${pirera}`;
    expect(row).toEqual({ status: "contactado", touches: 0 });
    expect((await outreach.outreachStats()).today_new).toBe(2);
    expect((await outreach.outreachQueue({}, 0)).followups.map((p) => p.code)).not.toContain("pirera-g6h");
    expect((await outreach.listOutreach({ view: "todos" })).rows.map((p) => p.code)).not.toContain("pirera-g6h");
    const fijos = await outreach.listOutreach({ view: "todos", channel: "fijo" });
    expect(fijos.rows.map((p) => p.code)).toEqual(["pirera-g6h"]);
    // Quien no tiene teléfono sigue en la lista (para cargarle uno).
    expect((await outreach.listOutreach({ view: "todos", channel: "sin" })).rows.map((p) => p.code)).toEqual(["sinc-m8n"]);
    expect(contactPlan(fijos.rows[0], settings.templates, "https://turnia.example/p/pirera-g6h", today).whatsapp).toBeNull();
    // Si un fijo igual abre su demo (tenía WhatsApp Business), vuelve a contar.
    await sql`update sales_outreach set opened_at = now() where id = ${pirera}`;
    expect((await outreach.outreachStats()).today_new).toBe(3);
    await sql`update sales_outreach set opened_at = null where id = ${pirera}`;
    const lopez = await id("lopez-j7k");
    await actions.touchAction(form({ id: lopez, channel: "whatsapp", before: "1" }));
    [row] = await sql`select touches, next_action_on, (first_contact_at < now() - interval '6 days') as before from sales_outreach where id = ${lopez}`;
    expect(row).toEqual({ touches: 1, next_action_on: today, before: true });
    expect((await outreach.outreachStats()).today_new).toBe(2);
    const events = await outreach.outreachEvents(moreta);
    expect(events.map((e) => e.detail)).toEqual(["último", "seguimiento", "primero", "permiso", "saludo"]);
  });

  it("deshace un contacto de prueba: vuelve a «Por contactar» y no cuenta para la meta", async () => {
    const pruebas = "codigo,nombre,saludo,consultorio,zona,telefono,tipo_telefono,prioridad\nprueba-x1y,Prueba Deshacer,Prueba,Consultorio Prueba,Mar del Plata,+5492230000001,movil,3";
    await actions.importOutreachAction(undefined, form({ text: pruebas }));
    const prueba = await id("prueba-x1y");
    const antes = (await outreach.outreachStats()).today_new;
    expect(await actions.undoTouchAction(form({ id: prueba }))).toMatchObject({ ok: false, message: expect.stringContaining("No hay contactos") });
    mocks.capture.length = 0;
    for (let i = 0; i < 4; i++) await actions.touchAction(form({ id: prueba, channel: "whatsapp" }));
    expect((await outreach.outreachStats()).today_new).toBe(antes + 1);
    // En PostHog, la misma persona que su link de demo: el saludo, el Paso 2, la demo enviada y el seguimiento, sin nombre ni teléfono.
    expect(mocks.capture.map((c) => [c.event, c.distinctId, c.properties.touch_number])).toEqual([
      ["prospect_greeting_sent", "prospecto:prueba-x1y", 0],
      ["prospect_permission_sent", "prospecto:prueba-x1y", 0],
      ["prospect_pitch_sent", "prospecto:prueba-x1y", 1],
      ["prospect_followup_sent", "prospecto:prueba-x1y", 2],
    ]);
    expect(mocks.capture[2].person).toEqual({
      set: { prospect_priority: 3, prospect_zone: "Mar del Plata", prospect_specialty: null, prospect_phone_kind: "movil", prospect_status: "contactado", prospect_touches: 1, prospect_vertical: "odontologia" },
      setOnce: { prospect_code: "prueba-x1y" },
    });
    expect(JSON.stringify(mocks.capture)).not.toMatch(/Prueba Deshacer|5492230000001/);
    const read = async () =>
      (await sql`select status, touches, next_action_on, first_contact_at is not null as contacted, greeted_at is not null as greeted, permission_at is not null as asked from sales_outreach where id = ${prueba}`)[0];
    // Deshacer el seguimiento: queda la demo y el seguimiento vuelve a contarse desde ese mensaje.
    expect(await actions.undoTouchAction(form({ id: prueba }))).toMatchObject({ ok: true });
    const { addBusinessDays, nextFollowUp } = await import("@/lib/sales/outreach-messages");
    const today = outreach.todayKey();
    expect(await read()).toEqual({ status: "contactado", touches: 1, next_action_on: nextFollowUp(today, 1), contacted: true, greeted: true, asked: true });
    // Deshacer la demo: queda el Paso 2 y el Seguimiento 1 vuelve a tocar en un día hábil.
    await actions.undoTouchAction(form({ id: prueba }));
    expect(await read()).toEqual({ status: "contactado", touches: 0, next_action_on: addBusinessDays(today, 1), contacted: true, greeted: true, asked: true });
    // Deshacer el Paso 2: queda el saludo y el Paso 2 vuelve a tocar hoy.
    await actions.undoTouchAction(form({ id: prueba }));
    expect(await read()).toEqual({ status: "contactado", touches: 0, next_action_on: today, contacted: true, greeted: true, asked: false });
    // Deshacer el saludo: como si no se le hubiera escrito.
    await actions.undoTouchAction(form({ id: prueba }));
    const [row] = await sql`select status, touches, next_action_on, first_contact_at, last_channel, greeted_at from sales_outreach where id = ${prueba}`;
    expect(row).toEqual({ status: "por_contactar", touches: 0, next_action_on: null, first_contact_at: null, last_channel: null, greeted_at: null });
    expect((await outreach.outreachStats()).today_new).toBe(antes);
    expect((await outreach.outreachEvents(prueba)).map((e) => e.kind)).toEqual(["nota", "nota", "nota", "nota"]);
    expect(mocks.capture.slice(4).map((c) => [c.event, c.properties.contact_kind])).toEqual([
      ["prospect_contact_undone", "mensaje"],
      ["prospect_contact_undone", "mensaje"],
      ["prospect_contact_undone", "permiso"],
      ["prospect_contact_undone", "saludo"],
    ]);
    await sql`delete from sales_outreach where id = ${prueba}`;
  });

  it("respondió, no le interesa y la baja (que vale también para las llamadas de Sofi)", async () => {
    const lopez = await id("lopez-j7k");
    mocks.capture.length = 0;
    expect(await actions.statusAction(form({ id: lopez, status: "respondio" }))).toMatchObject({ ok: true });
    expect(mocks.capture).toMatchObject([
      { event: "prospect_status_changed", distinctId: "prospecto:lopez-j7k", properties: { status_from: "contactado", status_to: "respondio" }, person: { set: { prospect_status: "respondio" } } },
    ]);
    expect((await outreach.listOutreach({ view: "interesados" })).rows.map((p) => p.code)).toContain("lopez-j7k");
    expect(await actions.statusAction(form({ id: lopez, status: "inventado" }))).toMatchObject({ ok: false });

    const pirera = await id("pirera-g6h");
    await actions.statusAction(form({ id: pirera, status: "baja" }));
    const [blocked] = await sql`select reason from sales_suppressions where phone = '+542291420128'`;
    expect(blocked.reason).toContain("prospección");
    expect(await actions.touchAction(form({ id: pirera, channel: "whatsapp" }))).toMatchObject({ ok: false, message: expect.stringContaining("no recibir") });
    const [row] = await sql`select next_action_on from sales_outreach where id = ${pirera}`;
    expect(row.next_action_on).toBeNull();
  });

  it("edita los datos con validación", async () => {
    const paula = await id("sinc-m8n");
    const base = { id: paula, name: "Paula Sin Contacto", greeting: "Paula", title: "Dra.", business_name: "Consultorio Paula", zone: "Mar del Plata", address: "Colón 2000", specialty: "Odontología", phone_kind: "movil", email: "", website: "", notes: "", next_action_on: "", priority: "3" };
    expect(await actions.updateOutreachAction(undefined, form({ ...base, phone: "12", instagram: "" }))).toMatchObject({ ok: false });
    expect(await actions.updateOutreachAction(undefined, form({ ...base, phone: "", instagram: "instagram.com/p/xyz" }))).toMatchObject({ ok: false });
    expect(await actions.updateOutreachAction(undefined, form({ ...base, phone: "0223 15 600-1234", instagram: "instagram.com/dra.paula.odonto" }))).toMatchObject({ ok: true });
    const [row] = await sql`select phone, phone_kind, instagram, title, priority from sales_outreach where id = ${paula}`;
    expect(row).toEqual({ phone: "+5492236001234", phone_kind: "movil", instagram: "dra.paula.odonto", title: "Dra.", priority: 3 });
    expect(await actions.noteAction(undefined, form({ id: paula, note: "Atiende martes y jueves" }))).toMatchObject({ ok: true });
    expect((await outreach.outreachEvents(paula))[0]).toMatchObject({ kind: "nota", detail: "Atiende martes y jueves" });
    // Con contacto cargado, vuelve a la cola.
    expect((await outreach.outreachQueue({}, 50)).fresh.map((p) => p.code)).toContain("sinc-m8n");
  });

  it("su link de demo registra que la abrió y que la probó, con su nombre como profesional", async () => {
    const pub = await outreach.publicOutreach("lopez-j7k");
    expect(pub).toEqual({ code: "lopez-j7k", name: "María Elvira López Sánchez", greeting: "María", title: "Dra.", business_name: "Consultorio Odontológico López", zone: "Mar del Plata", address: "Saavedra 3527", specialty: "Ortodoncia", website: null, priority: 2, phone_kind: "movil", status: "respondio", vertical: "odontologia", converso: false });
    expect(await outreach.publicOutreach("NO VALE")).toBeNull();

    const abrir = (await import("@/app/api/p/[code]/route")).POST;
    const ctx = { params: Promise.resolve({ code: "lopez-j7k" }) };
    expect((await abrir(new Request("https://turnia.example/api/p/lopez-j7k", { method: "POST" }), ctx)).status).toBe(204);
    await abrir(new Request("https://turnia.example/api/p/lopez-j7k", { method: "POST" }), ctx);
    const lopez = await id("lopez-j7k");
    let [row] = await sql`select opens, opened_at is not null as opened from sales_outreach where id = ${lopez}`;
    expect(row).toEqual({ opens: 2, opened: true });
    expect((await outreach.outreachEvents(lopez)).filter((e) => e.kind === "abrio")).toHaveLength(1);

    // Una sola pantalla: abre en el chat (versión C, 02/12) con las sugerencias de su tratamiento como
    // botones, la voz en el selector de arriba y la ficha de su consultorio abajo, armada sin web con su
    // consultorio, su nombre y sus tratamientos.
    const page = (await import("@/app/(personal)/p/[code]/page")).default;
    const html = renderToStaticMarkup(await page({ params: Promise.resolve({ code: "lopez-j7k" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Escribile como si fueras un paciente");
    expect(html).toContain("Hola, ¿atienden ortodoncia? Es para mi hija.");
    expect(html).not.toContain("Tocá para hablar");
    // El logo lleva al inicio de la web.
    expect(html).toMatch(/<a aria-label="Turnia Salud, ir al inicio"[^>]*href="\/"/);
    expect(html).toContain('aria-label="Cómo querés probarla"');
    expect(html).toContain("La ficha de tu consultorio");
    expect(html).toContain("Consultorio Odontológico López");
    expect(html).toContain("Dra. María Elvira López Sánchez");
    expect(html).toContain("Saavedra 3527, Mar del Plata");
    expect(html).toContain("Consulta de ortodoncia");
    const pirera = renderToStaticMarkup(await page({ params: Promise.resolve({ code: "pirera-g6h" }), searchParams: Promise.resolve({ vista: "panel" }) }));
    expect(pirera).toContain("Consultorio Odontológico Pirera");
    // Escribirle a Axel queda en la ficha, con el mensaje escrito. No dice quién es: la demo la puede probar la
    // recepción o un doctor. Sin una línea de WAHA que le haya escrito (se le escribió a mano), el WhatsApp personal.
    expect(html).toContain("¿Preferís que te la muestre yo?");
    expect(html).toContain(`wa.me/5491164090022?text=${encodeURIComponent("Hola Axel! Vi el simulador de Consultorio Odontológico López. ¿Me lo mostrás funcionando?")}`);
    expect(html).toContain('data-cta="talk_axel"');
    // Si le escribió una línea de WAHA, la charla sigue en ese chat.
    vi.stubEnv("WAHA_PROSPECCION", JSON.stringify({ url: "https://waha.example/", apiKey: "clave-de-prueba", session: "prospeccion", phone: "5492235000022" }));
    const { demoContactLine } = await import("@/lib/sales/voice-outreach");
    expect(await demoContactLine("lopez-j7k")).toBe("5491164090022");
    await sql`insert into sales_voice_sends (outreach_id, phone, status, stage, sender_phone, created_at)
              values (${lopez}, '+5492236147600', 'enviado', 'entrega', '5492235000022', now() - interval '1 hour'),
                     (${lopez}, '+5492236147600', 'error', 'no_abrio:2', '5491130235483', now())`;
    expect(await demoContactLine("lopez-j7k")).toBe("5492235000022");
    const conLinea = renderToStaticMarkup(await page({ params: Promise.resolve({ code: "lopez-j7k" }), searchParams: Promise.resolve({ vista: "panel" }) }));
    expect(conLinea).toContain("wa.me/5492235000022?text=");
    // Una línea que ya no está configurada no cuenta.
    vi.stubEnv("WAHA_PROSPECCION", "");
    expect(await demoContactLine("lopez-j7k")).toBe("5491164090022");
    await sql`delete from sales_voice_sends where outreach_id = ${lopez}`;

    // El mensaje para reenviarles a los doctores: el segundo del Seguimiento 3, con su link.
    expect(await outreach.doctorsMessage((await outreach.publicOutreach("lopez-j7k"))!)).toMatch(
      /^Hola Doc! Nos armaron esta prueba gratis cargada con los datos del consultorio: https:\/\/turnia\.example\/p\/lopez-j7k \./,
    );
    const { BotonReenviar } = await import("@/components/demo/axel");
    const boton = renderToStaticMarkup(createElement(BotonReenviar, { texto: "Hola Doc! Probala: https://turnia.example/p/lopez-j7k", donde: "cierre", codigo: "lopez-j7k" }));
    expect(boton).toContain(`href="https://wa.me/?text=${encodeURIComponent("Hola Doc! Probala: https://turnia.example/p/lopez-j7k")}"`);
    expect(boton).toContain('data-cta="forward_doctors"');
    expect(boton).toContain("Reenviárselo a los doctores");
    const reenviar = () => abrir(new Request("https://turnia.example/api/p/lopez-j7k?accion=reenviar&donde=cierre", { method: "POST" }), ctx);
    expect((await reenviar()).status).toBe(204);
    await reenviar();
    expect((await outreach.outreachEvents(lopez)).filter((e) => e.detail === "Tocó «Reenviárselo a los doctores» en su demo")).toHaveLength(1);

    // Tocó «Escribirle a Axel»: queda en su historia y su seguimiento pasa a hoy, una vez cada 6 horas.
    await sql`update sales_outreach set status = 'contactado', next_action_on = '2030-01-01' where id = ${lopez}`;
    const escribir = (donde: string) => abrir(new Request(`https://turnia.example/api/p/lopez-j7k?accion=whatsapp&donde=${donde}`, { method: "POST" }), ctx);
    expect((await escribir("cierre")).status).toBe(204);
    await escribir("pagina");
    await escribir("toString");
    const pidio = (await outreach.outreachEvents(lopez)).filter((e) => e.kind === "pidio_hablar");
    expect(pidio).toEqual([expect.objectContaining({ channel: "whatsapp", detail: "al terminar la demo" })]);
    [row] = await sql`select opens, next_action_on::text as next from sales_outreach where id = ${lopez}`;
    expect(row).toEqual({ opens: 2, next: outreach.todayKey() });
    await sql`update sales_outreach set status = 'respondio' where id = ${lopez}`;

    // Empieza la demo desde su link (con el profesional): queda en su ficha y el seguimiento pasa a hoy.
    await sql`update messaging_settings set active_channel = 'pausado' where id`;
    await sql`update sales_outreach set status = 'contactado', next_action_on = '2030-01-01' where id = ${lopez}`;
    const iniciar = (await import("@/app/api/demo/iniciar/route")).POST;
    const res = await iniciar(
      new Request("https://turnia.example/api/demo/iniciar", {
        method: "POST",
        headers: { "x-real-ip": "190.1.1.9" },
        body: JSON.stringify({
          nombre: "Consultorio Odontológico López",
          direccion: "Saavedra 3527, Mar del Plata",
          especialidad: "Odontología",
          profesional: "Dra. María Elvira López Sánchez",
          servicios: "Ortodoncia",
          via: "navegador",
          ref: "lopez-j7k",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const [session] = await sql`select manual_name, manual_professional, manual_services, lead_id from demo_sessions order by created_at desc limit 1`;
    expect(session).toMatchObject({ manual_name: "Consultorio Odontológico López", manual_professional: "Dra. María Elvira López Sánchez", manual_services: "Ortodoncia" });
    const { manualProfile } = await import("@/lib/demo/profile");
    expect(manualProfile({ nombre: "X", direccion: null, especialidad: "Odontología", profesional: "Dra. López" }).profesionales).toEqual([
      { nombre: "Dra. López", especialidad: "Odontología", dias: [], bio: null },
    ]);
    // after(): la lectura de la demo (sin web, sin Claude) y el registro en la prospección.
    mocks.after.splice(0, 1);
    await runAfter();
    [row] = await sql`select demo_at is not null as demo, lead_id, next_action_on from sales_outreach where id = ${lopez}`;
    expect(row).toEqual({ demo: true, lead_id: session.lead_id, next_action_on: outreach.todayKey() });
    expect((await outreach.outreachEvents(lopez))[0].kind).toBe("demo");

    // La demo sabe de quién es: el cierre le escribe a Axel con su nombre.
    const [web] = await sql<Array<{ id: string; call_token: string; outreach_code: string }>>`
      select id, call_token, outreach_code from demo_sessions order by created_at desc limit 1`;
    expect(web.outreach_code).toBe("lopez-j7k");
    const [clinic] = await sql<Array<{ id: string }>>`insert into clinics (name, is_demo) values ('Consultorio Odontológico López', true) returning id`;
    await sql`update demo_sessions set status = 'eligiendo', clinic_id = ${clinic.id} where id = ${web.id}`;
    const { webDemoState } = await import("@/lib/demo/web");
    expect(await webDemoState(web.call_token)).toMatchObject({ status: "lista", persona: { codigo: "lopez-j7k", saludo: "María" } });
    // En el navegador, Sofi cierra pasándole la posta a Axel; por WhatsApp, no hay botón que nombrar.
    const { demoDynamicVariables } = await import("@/lib/demo/session");
    const full = (await sql`select * from clinics where id = ${clinic.id}`)[0] as unknown as import("@/lib/types").Clinic;
    expect(JSON.stringify(await demoDynamicVariables(full, "web:abc"))).toContain("Escribirle a Axel");
    expect(JSON.stringify(await demoDynamicVariables(full, "5492230000000@c.us"))).not.toContain("Escribirle a Axel");

    // Habló con Sofi (para la planilla y Chapa Labs). Si solo saludó Sofi (abrió y se fue sin decir nada), todavía no habló.
    await sql`insert into conversations (clinic_id, channel, transcript) values (${clinic.id}, 'web', ${sql.json([{ role: "agent", message: "¡Hola! Soy Sofi." }])})`;
    expect((await outreach.publicOutreach("lopez-j7k"))!.converso).toBe(false);
    // En el selector de clínicas, la demo es de López y todavía no habló.
    const mine = async () => (await outreach.clinicRows()).find((c) => c.id === clinic.id);
    expect(await mine()).toMatchObject({ is_demo: true, retained: false, person: "María Elvira López Sánchez", spoke: false });
    await sql`insert into conversations (clinic_id, channel, transcript) values (${clinic.id}, 'web', ${sql.json([{ role: "agent", message: "¡Hola! Soy Sofi." }, { role: "user", message: "Quiero un turno" }])})`;
    expect((await outreach.publicOutreach("lopez-j7k"))!.converso).toBe(true);
    expect(await mine()).toMatchObject({ person: "María Elvira López Sánchez", spoke: true });
    // Su página es una sola: después de hablar con Sofi, la vuelve a encontrar igual.
    const despues = renderToStaticMarkup(await page({ params: Promise.resolve({ code: "lopez-j7k" }), searchParams: Promise.resolve({}) }));
    expect(despues).toContain("Escribile como si fueras un paciente");
    expect(despues).toContain("La ficha de tu consultorio");
  }, 30000);

  it("muestra el panel: cola del día, ficha, importar y mensajes", async () => {
    const page = (await import("@/app/panel/(app)/prospeccion/page")).default;
    const html = renderToStaticMarkup(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Prospección");
    expect(html).toContain("Nuevos para hoy");
    const todos = renderToStaticMarkup(await page({ params: Promise.resolve({}), searchParams: Promise.resolve({ vista: "todos", q: "Moreta" }) }));
    expect(todos).toContain("Myriam Daniela Moreta");
    expect(todos).not.toContain("Fausto Rodrigo Jan");

    const detail = (await import("@/app/panel/(app)/prospeccion/[id]/page")).default;
    const ficha = renderToStaticMarkup(await detail({ params: Promise.resolve({ id: await id("jan-e5f") }), searchParams: Promise.resolve({}) }));
    expect(ficha).toContain("https://turnia.example/p/jan-e5f");
    expect(ficha).toContain("Mismo teléfono que Fernando A. Secreti (ya contactado)");
    // Siempre a la recepción, sin link.
    expect(ficha).toContain("Buenas! Hablo con la recepción");
    expect(ficha).toContain("Primero el saludo a la recepción, sin link");

    const mensajes = (await import("@/app/panel/(app)/prospeccion/mensajes/page")).default;
    expect(renderToStaticMarkup(await mensajes({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }))).toContain("Mensajes y metas");
    expect(await actions.saveTemplatesAction(undefined, form({ daily_goal: "0", weekly_goal: "250" }))).toMatchObject({ ok: false });
    expect(await actions.saveTemplatesAction(undefined, form({ daily_goal: "40", weekly_goal: "200", whatsapp_entrega: "Acá está! {link}" }))).toMatchObject({ ok: true });
    const settings = await outreach.outreachSettings();
    expect(settings).toMatchObject({ daily_goal: 40, weekly_goal: 200 });
    expect(settings.templates.whatsapp_entrega).toBe("Acá está! {link}");
    const [stored] = await sql`select outreach_templates from sales_settings where id = 1`;
    expect(Object.keys(stored.outreach_templates)).toEqual(["whatsapp_entrega"]);

    const importar = (await import("@/app/panel/(app)/prospeccion/importar/page")).default;
    expect(renderToStaticMarkup(await importar({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }))).toContain("Importar la lista");
  });

  it("la vista previa de WhatsApp queda guardada y sale al instante, también después de un deploy", async () => {
    await runAfter();
    const preview = await import("@/lib/sales/demo-preview");
    const imagen = (await import("@/app/(personal)/p/[code]/vista-previa/route")).GET;
    const pedir = (code: string, v?: string) =>
      imagen(new Request(`https://turnia.example/p/${code}/vista-previa${v ? `?v=${v}` : ""}`), { params: Promise.resolve({ code }) });
    await sql`delete from sales_outreach_previews`;

    // Se arman las de todos una vez; la segunda no hay nada que hacer.
    const [{ total }] = await sql<Array<{ total: number }>>`select count(*)::int as total from sales_outreach`;
    expect(await preview.ensureDemoPreviews()).toBe(total);
    expect(await preview.ensureDemoPreviews()).toBe(0);

    // La página apunta a la imagen guardada, con la versión en la dirección.
    const generateMetadata = (await import("@/app/(personal)/p/[code]/page")).generateMetadata;
    const meta = await generateMetadata({ params: Promise.resolve({ code: "lopez-j7k" }), searchParams: Promise.resolve({}) });
    const v = preview.demoPreviewVersion((await outreach.publicOutreach("lopez-j7k"))!);
    expect(meta.openGraph?.images).toEqual([expect.objectContaining({ url: `/p/lopez-j7k/vista-previa?v=${v}`, width: 1200, height: 630 })]);

    const res = await pedir("lopez-j7k", v);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toContain("immutable");
    const jpg = Buffer.from(await res.arrayBuffer());
    expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8]);
    expect(jpg.length).toBeLessThan(150_000);

    // Cambió el consultorio: mientras se rearma sale la anterior, sin quedar fija en la CDN.
    await sql`update sales_outreach set business_name = 'Sonrisas López' where code = 'lopez-j7k'`;
    const vieja = await pedir("lopez-j7k", v);
    expect(vieja.status).toBe(200);
    expect(vieja.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    await runAfter();
    const nueva = preview.demoPreviewVersion((await outreach.publicOutreach("lopez-j7k"))!);
    expect(nueva).not.toBe(v);
    expect((await sql`select version from sales_outreach_previews where outreach_id = ${await id("lopez-j7k")}`)[0].version).toBe(nueva);

    // Sin guardar, se arma en el momento; un código que no existe no tiene imagen.
    await sql`delete from sales_outreach_previews where outreach_id = ${await id("pirera-g6h")}`;
    expect((await pedir("pirera-g6h")).status).toBe(200);
    expect(await preview.ensureDemoPreviews(["pirera-g6h"])).toBe(0);
    expect((await pedir("no-existe")).status).toBe(404);
    await sql`update sales_outreach set business_name = 'Consultorio Odontológico López' where code = 'lopez-j7k'`;
  }, 60000);

  it("el reinicio del 28/10 deja a todos «Por contactar» una sola vez, salvo las bajas", async () => {
    const before = await sql<Array<{ code: string; status: string }>>`select code, status from sales_outreach where status <> 'por_contactar' or touches > 0 order by code`;
    expect(before.length).toBeGreaterThan(1);
    expect(before).toContainEqual({ code: "pirera-g6h", status: "baja" });
    const schema = readFileSync(new URL("../../supabase/schema.sql", import.meta.url), "utf8");
    await sql`delete from data_migrations where name = '2026-10-28-prospeccion-por-contactar'`;
    await sql.unsafe(schema);
    const after = await sql`select code, status, touches, greeted_at, first_contact_at, next_action_on from sales_outreach where status <> 'por_contactar' or touches > 0 or greeted_at is not null`;
    expect(after.map((r) => r.code)).toEqual(["pirera-g6h"]);
    const moreta = await id("moreta-ab3");
    const events = await outreach.outreachEvents(moreta);
    expect(events.filter((e) => e.kind === "mensaje" || e.kind === "estado")).toEqual([]);
    expect(events[0]).toMatchObject({ kind: "nota", detail: "Se reinició la prospección: vuelve a «Por contactar» (antes: contactado, 3 mensajes)." });
    // Vuelve a la cola y lo primero que le toca es el saludo; el reinicio no se repite en el próximo deploy.
    expect((await outreach.outreachQueue({}, 50)).fresh.map((p) => p.code)).toContain("moreta-ab3");
    await actions.touchAction(form({ id: moreta, channel: "whatsapp" }));
    await sql.unsafe(schema);
    const [row] = await sql`select status, greeted_at is not null as greeted from sales_outreach where id = ${moreta}`;
    expect(row).toEqual({ status: "contactado", greeted: true });
  });
});
