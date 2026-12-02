import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => {}) }));
vi.mock("@/lib/analytics-server", () => ({ captureLater: () => {} }));
const base = testDatabaseUrl();
const PHONE = "5491155550101", OTHER = "5491155550102";
const WAHA = "https://demo-waha.test", CHANNEL = "https://channel.test/message";
const config = { id: "demo-estetica" as const, phone: "5491130235483", url: WAHA, apiKey: "clave-waha-demo-solo-test", webhookHmac: "firma-demo-solo-test", session: "default", enabled: true, revision: 1 };
const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
let next = 0;
async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const url = String(input instanceof Request ? input.url : input);
  const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
  calls.push({ url, body });
  if (url.startsWith(WAHA)) {
    expect(new Headers(init.headers).get("x-api-key")).toBe(config.apiKey);
    if (url.includes("/api/files/")) return new Response(new Uint8Array([1, 2, 3]));
    return Response.json({ id: "mensaje-demo-test" }, { status: 201 });
  }
  if (url === CHANNEL) return Response.json({ conversation_id: `conv_demo_${++next}`, status: "queued" }, { status: 202 });
  if (url.includes("/speech-to-text")) return Response.json({ text: "Quiero saber el precio del botox" });
  if (url.includes("/convai/agents/")) return Response.json({ conversation_config: { tts: { voice_id: "voz-test" } } });
  if (url.includes("/text-to-speech/")) return new Response(new Uint8Array([1, 2, 3]));
  throw new Error(`Proveedor no simulado: ${url}`);
}
function request(id: string, text: string, phone = PHONE, extra = {}, overrides = {}, key = config.webhookHmac) {
  const raw = JSON.stringify({ event: "message", session: "default", me: { id: `${config.phone}@c.us` },
    payload: { id, from: `${phone}@c.us`, fromMe: false, body: text, hasMedia: false, ...extra }, ...overrides });
  return new Request("https://turnia.test/api/waha/demo", { method: "POST", body: raw, headers: {
    "x-webhook-hmac": createHmac("sha512", key).update(raw).digest("hex"), "x-webhook-hmac-algorithm": "sha512",
  } });
}
const agentReply = (id: string, msg: string) => ({ version: "1", conversation_id: id, user_message_ids: [msg], status: "completed", error: null,
  data: [{ type: "agent_response", event: { agent_response: "El botox está en la ficha de esta clínica.", response_id: `r_${msg}`, event_id: 1 } }] });

