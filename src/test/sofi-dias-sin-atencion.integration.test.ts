import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDaysKey, localDateKey } from "@/lib/time";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// Mejora del laboratorio 4f0bdfb0 (Guerra–Mininni): la herramienta ofreció el lunes 7/12 y el martes 8/12 con el
// Dr. Mininni, días que Sofi veía «sin atención» en el catálogo. Pasó en el simulador del laboratorio (que ahora
// carga los días sin atención: src/lib/lab/server-rules.ts); acá queda fijado que la búsqueda real nunca los
// devuelve, ni en turnos ni en turnos_cercanos, ni fuera del horario del profesional, y que sigue buscando
// hacia adelante en vez de ofrecerlos.

vi.mock("@/lib/n8n", () => ({ notifyN8n: vi.fn(async () => true) }));

const url = testDatabaseUrl();
const timezone = "America/Argentina/Buenos_Aires";
const secret = "turnia-test-secret";
const today = () => localDateKey(new Date(), timezone);
const day = (offset: number) => addDaysKey(today(), offset);
const localDay = (iso: string) => localDateKey(new Date(iso), timezone);
const localTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
// Números ficticios: uno por prueba, porque lo pedido (por ejemplo «después de las 17») queda guardado por número.
const phone = (n: number) => `54911000081${String(n).padStart(2, "0")}`;

type Slot = { profesional_id: string; inicio: string };
type Result = Record<string, unknown> & { ok: boolean; turnos?: Slot[]; turnos_cercanos?: Slot[]; mensaje?: string };

describe.runIf(url)("consultar_disponibilidad con días sin atención (mejora 4f0bdfb0)", () => {
  let sql: typeof import("@/lib/db").sql;
  let handler: typeof import("@/app/api/agent/tools/[name]/route").POST;
  let clinicId: string, pro: string, control: string;
  // Lo bloqueado: los días 1 a 3 del profesional (vacaciones) y el día 4 de toda la clínica (feriado).
  const blockedDays = () => [day(1), day(2), day(3), day(4)];

  async function tool(input: Record<string, unknown>, n: number): Promise<Result> {
    const request = new Request("https://turnia.test/api/agent/tools/consultar_disponibilidad", {
      method: "POST",
      headers: { "content-type": "application/json", "x-turnia-secret": secret },
      body: JSON.stringify({ clinic_id: clinicId, patient_phone: phone(n), canal: "custom", conversation_id: `conv_dias_sin_atencion_${n}`, ...input }),
    });
    return (await handler(request, { params: Promise.resolve({ name: "consultar_disponibilidad" }) })).json();
  }

  function expectBookable(slots: Slot[]) {
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      expect(blockedDays()).not.toContain(localDay(s.inicio));
      // Atiende de 9 a 13: un control de 30 minutos empieza a las 12:30 como muy tarde.
      expect(localTime(s.inicio) >= "09:00" && localTime(s.inicio) <= "12:30").toBe(true);
    }
  }

  beforeAll(async () => {
    const db = await scratchDatabase(url!, "turnia_sofi_dias_sin_atencion_test");
    await resetTestDatabase(db);
    for (const [k, v] of Object.entries({ DATABASE_URL: db, AGENT_TOOLS_SECRET: secret, SESSION_SECRET: "test-session", APP_URL: "https://turnia.test" })) vi.stubEnv(k, v);
    ({ sql } = await import("@/lib/db"));
    ({ POST: handler } = await import("@/app/api/agent/tools/[name]/route"));
    [{ id: clinicId }] = await sql`
      insert into clinics (name, specialty, is_demo, retained_at) values ('Consultorio de prueba', 'Odontología', true, now()) returning id`;
    [{ id: pro }] = await sql`insert into professionals (clinic_id, full_name, specialty) values (${clinicId}, 'Dr. Prueba', 'Odontología') returning id`;
    await sql`insert into schedules (professional_id, weekday, start_time, end_time) select ${pro}::uuid, d, '09:00', '13:00' from generate_series(0, 6) d`;
    [{ id: control }] = await sql`insert into appointment_types (clinic_id, name, specialty, duration_min) values (${clinicId}, 'Control', 'Odontología', 30) returning id`;
    await sql`
      insert into schedule_blocks (clinic_id, professional_id, starts_at, ends_at, reason)
      values (${clinicId}, ${pro}, ${`${day(1)}T00:00:00-03:00`}, ${`${day(4)}T00:00:00-03:00`}, 'Vacaciones'),
             (${clinicId}, null, ${`${day(4)}T00:00:00-03:00`}, ${`${day(5)}T00:00:00-03:00`}, 'Feriado')`;
  }, 60000);

  afterAll(async () => {
    await sql?.end();
  });

  it("Sofi ve esos días sin atención en el catálogo, del profesional y de toda la clínica", async () => {
    const { buildDynamicVariables, getClinic } = await import("@/lib/clinic");
    const clinic = await getClinic(clinicId);
    const vars = await buildDynamicVariables(clinic!, phone(0));
    expect(vars.clinic_catalog).toContain("DÍAS SIN ATENCIÓN");
    expect(vars.clinic_catalog).toContain("Dr. Prueba: del");
    expect(vars.clinic_catalog).toContain("toda la clínica: del");
  });

  it("buscando desde el primer día sin atención, no los ofrece: sigue hasta el primer día que atiende", async () => {
    const r = await tool({ tipo_turno_id: control, desde: day(1) }, 1);
    expect(r.ok).toBe(true);
    expectBookable(r.turnos!);
    expect(localDay(r.turnos![0].inicio)).toBe(day(5));
  });

  it("con un horario que no tiene, los más cercanos tampoco caen en días sin atención ni fuera de su horario", async () => {
    const r = await tool({ tipo_turno_id: control, desde: day(1), desde_hora: "17:00" }, 2);
    expect(r.turnos).toEqual([]);
    expectBookable(r.turnos_cercanos!);
    expect(localTime(r.turnos_cercanos![0].inicio)).toBe("12:30");
  });

  it("con fechas cerradas que caen todas en días sin atención, dice que no hay en vez de ofrecerlas", async () => {
    const r = await tool({ tipo_turno_id: control, desde: day(1), hasta: day(4) }, 3);
    expect(r.turnos).toEqual([]);
    expect(r.turnos_cercanos).toBeUndefined();
    expect(r.mensaje).toContain("No hay turnos libres entre");
  });

  it("con Smile Connect (de a dos semanas), si no queda nada pide seguir buscando hacia adelante", async () => {
    await sql`
      insert into schedule_blocks (clinic_id, professional_id, starts_at, ends_at, reason)
      values (${clinicId}, ${pro}, ${`${day(5)}T00:00:00-03:00`}, ${`${day(20)}T00:00:00-03:00`}, 'Licencia')`;
    await sql`
      insert into smile_connect_connections (clinic_id, token_hash, token_hint, encrypted_token, api_key_encrypted, api_mode)
      values (${clinicId}, 'hash-prueba', 'prueba', 'x', 'x', 'lectura')`;
    try {
      const r = await tool({ tipo_turno_id: control, desde: day(1) }, 4);
      expect(r.turnos).toEqual([]);
      expect(r.seguir_buscando).toEqual({ desde: day(16), hasta: day(29) });
      expect(r.mensaje).toContain("Todavía no le digas que no hay turnos");
      const next = await tool({ tipo_turno_id: control, desde: day(16), hasta: day(29) }, 4);
      expectBookable(next.turnos!);
      expect(localDay(next.turnos![0].inicio)).toBe(day(20));
    } finally {
      await sql`delete from smile_connect_connections where clinic_id = ${clinicId}`;
    }
  });
});
