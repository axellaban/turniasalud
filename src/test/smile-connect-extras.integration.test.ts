import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysKey, localDateKey, zonedTimeToUtc } from "@/lib/time";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// Lo que sumó la API de Smile Connect en diciembre de 2026, contra un Smile Connect SIMULADO en memoria
// (nunca el real): marcar en el turno que el paciente confirmó, pasar los datos del paciente que cambian
// en Turnia y los turnos con dos profesionales. Todos los datos son ficticios.

const mocks = vi.hoisted(() => ({ after: [] as Array<() => unknown>, axel: [] as string[] }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, notFound: () => { throw new Error("notFound"); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (fn: () => unknown) => mocks.after.push(fn) }));
vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => {}) }));
vi.mock("@/lib/chat-guard", async (original) => ({ ...(await original<typeof import("@/lib/chat-guard")>()), notifyAxel: async (text: string) => { mocks.axel.push(text); return true; } }));

const url = testDatabaseUrl();
const TZ = "America/Argentina/Buenos_Aires";
const secret = "turnia-test-secret";
const API = "https://smile.test/api/v1";
const KEY = "sc_live_00000000-0000-4000-8000-000000000000.clavedepruebaficticia";
const day = (offset: number) => addDaysKey(localDateKey(new Date(), TZ), offset);
const at = (offset: number, hhmm: string) => {
  const [y, m, d] = day(offset).split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  return zonedTimeToUtc(y, m, d, h, min, TZ).toISOString();
};
const patientPhone = "5491100007001";