describe.runIf(base)("demo de estética por código: WhatsApp aislado", () => {
  let sql: typeof import("@/lib/db").sql;
  let receive: typeof import("@/app/api/waha/demo/route").POST;
  let lib: typeof import("@/lib/demo/whatsapp");
  let channel: typeof import("@/lib/channel");
  let first: string, second: string;
  beforeAll(async () => {
    const db = await scratchDatabase(base!, "turnia_demo_whatsapp_outreach_test");
    await resetTestDatabase(db);
    vi.stubEnv("DATABASE_URL", db);
    vi.stubEnv("WAHA_DEMO", JSON.stringify(config));
    vi.stubEnv("AGENT_TOOLS_SECRET", "secreto-solo-test");
    vi.stubEnv("ELEVENLABS_API_KEY", "clave-falsa");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "voz-test");
    vi.stubEnv("ELEVENLABS_CHANNEL_URL", CHANNEL);
    vi.stubEnv("ELEVENLABS_CHANNEL_SECRET", "canal-solo-test");
    vi.stubEnv("WAHA_CONNECTIONS", "[]");
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
    ({ sql } = await import("@/lib/db"));
    receive = (await import("@/app/api/waha/demo/route")).POST;
    lib = await import("@/lib/demo/whatsapp");
    channel = await import("@/lib/channel");
    const ids = await sql<{ id: string }[]>`insert into sales_outreach (code, name, business_name, vertical, specialty, demo_info)
      values ('aurea-demo1', 'Áurea', 'Clínica Áurea', 'estetica', 'Botox, láser', 'Botox $150000. Horario: lunes a viernes de 14 a 20 h.'),
             ('aurea-demo2', 'Áurea', 'Clínica Áurea', 'estetica', 'Labios', 'Ácido hialurónico $250000.') returning id`;
    [first, second] = ids.map(x => x.id);
  }, 60000);
  afterAll(async () => { await (await import("@/lib/db")).closeDb(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("autentica la línea y no consume IA sin código", async () => {
    expect((await receive(request("bad-hmac", "DEMO AUREA", PHONE, {}, {}, "otra-firma"))).status).toBe(401);
    expect(await (await receive(request("wrong-line", "DEMO AUREA", PHONE, {}, { me: { id: "5491155559999@c.us" } }))).json()).toHaveProperty("ignored");
    expect((await receive(request("help", "Hola"))).status).toBe(200);
    expect(calls.filter(x => x.url === CHANNEL)).toHaveLength(0);
    await receive(request("audio-without-code", "", OTHER, { hasMedia: true, media: { mimetype: "audio/ogg", url: `${WAHA}/api/files/old.ogg` } }));
    expect(calls.some(x => x.url.includes("/speech-to-text"))).toBe(false);
  });
  it("códigos únicos y una agenda ficticia por persona con la ficha exacta", async () => {
    const get = (await import("@/lib/sales/outreach")).getOutreach;
    const a = await lib.ensureDemoWhatsappCode((await get(first))!);
    const b = await lib.ensureDemoWhatsappCode((await get(second))!);
    expect(a).toBe("aurea"); expect(b).not.toBe(a);
    expect(await lib.ensureDemoWhatsappCode((await get(first))!)).toBe(a);
    expect(await (await receive(request("activate", `DEMO ${a}`))).json()).toMatchObject({ demo: "activada" });
    // El código solo no activa nada: hace falta la palabra clave, SOFI + el código.
    expect(await (await receive(request("bare-code", a, OTHER))).json()).toHaveProperty("demo", "sin_codigo");
    expect(await (await receive(request("activate-other", `SOFI${a.toUpperCase()}`, OTHER))).json()).toMatchObject({ demo: "activada" });
    const one = await lib.activeWhatsappDemo(PHONE), two = await lib.activeWhatsappDemo(OTHER);
    expect(one!.clinic_id).not.toBe(two!.clinic_id);
    const [clinic] = await sql`select * from clinics where id = ${one!.clinic_id}`;
    expect(clinic.is_demo).toBe(true); expect(clinic.faq).toContain("150000");
    const [schedule] = await sql`select s.start_time::text as start from schedules s join professionals p on p.id = s.professional_id where p.clinic_id = ${one!.clinic_id} limit 1`;
    expect(schedule.start).toBe("14:00:00");
  });
  it("continúa sin repetir código y deduplica webhooks", async () => {
    await receive(request("question", "Qué tratamientos tienen?"));
    const sent = calls.filter(x => x.url === CHANNEL);
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0].body)).toContain("Áurea");
    expect(await (await receive(request("question", "Qué tratamientos tienen?"))).json()).toEqual({ duplicate: true });
    expect(calls.filter(x => x.url === CHANNEL)).toHaveLength(1);
  });
  it("con la demo abierta, «Sofi …» que no es una palabra clave sigue la charla", async () => {
    const before = calls.filter(x => x.url === CHANNEL).length;
    expect(await (await receive(request("sofi-thanks", "Sofi gracias"))).json()).toHaveProperty("demo", "chat");
    expect(calls.filter(x => x.url === CHANNEL)).toHaveLength(before + 1);
  });
  it("no interpreta un código explícito equivocado como consulta para la clínica activa", async () => {
    const before = calls.filter(x => x.url === CHANNEL).length;
    expect(await (await receive(request("unknown", "DEMO no-existe"))).json()).toHaveProperty("demo", "sin_codigo");
    expect(calls.filter(x => x.url === CHANNEL)).toHaveLength(before);
  });
  it("al cambiar de clínica descarta respuestas tardías de la anterior", async () => {
    const [old] = await sql<{ elevenlabs_conversation_id: string }[]>`select elevenlabs_conversation_id from channel_conversations where phone = ${PHONE} and waha_connection_id = ${config.id} order by created_at desc limit 1`;
    const [code] = await sql<{ code: string }[]>`select code from demo_whatsapp_codes where outreach_id = ${second}`;
    await receive(request("switch", `DEMO ${code.code}`));
    expect((await lib.activeWhatsappDemo(PHONE))!.outreach_id).toBe(second);
    const before = calls.length;
    expect(await channel.handleReply(agentReply(old.elevenlabs_conversation_id, "question") as Parameters<typeof channel.handleReply>[0])).toEqual({ status: "inactive" });
    expect(calls).toHaveLength(before);
  });
  it("recibe audio y contesta como nota de voz desde la misma línea", async () => {
    await receive(request("voice", "", PHONE, { hasMedia: true, media: { mimetype: "audio/ogg; codecs=opus", url: `${WAHA}/api/files/voice.ogg` }, _data: { message: { audioMessage: { seconds: 2 } } } }));
    const [conv] = await sql<{ elevenlabs_conversation_id: string }[]>`select elevenlabs_conversation_id from channel_conversations where phone = ${PHONE} and waha_connection_id = ${config.id} and closed_at is null`;
    expect(await channel.handleReply(agentReply(conv.elevenlabs_conversation_id, "voice") as Parameters<typeof channel.handleReply>[0])).toHaveProperty("status", "sent");
    expect(calls.some(x => x.url === `${WAHA}/api/sendVoice`)).toBe(true);
  });
  it("serializa el chat, permite reintentar y SALIR no cae en una clínica real", async () => {
    await sql`insert into channel_events (key) values (${`demo-wa-lock:${PHONE}`})`;
    expect((await receive(request("locked", "Hola"))).status).toBe(503);
    await sql`delete from channel_events where key = ${`demo-wa-lock:${PHONE}`}`;
    expect((await receive(request("locked", "Hola"))).status).toBe(200);
    await receive(request("exit", "SALIR"));
    expect(await lib.activeWhatsappDemo(PHONE)).toBeNull();
    const before = calls.filter(x => x.url === CHANNEL).length;
    await receive(request("after-exit", "Quiero un turno"));
    expect(calls.filter(x => x.url === CHANNEL)).toHaveLength(before);
  });
  it("el 5483 no puede usarse para outreach y el cierre lleva al personal", async () => {
    const outreach = await import("@/lib/sales/voice-outreach");
    expect(() => outreach.prospectWaha("5483")).toThrow("reservado para demos");
    expect(() => outreach.prospectWaha("0022")).toThrow("manual");
    vi.stubEnv("WAHA_DEMO", JSON.stringify({ ...config, enabled: false }));
    expect(() => outreach.prospectWaha("5483")).toThrow("reservado para demos");
    vi.stubEnv("WAHA_DEMO", JSON.stringify(config));
    expect(await outreach.demoContactLine("aurea-demo1")).toBe("5491164090022");
  });
  it("los textos guardados mandan en la invitación, sus variantes y el seguimiento reenviable", async () => {
    const { getOutreach, outreachSettings, saveOutreachSettings } = await import("@/lib/sales/outreach");
    const { contactPlan, deliversDemo } = await import("@/app/panel/(app)/prospeccion/outreach-row");
    const settings = await outreachSettings("estetica");
    const templates = { ...settings.templates, whatsapp_entrega: "Mi entrega editada para {consultorio}\n{acceso_demo}" };
    await saveOutreachSettings({ ...settings, templates, vertical: "estetica" });
    const p = (await getOutreach(first))!;
    const invite = (await lib.demoWhatsappAccess(p))!;
    expect(invite.share).toContain("Mi entrega editada");
    expect(invite.share).toContain(invite.keyword);
    expect(invite.share).toContain(invite.link);
    expect(invite.messages.whatsapp_hablaste_doctor).toMatch(/^Todavía no!/);
    expect(invite.messages.whatsapp_entrega_profesional).not.toContain("con tu agenda");
    const asked = { ...p, phone: "+5491155550199", phone_kind: "consultorio" as const, greeted_at: "2026-12-01T10:00:00Z", permission_at: "2026-12-01T10:10:00Z", last_reply_at: "2026-12-01T10:11:00Z" };
    const delivered = contactPlan(asked, templates, "web", "2026-12-02", invite.access);
    expect(delivered.whatsapp?.text).toBe(invite.share);
    const followup = contactPlan({ ...asked, touches: 2 }, templates, "web", "2026-12-02", invite.access);
    expect(followup.whatsapp?.parts).toHaveLength(2);
    expect(followup.whatsapp?.parts[1]).toContain(invite.keyword);
    expect(followup.whatsapp?.parts[1]).toContain(invite.link);
    const waiting = contactPlan({ ...asked, last_reply_at: null }, templates, "web", "2026-12-02", invite.access);
    expect(waiting.whatsapp?.text).not.toContain(invite.link);
    expect(deliversDemo("whatsapp_sin_respuesta")).toBe(false);
    vi.stubEnv("WAHA_DEMO", JSON.stringify({ ...config, enabled: false }));
    const paused = (await lib.demoWhatsappAccess(p))!;
    expect(paused.access).toBeNull();
    expect(paused.share).toContain("/p/aurea-demo1");
    vi.stubEnv("WAHA_DEMO", JSON.stringify(config));
  });
  it("los datos editados se renuevan y el transporte nunca atiende una clínica real", async () => {
    await receive(request("fresh-code", "DEMO AUREA"));
    const old = await lib.activeWhatsappDemo(PHONE);
    await sql`update demo_whatsapp_codes set code = 'botox' where outreach_id = ${second}`;
    await receive(request("treatment-word", "botox"));
    expect((await lib.activeWhatsappDemo(PHONE))!.clinic_id).toBe(old!.clinic_id);
    await sql`update sales_outreach set demo_info = 'Botox $190000. Horario: lunes a viernes de 14 a 20 h.' where id = ${first}`;
    await receive(request("refresh-profile", "Qué precio tiene?"));
    const fresh = await lib.activeWhatsappDemo(PHONE);
    expect(fresh!.clinic_id).not.toBe(old!.clinic_id);
    const [clinic] = await sql`select faq from clinics where id = ${fresh!.clinic_id}`;
    expect(clinic.faq).toContain("190000");
    const transport = await import("@/lib/waha-connections");
    const real = await (await import("@/lib/clinic")).getClinic();
    await expect(transport.withDemoWaha(config, () => channel.forwardToAgent(real, { messageId: "real", phone: PHONE, chatId: `${PHONE}@c.us`, text: "Hola" }))).rejects.toThrow("no atiende clínicas reales");
    await sql`update messaging_settings set active_channel = 'pausado' where id`;
    expect((await receive(request("independent", "Hola"))).status).toBe(200);
  });
  it("el recordatorio sin demo no falsea el embudo ni dispara seguimientos como si la hubieran recibido", async () => {
    const { recordTouch, recordPermissionReminder, getOutreach, setOutreachStatus, undoLastTouch } = await import("@/lib/sales/outreach");
    const { whatsappTemplateKey } = await import("@/lib/sales/outreach-messages");
    const [p] = await sql<{ id: string }[]>`insert into sales_outreach (code, name, vertical, phone, phone_kind) values ('espera-estetica', 'Clínica de prueba', 'estetica', '+5491155550198', 'consultorio') returning id`;
    await recordTouch(p.id, "whatsapp");
    await recordTouch(p.id, "whatsapp");
    const pending = await recordPermissionReminder(p.id);
    expect(pending.touches).toBe(0);
    expect(pending.next_action_on).toBeNull();
    expect(whatsappTemplateKey(pending)).toBeNull();
    await expect(recordPermissionReminder(p.id)).rejects.toThrow("Ya se mandó");
    await undoLastTouch(p.id);
    expect(whatsappTemplateKey((await getOutreach(p.id))!)).toBe("whatsapp_sin_respuesta");
    await recordPermissionReminder(p.id);
    await setOutreachStatus(p.id, "respondio");
    expect(whatsappTemplateKey((await getOutreach(p.id))!)).toBe("whatsapp_entrega");
    const delivered = await recordTouch(p.id, "whatsapp");
    expect(delivered.touches).toBe(1);
    expect(whatsappTemplateKey(delivered)).toBe("whatsapp_seguimiento");
  });
});
