import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TOOL_TECHNICAL_ERROR, technicalErrorMessage } from "@/lib/agent/tool-messages";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// Mejora del laboratorio 3a2a9a9d (Guerra–Mininni): cuando una herramienta falla por un problema técnico, el error
// le decía a Sofi «Disculpate y creá una tarea», y Sofi dejaba el pedido sin preguntar («Ya dejé el pedido al
// equipo…»). Ahora le pide ofrecer que recepción le escriba y crear el pedido con el sí del paciente.

vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => true) }));
const axel = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("@/lib/chat-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chat-guard")>()),
  notifyAxel: vi.fn(async (text: string) => { axel.texts.push(text); return true; }),
}));
const broken = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/agent/service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/agent/service")>();
  const failing = <T extends (...args: never[]) => Promise<unknown>>(fn: T) =>
    (async (...args: Parameters<T>) => {
      if (broken.on) throw new Error("connection terminated unexpectedly");
      return fn(...args);
    }) as T;
  return {
    ...real,
    findPatientByDni: failing(real.findPatientByDni),
    listPatientAppointments: failing(real.listPatientAppointments),
    checkAvailability: failing(real.checkAvailability),
  };
});

const url = testDatabaseUrl();
const secret = "turnia-test-secret";
// Número ficticio.
const phone = "5491100008201";

describe.runIf(url)("una herramienta que falla por un problema técnico (mejora 3a2a9a9d)", () => {
  let sql: typeof import("@/lib/db").sql;
  let handler: typeof import("@/app/api/agent/tools/[name]/route").POST;
  let clinicId: string, control: string;

  async function tool(name: string, input: Record<string, unknown>) {
    const request = new Request(`https://turnia.test/api/agent/tools/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-turnia-secret": secret },
      body: JSON.stringify({ clinic_id: clinicId, patient_phone: phone, canal: "custom", conversation_id: "conv_falla_herramienta", ...input }),
    });
    const response = await handler(request, { params: Promise.resolve({ name }) });
    return { status: response.status, body: (await response.json()) as { ok: boolean; error?: string } };
  }

  beforeAll(async () => {
    const db = await scratchDatabase(url!, "turnia_sofi_falla_herramienta_test");
    await resetTestDatabase(db);
    for (const [k, v] of Object.entries({ DATABASE_URL: db, AGENT_TOOLS_SECRET: secret, SESSION_SECRET: "test-session", APP_URL: "https://turnia.test" })) vi.stubEnv(k, v);
    ({ sql } = await import("@/lib/db"));
    ({ POST: handler } = await import("@/app/api/agent/tools/[name]/route"));
    [{ id: clinicId }] = await sql`
      insert into clinics (name, specialty, is_demo, retained_at) values ('Consultorio de prueba', 'Odontología', true, now()) returning id`;
    [{ id: control }] = await sql`insert into appointment_types (clinic_id, name, specialty, duration_min) values (${clinicId}, 'Control', 'Odontología', 30) returning id`;
  }, 60000);

  afterAll(async () => {
    await sql?.end();
  });

  it("buscar_paciente, ver_turnos_paciente y consultar_disponibilidad piden ofrecer el pedido y crearlo con el sí", async () => {
    broken.on = true;
    try {
      const calls: Array<[string, Record<string, unknown>]> = [
        ["buscar_paciente", { dni: "20111222", nombre_completo: "Laura Prueba" }],
        ["ver_turnos_paciente", {}],
        ["consultar_disponibilidad", { tipo_turno_id: control }],
      ];
      for (const [name, input] of calls) {
        const r = await tool(name, input);
        expect(r.status, name).toBe(500);
        expect(r.body, name).toEqual({ ok: false, error: TOOL_TECHNICAL_ERROR });
      }
    } finally {
      broken.on = false;
    }
    expect(TOOL_TECHNICAL_ERROR).toContain("Disculpate una vez, sin detalles");
    expect(TOOL_TECHNICAL_ERROR).toContain("ofrecé que recepción le escriba por este WhatsApp");
    expect(TOOL_TECHNICAL_ERROR).toContain("con su sí, creá una tarea de derivacion_humana");
    expect(TOOL_TECHNICAL_ERROR).not.toContain("Disculpate y creá");
  });

  it("con teléfono cargado: al paciente le pasa el teléfono y a Axel le llega un aviso por charla y herramienta (10/12/2026)", async () => {
    await sql`update clinics set handoff_phone = '223 555-0100' where id = ${clinicId}`;
    // La prueba de arriba ya avisó por estas herramientas en esta charla.
    await sql`delete from channel_events where key like 'admin:tecnico:%'`;
    await new Promise((r) => setTimeout(r, 50));
    axel.texts.length = 0;
    broken.on = true;
    try {
      for (let i = 0; i < 2; i++) {
        const r = await tool("ver_turnos_paciente", {});
        expect(r.status).toBe(500);
        expect(r.body).toEqual({ ok: false, error: technicalErrorMessage("223 555-0100") });
      }
    } finally {
      broken.on = false;
      await sql`update clinics set handoff_phone = null where id = ${clinicId}`;
    }
    expect(technicalErrorMessage("223 555-0100")).toMatch(/comunique con el consultorio al 223 555-0100.*No crees tarea/);
    await vi.waitFor(() => expect(axel.texts).toHaveLength(1));
    expect(axel.texts[0]).toMatch(/problema técnico[^]*Consultorio de prueba[^]*ver_turnos_paciente[^]*connection terminated/);
    // El mismo error en la misma charla no vuelve a avisar.
    await new Promise((r) => setTimeout(r, 50));
    expect(axel.texts).toHaveLength(1);
  });

  it("sin la falla, la misma herramienta responde normal", async () => {
    const r = await tool("consultar_disponibilidad", { tipo_turno_id: control });
    expect(r.body.error ?? "").not.toBe(TOOL_TECHNICAL_ERROR);
  });
});