// ── Smile Connect simulado ───────────────────────────────────────────────────
type Appt = { appointment_id: number; patient_id: number; start_date: string; end_date: string; box_id: number | null; professional_ids: number[]; attendance: string | null; cancelled: boolean; notes?: string | null };
type Pat = { patient_id: number; name: string; surname: string; id_number: string | null; email: string | null; phone_country_code: string | null; phone_number: string | null; [field: string]: unknown };
const PATIENT_FIELDS = new Set(["name", "surname", "id_number", "email", "phone_country_code", "phone_number", "birth_day", "address", "sex", "medical_insurance_name", "medical_insurance_plan", "medical_insurance_number", "cuit", "referral_source", "referral_source_other", "professional_ids"]);
const PROS = [
  { professional_id: 334, name: "Mariano", surname: "Prueba", box_id: 189 },
  { professional_id: 335, name: "Emilia", surname: "Ficticia", box_id: 190 },
];
const fake = {
  appointments: new Map<number, Appt>(),
  patients: new Map<number, Pat>(),
  calls: [] as Array<{ method: string; path: string; body?: Record<string, unknown> }>,
  nextAppt: 92000,
  nextPatient: 8000,
};
const writes = () => fake.calls.filter((c) => c.method !== "GET");
const allWeek = () => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), Array.from({ length: 18 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`)]));

function availability(date: string, duration: number, pro?: number) {
  const [y, m, d] = date.split("-").map(Number);
  const open = zonedTimeToUtc(y, m, d, 9, 0, TZ).getTime();
  const close = zonedTimeToUtc(y, m, d, 18, 0, TZ).getTime();
  const slots = [];
  for (const p of PROS.filter((x) => !pro || x.professional_id === pro)) {
    for (let s = open; s + duration * 60_000 <= close; s += 30 * 60_000) {
      const e = s + duration * 60_000;
      const taken = [...fake.appointments.values()].some((a) => !a.cancelled && a.professional_ids.includes(p.professional_id) && Date.parse(a.start_date) < e && Date.parse(a.end_date) > s);
      if (!taken) slots.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString(), professionalId: p.professional_id });
    }
  }
  return slots;
}

async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (!u.href.startsWith(API)) return new Response(JSON.stringify({ error: "fuera del test" }), { status: 404 });
  const method = init.method ?? "GET";
  const path = u.pathname.replace("/api/v1", "");
  const headers = new Headers(init.headers);
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  fake.calls.push({ method, path, body });
  const ok = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  const err = (status: number, code: string) => ok({ error: { code, message: code, request_id: "test" } }, status);
  if (headers.get("authorization") !== `Bearer ${KEY}`) return err(401, "unauthorized");
  const page = <T,>(rows: T[]) => {
    const limit = Number(u.searchParams.get("limit") ?? 50);
    const after = Number(u.searchParams.get("after") ?? 0);
    const slice = rows.slice(after, after + limit);
    return ok({ data: slice, next_cursor: after + limit < rows.length ? after + limit : null });
  };
  const pros = (b: Record<string, unknown>) => (Array.isArray(b.professional_ids) ? (b.professional_ids as number[]) : [b.professional_id as number]);
  let m: RegExpExecArray | null;
  if (path === "/clinic") return ok({ data: { clinic_id: 229, clinic_name: "Consultorio ficticio", timezone: TZ } });
  if (path === "/professionals") return page(PROS);
  if ((m = /^\/professionals\/(\d+)\/hours$/.exec(path))) return ok({ data: { professional_id: Number(m[1]), timezone: TZ, interval_minutes: 30, hours: allWeek() } });
  if (path === "/events") return err(403, "insufficient_scope");
  if (path === "/services") return page([]);
  if (path === "/boxes") return page([{ box_id: 189, name: "Consultorio 1" }, { box_id: 190, name: "Consultorio 2" }]);
  if (path === "/openapi") return ok({ paths: {} });
  if (path === "/availability") {
    const pro = u.searchParams.get("professional_id");
    return ok({ data: { timezone: TZ, slots: availability(u.searchParams.get("date")!, Number(u.searchParams.get("duration_minutes")), pro ? Number(pro) : undefined) } });
  }
  if (path === "/patients" && method === "GET") {
    const q = (u.searchParams.get("search") ?? "").toLowerCase();
    const limit = Number(u.searchParams.get("limit") ?? 50);
    const after = Number(u.searchParams.get("after") ?? 0);
    const rows = [...fake.patients.values()]
      .filter((p) => !q || [p.name, p.surname, p.id_number, p.phone_number].some((v) => (v ?? "").toLowerCase().includes(q)))
      .filter((p) => p.patient_id > after).sort((a, b) => a.patient_id - b.patient_id);
    const slice = rows.slice(0, limit);
    return ok({ data: slice, next_cursor: rows.length > limit ? slice[slice.length - 1].patient_id : null });
  }
  if (path === "/patients" && method === "POST") {
    const p: Pat = { id_number: null, email: null, phone_country_code: null, phone_number: null, ...body, patient_id: fake.nextPatient++ };
    fake.patients.set(p.patient_id, p);
    return ok({ data: { patient_id: p.patient_id }, replayed: false }, 201);
  }
  if ((m = /^\/patients\/(\d+)$/.exec(path))) {
    const p = fake.patients.get(Number(m[1]));
    if (!p) return err(404, "not_found");
    if (method === "GET") return ok({ data: p });
    // PATCH: lo que no va se conserva; null borra. El OpenAPI no admite otros campos.
    if (Object.keys(body).some((k) => !PATIENT_FIELDS.has(k))) return err(400, "invalid_request");
    Object.assign(p, body);
    return ok({ data: { patient_id: p.patient_id } });
  }
  if (path === "/appointments" && method === "GET") {
    const s = Date.parse(u.searchParams.get("start")!);
    const e = Date.parse(u.searchParams.get("end")!);
    return page([...fake.appointments.values()].filter((a) => Date.parse(a.start_date) >= s && Date.parse(a.start_date) < e).sort((a, b) => a.appointment_id - b.appointment_id));
  }
  if (path === "/appointments" && method === "POST") {
    if (!fake.patients.has(body.patient_id) || pros(body).length > 2) return err(400, "invalid_request");
    const a: Appt = { appointment_id: fake.nextAppt++, patient_id: body.patient_id, start_date: body.start_date, end_date: body.end_date, box_id: body.box_id, professional_ids: pros(body), attendance: null, cancelled: false };
    fake.appointments.set(a.appointment_id, a);
    return ok({ data: { appointment_id: a.appointment_id }, replayed: false }, 201);
  }
  if ((m = /^\/appointments\/(\d+)\/confirmation$/.exec(path)) && method === "PATCH") {
    const a = fake.appointments.get(Number(m[1]));
    if (!a) return err(404, "not_found");
    if (body.attendance !== "Confirmed" || Object.keys(body).length !== 3) return err(400, "invalid_request");
    if (a.cancelled || Date.parse(body.expected_start_date) !== Date.parse(a.start_date) || Date.parse(body.expected_end_date) !== Date.parse(a.end_date)) {
      return err(409, "appointment_changed");
    }
    // Se escribe «Confirmed» y al leerlo vuelve como «Notified» (así lo documenta Smile Connect).
    a.attendance = "Notified";
    return ok({ data: { appointment_id: a.appointment_id } });
  }
  if ((m = /^\/appointments\/(\d+)$/.exec(path))) {
    const a = fake.appointments.get(Number(m[1]));
    if (!a) return err(404, "not_found");
    if (method === "GET") return ok({ data: a });
    Object.assign(a, { start_date: body.start_date, end_date: body.end_date, box_id: body.box_id, professional_ids: pros(body) });
    return ok({ data: { appointment_id: a.appointment_id } });
  }
  if ((m = /^\/appointments\/(\d+)\/cancel$/.exec(path))) {
    const a = fake.appointments.get(Number(m[1]));
    if (!a) return err(404, "not_found");
    a.cancelled = true;
    return ok({ data: { appointment_id: a.appointment_id } });
  }
  return err(404, "not_found");
}

type Result = Record<string, unknown> & { ok: boolean; turno_id?: string };

describe.runIf(url)("Smile Connect: confirmaciones, datos de pacientes y dos profesionales (simulado)", () => {
  let sql: typeof import("@/lib/db").sql;
  let handler: typeof import("@/app/api/agent/tools/[name]/route").POST;
  let link: typeof import("@/lib/smile-connect-link");
  let push: typeof import("@/lib/smile-connect-push");
  let clinicId: string, mariano: string, emilia: string, consult: string, juana: string;
  const extras = (o: Partial<import("@/lib/smile-connect-link").SmileExtras> = {}) =>
    link.setSmileExtras(clinicId, { confirmations: false, patientUpdates: false, twoProfessionals: false, ...o });

  async function tool(name: string, input: Record<string, unknown>): Promise<Result> {
    const request = new Request(`https://turnia.test/api/agent/tools/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-turnia-secret": secret },
      body: JSON.stringify({ clinic_id: clinicId, patient_phone: patientPhone, canal: "whatsapp", conversation_id: `conv-${patientPhone}`, ...input }),
    });
    return (await handler(request, { params: Promise.resolve({ name }) })).json();
  }
  const runAfter = async () => { for (const fn of mocks.after.splice(0)) await fn(); };
  const scAppt = (id: number, offset: number, from: string, to: string, extra: Partial<Appt> = {}): Appt => ({
    appointment_id: id, patient_id: 5101, start_date: at(offset, from), end_date: at(offset, to), box_id: 189, professional_ids: [334], attendance: null, cancelled: false, ...extra,
  });
  /** Trae a Turnia un turno que se dio en Smile Connect y devuelve su id en Turnia. */
  // La lectura «cerca» trae de ayer a dentro de tres días: los turnos de prueba van en ese rango.
  async function fromSmile(a: Appt): Promise<string> {
    fake.appointments.set(a.appointment_id, a);
    await sql`update smile_connect_connections set api_near_pull_at = null where clinic_id = ${clinicId}`;
    await link.pullSmileConnect(clinicId, "cerca");
    const [row] = await sql`select id from appointments where external_id = ${`sc:${a.appointment_id}`} and status = 'confirmado'`;
    return row.id;
  }
  const changes = (action: string) => sql`select status, request, before, error from smile_connect_changes where clinic_id = ${clinicId} and action = ${action} order by created_at`;

  beforeAll(async () => {
    const db = await scratchDatabase(url!, "turnia_smile_extras_test");
    await resetTestDatabase(db);
    for (const [k, v] of Object.entries({ DATABASE_URL: db, AGENT_TOOLS_SECRET: secret, SESSION_SECRET: "test-session", APP_URL: "https://turnia.test",
      SMILE_CONNECT_API_URL: API, SMILE_CHAT_WAIT_MS: "0", SMILE_CONNECT_WRITES: "on" })) vi.stubEnv(k, v);
    vi.stubGlobal("fetch", fakeFetch);
    ({ sql } = await import("@/lib/db"));
    ({ POST: handler } = await import("@/app/api/agent/tools/[name]/route"));
    link = await import("@/lib/smile-connect-link");
    push = await import("@/lib/smile-connect-push");
    [{ id: clinicId }] = await sql`insert into clinics (name, specialty, is_demo, retained_at) values ('Consultorio Smile extras', 'Odontología', true, now()) returning id`;
    [{ id: mariano }] = await sql`insert into professionals (clinic_id, full_name, specialty) values (${clinicId}, 'Dr. Mariano Prueba', 'Odontología') returning id`;
    [{ id: emilia }] = await sql`insert into professionals (clinic_id, full_name, specialty) values (${clinicId}, 'Dra. Emilia Ficticia', 'Odontología') returning id`;
    await sql`insert into schedules (professional_id, weekday, start_time, end_time) select p, d, '09:00', '18:00' from unnest(${[mariano, emilia]}::uuid[]) p, generate_series(0, 6) d`;
    [{ id: consult }] = await sql`insert into appointment_types (clinic_id, name, specialty, duration_min) values (${clinicId}, 'Consulta', 'Odontología', 30) returning id`;
    fake.patients.set(5101, { patient_id: 5101, name: "Juana", surname: "Ficticia", id_number: "30222333", email: null, phone_country_code: "54", phone_number: "1100007001",
      birth_day: null, sex: null, address: null, medical_insurance_name: null, medical_insurance_plan: null, medical_insurance_number: null });
    await tool("registrar_paciente", { nombre_completo: "Juana Ficticia", dni: "30222333", cobertura: "Particular" });
    [{ id: juana }] = await sql`select id from patients where clinic_id = ${clinicId} and dni = '30222333'`;
    await link.saveSmileApiKey(clinicId, KEY);
    await link.setSmileMode(clinicId, "completa");
    expect((await sql`select count(*)::int as n from professionals where clinic_id = ${clinicId} and smile_professional_id is not null`)[0].n).toBe(2);
  }, 60000);

  beforeEach(() => {
    mocks.after.length = 0;
    fake.calls.length = 0;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await sql?.end();
  });

  describe("marcar confirmados", () => {
    it("apagado, confirmar con Sofi no toca Smile Connect", async () => {
      const id = await fromSmile(scAppt(93001, 3, "10:00", "10:30", { attendance: "Whatsapp Sent" }));
      fake.calls.length = 0;
      expect(await tool("confirmar_turno", { turno_id: id })).toMatchObject({ ok: true });
      await runAfter();
      expect(writes()).toEqual([]);
      expect((await sql`select smile_confirm from appointments where id = ${id}`)[0].smile_confirm).toBeNull();
    });

    it("prendido, el turno queda «Confirmado» en Smile Connect apenas el paciente le confirma a Sofi", async () => {
      await extras({ confirmations: true });
      const id = await fromSmile(scAppt(93002, 3, "11:00", "11:30", { attendance: "Whatsapp Sent" }));
      fake.calls.length = 0;
      expect(await tool("confirmar_turno", { turno_id: id })).toMatchObject({ ok: true });
      await runAfter();
      expect(writes()).toEqual([{ method: "PATCH", path: "/appointments/93002/confirmation", body: {
        attendance: "Confirmed", expected_start_date: at(3, "11:00"), expected_end_date: at(3, "11:30"),
      } }]);
      expect(fake.appointments.get(93002)!.attendance).toBe("Notified");
      expect((await sql`select smile_confirm from appointments where id = ${id}`)[0].smile_confirm).toBe("hecho");
      expect((await changes("confirmar")).map((c) => c.status)).toEqual(["hecho"]);
      // Volver a confirmar no repite nada.
      fake.calls.length = 0;
      await tool("confirmar_turno", { turno_id: id });
      await runAfter();
      expect(writes()).toEqual([]);
    });

    it("si en Smile Connect el turno cambió de horario, no lo marca y queda para revisar", async () => {
      const id = await fromSmile(scAppt(93003, 2, "10:00", "10:30"));
      fake.appointments.get(93003)!.start_date = at(2, "12:00");
      fake.appointments.get(93003)!.end_date = at(2, "12:30");
      fake.calls.length = 0;
      await tool("confirmar_turno", { turno_id: id });
      await runAfter();
      expect(writes()).toEqual([]);
      expect((await sql`select smile_confirm, smile_confirm_error from appointments where id = ${id}`)[0]).toMatchObject({
        smile_confirm: "revisar", smile_confirm_error: expect.stringContaining("otro horario"),
      });
    });

    it("en «Escritura de prueba» solo lo anota; la vuelta de cada 10 minutos retoma lo pendiente", async () => {
      const id = await fromSmile(scAppt(93004, 2, "14:00", "14:30"));
      await link.setSmileMode(clinicId, "sombra");
      try {
        await tool("confirmar_turno", { turno_id: id });
        mocks.after.length = 0; // No corre enseguida: lo levanta la escritura automática.
        fake.calls.length = 0;
        await push.pushPendingSmile(clinicId);
        expect(writes()).toEqual([]);
        expect((await sql`select smile_confirm from appointments where id = ${id}`)[0].smile_confirm).toBe("sombra");
        expect((await changes("confirmar")).at(-1)).toMatchObject({ status: "sombra", request: { appointment_id: 93004, attendance: "Confirmed" } });
      } finally {
        await link.setSmileMode(clinicId, "completa");
      }
    });
  });

  describe("datos del paciente", () => {
    it("lo que el paciente le da a Sofi completa su ficha de Smile Connect, con lo de antes anotado", async () => {
      await extras({ patientUpdates: true });
      expect(await tool("registrar_paciente", { nombre_completo: "Juana Ficticia", cobertura: "OSDE", plan: "310", numero_afiliado: "6123456", email: "juana@example.com" })).toMatchObject({ ok: true });
      expect((await sql`select smile_push_fields from patients where id = ${juana}`)[0].smile_push_fields).toEqual(["coverage", "coverage_plan", "email", "member_number"]);
      const r = await push.pushPendingSmile(clinicId);
      expect(r).toMatchObject({ pacientes_actualizados: 1 });
      expect(writes()).toEqual([{ method: "PATCH", path: "/patients/5101", body: {
        email: "juana@example.com", medical_insurance_name: "OSDE", medical_insurance_plan: "310", medical_insurance_number: "6123456",
      } }]);
      expect(fake.patients.get(5101)).toMatchObject({ email: "juana@example.com", medical_insurance_name: "OSDE" });
      expect((await sql`select smile_push_fields from patients where id = ${juana}`)[0].smile_push_fields).toEqual([]);
      expect((await changes("editar_paciente")).at(-1)).toMatchObject({ status: "hecho", before: { email: null, medical_insurance_name: null } });
    });

    it("no pisa lo que recepción cambió allá desde la última lectura", async () => {
      // Lo último que Turnia vio de Smile Connect, y después recepción cambia el mail allá.
      const seen = (await import("@/lib/smile-connect-patient-patch")).smileSeenOf(fake.patients.get(5101) as never);
      await sql`update patient_external_ids set smile_data = ${sql.json(seen)} where clinic_id = ${clinicId} and external_id = 'sc:5101'`;
      fake.patients.get(5101)!.email = "recepcion@example.com";
      await tool("registrar_paciente", { nombre_completo: "Juana Ficticia", email: "otra@example.com" });
      fake.calls.length = 0;
      await push.pushPendingSmile(clinicId);
      expect(writes()).toEqual([]);
      expect(fake.patients.get(5101)!.email).toBe("recepcion@example.com");
      expect((await changes("editar_paciente")).at(-1)).toMatchObject({ status: "revisar", error: expect.stringContaining("mail") });
    });

    it("lo que trae la sincronización no vuelve a Smile Connect, y apagado no marca nada", async () => {
      await sql.begin(async (tx) => {
        await tx`select set_config('turnia.smile_quiet', 'on', true)`;
        await tx`update patients set address = 'Dirección de Smile Connect' where id = ${juana}`;
      });
      expect((await sql`select smile_push_fields from patients where id = ${juana}`)[0].smile_push_fields).toEqual([]);
      await extras({ patientUpdates: false });
      await sql`update patients set address = 'Otra dirección' where id = ${juana}`;
      expect((await sql`select smile_push_fields from patients where id = ${juana}`)[0].smile_push_fields).toEqual([]);
    });
  });

  describe("turnos con dos profesionales", () => {
    it("apagado, Sofi pasa a recepción el cambio de un turno con dos profesionales", async () => {
      await extras();
      const id = await fromSmile(scAppt(93101, 1, "10:00", "11:00", { professional_ids: [334, 335], notes: "Consulta" }));
      expect((await sql`select second_professional_id from appointments where id = ${id}`)[0].second_professional_id).toBe(emilia);
      fake.calls.length = 0;
      const r = await tool("reprogramar_turno", { turno_id: id, nuevo_inicio: at(1, "15:00") });
      expect(r).toMatchObject({ ok: false, pendiente_recepcion: true, error: "Recepción coordina el cambio de esta visita combinada." });
      await runAfter();
      expect(writes()).toEqual([]);
    });

    it("prendido, Sofi lo mueve con los dos profesionales y lo verifica en Smile Connect", async () => {
      await extras({ twoProfessionals: true });
      const [{ id }] = await sql`select id from appointments where external_id = 'sc:93101' and status = 'confirmado'`;
      const r = await tool("reprogramar_turno", { turno_id: id, nuevo_inicio: at(1, "15:00") });
      expect(r).toMatchObject({ ok: false, pendiente_confirmacion: true });
      mocks.after.length = 0;
      fake.calls.length = 0;
      await push.pushPendingSmile(clinicId, id);
      expect(writes()).toEqual([{ method: "PATCH", path: "/appointments/93101", body: {
        professional_ids: [334, 335], box_id: 189, start_date: at(1, "15:00"), end_date: at(1, "16:00"),
      } }]);
      // Smile Connect consultó la disponibilidad de los dos.
      expect(new Set(fake.calls.filter((c) => c.path === "/availability").map((c) => c.method))).toEqual(new Set(["GET"]));
      expect(fake.appointments.get(93101)).toMatchObject({ professional_ids: [334, 335], start_date: at(1, "15:00") });
      const [moved] = await sql`select status, professional_id, second_professional_id, starts_at from appointments where external_id = 'sc:93101'`;
      expect(moved).toMatchObject({ status: "confirmado", professional_id: mariano, second_professional_id: emilia });
      expect(new Date(moved.starts_at).toISOString()).toBe(at(1, "15:00"));
    });

    it("no lo mueve si el segundo profesional está ocupado en Smile Connect", async () => {
      const [{ id }] = await sql`select id from appointments where external_id = 'sc:93101' and status = 'confirmado'`;
      fake.appointments.set(93199, { ...scAppt(93199, 1, "17:00", "17:30"), patient_id: 9999, professional_ids: [335], box_id: 190 });
      try {
        await tool("reprogramar_turno", { turno_id: id, nuevo_inicio: at(1, "17:00") });
        mocks.after.length = 0;
        fake.calls.length = 0;
        await push.pushPendingSmile(clinicId, id);
        expect(writes()).toEqual([]);
        expect(fake.appointments.get(93101)!.start_date).toBe(at(1, "15:00"));
      } finally {
        fake.appointments.delete(93199);
      }
    });

    it("prendido, Sofi también lo cancela", async () => {
      const [{ id }] = await sql`select id from appointments where external_id = 'sc:93101' and status = 'confirmado'`;
      await tool("cancelar_turno", { turno_id: id });
      mocks.after.length = 0;
      fake.calls.length = 0;
      await push.pushPendingSmile(clinicId, id);
      expect(writes()).toEqual([{ method: "POST", path: "/appointments/93101/cancel", body: undefined }]);
      expect((await sql`select status from appointments where id = ${id}`)[0].status).toBe("cancelado");
    });

    it("un turno con dos profesionales cargado en Turnia se crea en Smile Connect con los dos", async () => {
      const [{ id }] = await sql`
        insert into appointments (clinic_id, patient_id, professional_id, second_professional_id, appointment_type_id, starts_at, ends_at, status, source)
        values (${clinicId}, ${juana}, ${mariano}, ${emilia}, ${consult}, ${at(7, "10:00")}, ${at(7, "11:00")}, 'confirmado', 'panel') returning id`;
      expect((await sql`select smile_sync from appointments where id = ${id}`)[0].smile_sync).toBe("pendiente");
      fake.calls.length = 0;
      await push.pushPendingSmile(clinicId);
      expect(writes()).toEqual([expect.objectContaining({ method: "POST", path: "/appointments", body: expect.objectContaining({ professional_ids: [334, 335], box_id: 189 }) })]);
      const [row] = await sql`select smile_sync, external_id from appointments where id = ${id}`;
      expect(row.smile_sync).toBe("ok");
      expect(fake.appointments.get(Number(row.external_id.slice(3)))!.professional_ids).toEqual([334, 335]);
    });

    it("apagado, ese mismo alta queda para que la cargue recepción", async () => {
      await extras();
      const [{ id }] = await sql`
        insert into appointments (clinic_id, patient_id, professional_id, second_professional_id, appointment_type_id, starts_at, ends_at, status, source)
        values (${clinicId}, ${juana}, ${mariano}, ${emilia}, ${consult}, ${at(8, "10:00")}, ${at(8, "11:00")}, 'confirmado', 'panel') returning id`;
      fake.calls.length = 0;
      await push.pushPendingSmile(clinicId);
      expect(writes()).toEqual([]);
      expect((await sql`select smile_sync, smile_error from appointments where id = ${id}`)[0]).toMatchObject({
        smile_sync: "revisar", smile_error: expect.stringContaining("dos profesionales"),
      });
    });
  });

  describe("Smile Connect pide esperar", () => {
    it("el paciente con un pedido pendiente recibe un aviso de demora, una sola vez, y recepción una tarea", async () => {
      const [{ id }] = await sql`
        insert into appointments (clinic_id, patient_id, professional_id, appointment_type_id, starts_at, ends_at, status, source,
          smile_deferred, smile_sync, smile_reply_phone)
        values (${clinicId}, ${juana}, ${mariano}, ${consult}, ${at(9, "10:00")}, ${at(9, "10:30")}, 'pendiente', 'whatsapp',
          true, 'pendiente', '5491100007001') returning id`;
      const notices = () => sql`select body from clinic_notices where appointment_id = ${id} and kind = 'smile_paciente'`;
      const tasks = () => sql`select id from tasks where clinic_id = ${clinicId} and details like ${`Pedido ${id} %`}`;
      try {
        // Una espera corta (un 429 por minuto) no le escribe al paciente.
        await sql`update smile_connect_connections set api_retry_at = now() + interval '5 minutes' where clinic_id = ${clinicId}`;
        expect(await push.pushPendingSmile(clinicId)).toHaveProperty("reintentar_en");
        expect(await notices()).toHaveLength(0);

        // El 9/12: «Retry-After: 86400» con el cupo agotado.
        await sql`update smile_connect_connections set api_retry_at = now() + interval '7 hours' where clinic_id = ${clinicId}`;
        fake.calls.length = 0;
        mocks.after.length = 0;
        mocks.axel.length = 0;
        await push.pushPendingSmile(clinicId);
        await push.pushPendingSmile(clinicId);
        await runAfter();
        // A Axel (admin, 0022) le llega un aviso, uno solo (10/12/2026).
        expect(mocks.axel).toHaveLength(1);
        expect(mocks.axel[0]).toMatch(/Smile Connect demorado[^]*Pedidos: 1/);
        const sent = await notices();
        expect(sent).toHaveLength(1);
        expect(sent[0].body).toContain("Recibimos tu pedido de turno para el");
        expect(sent[0].body).toContain("te confirmamos por este WhatsApp");
        expect(await tasks()).toHaveLength(1);
        expect(fake.calls).toEqual([]);
        expect((await sql`select status, smile_sync from appointments where id = ${id}`)[0]).toEqual({ status: "pendiente", smile_sync: "pendiente" });
      } finally {
        await sql`update smile_connect_connections set api_retry_at = null where clinic_id = ${clinicId}`;
        await sql`delete from clinic_notices where appointment_id = ${id}`;
        await sql`delete from appointments where id = ${id}`;
      }
    });
  });
});
