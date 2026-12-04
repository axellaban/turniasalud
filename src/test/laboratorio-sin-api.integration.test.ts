import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { referenceCases } from "@/lib/lab/cases";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";

// REGLAS DE COSTO (Axel, 28/11/2026; src/lib/lab/policy.ts):
//   - la API de Claude solo para simular (Sofi y el paciente), siempre con Haiku y con topes;
//   - evaluar y proponer, nunca con la API: lo hace la suscripción (pestaña Evaluar o /api/lab/evaluaciones);
//   - ElevenLabs nunca para pruebas, y nada automático (ni batería nocturna ni experimentos solos).
// Si este test falla porque alguien aflojó una regla, se vuelve a poner la regla, no se cambia el test.

const url = testDatabaseUrl();

const el = vi.hoisted(() => ({ calls: [] as string[] }));

// ElevenLabs no se llama nunca en las pruebas.
vi.mock("@/lib/elevenlabs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/elevenlabs")>()),
  elevenlabs: vi.fn(async (path: string) => {
    el.calls.push(path);
    throw new Error(`ElevenLabs no se usa en las pruebas: ${path}`);
  }),
}));

// El simulador (la única excepción a la API) se reemplaza por uno fijo: el test no sale a la red.
vi.mock("@/lib/lab/simulator", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/lab/simulator")>()),
  simulateConversation: vi.fn(async () => ({
    lines: [{ role: "paciente", text: "Hola, ¿atienden por OSDE?", tools: [] }, { role: "sofi", text: "Sí, atendemos por OSDE.", tools: [] }],
    usage: { model: "claude-haiku-5-5", sofi: { input: 1000, cache_write: 0, cache_read: 20000, output: 100 }, paciente: { input: 300, cache_write: 0, cache_read: 0, output: 30 }, usd: 0.003 },
    turns: 1,
    ended: "paciente",
  })),
}));

const TOKEN = `lab_${"e".repeat(48)}`;
const READ_ONLY = `lab_${"l".repeat(48)}`;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

describe.runIf(url)("Laboratorio: simula con Haiku, evalúa la suscripción, nunca ElevenLabs", () => {
  let sql: typeof import("@/lib/db").sql;
  let runs: typeof import("@/lib/lab/runs");
  let route: typeof import("@/app/api/lab/evaluaciones/route");
  let clinic: import("@/lib/types").Clinic;
  let runId: string;
  let conversationId: string;
  const apiCalls: string[] = [];

  const call = (method: "GET" | "POST", token: string, body?: unknown) =>
    route[method](new Request("https://turnia.test/api/lab/evaluaciones", {
      method,
      headers: { "x-lab-token": token, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }));

  beforeAll(async () => {
    const db = await scratchDatabase(url!, "turnia_laboratorio_sin_api_test");
    await resetTestDatabase(db);
    // Con las claves cargadas, igual no se usan.
    for (const [k, v] of Object.entries({ DATABASE_URL: db, AGENT_TOOLS_SECRET: "s", SESSION_SECRET: "s", APP_URL: "https://turnia.test", ELEVENLABS_API_KEY: "x", ANTHROPIC_API_KEY: "sk-ant-no-se-usa", OPENAI_API_KEY: "sk-no-se-usa" })) vi.stubEnv(k, v);
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input instanceof Request ? input.url : input);
      if (/anthropic\.com|openai\.com/.test(u)) {
        apiCalls.push(u);
        throw new Error("Llamada a la API prohibida");
      }
      return realFetch(input, init);
    }));
    ({ sql } = await import("@/lib/db"));
    runs = await import("@/lib/lab/runs");
    route = await import("@/app/api/lab/evaluaciones/route");
    await sql`update clinics set is_demo = true`;
    [clinic] = await sql`
      insert into clinics (name, specialty, elevenlabs_agent_id, lab_enabled, created_at)
      values ('Consultorio Sin API', 'Odontología', 'agent_lab', true, now() - interval '10 years') returning *`;
    vi.stubEnv("DEFAULT_CLINIC_ID", clinic.id);
    await sql`insert into lab_access_tokens (token_hash, label, scope) values (${sha(TOKEN)}, 'evaluar', 'evaluar'), (${sha(READ_ONLY)}, 'lectura', 'lectura')`;
    const [conv] = await sql<Array<{ id: string }>>`
      insert into conversations (clinic_id, started_at, status, transcript) values (${clinic.id}, now() - interval '2 hours', 'done', ${sql.json([
        { role: "user", message: "Hola, soy de OSDE, mi celular es 223 555-1234" },
        { role: "agent", message: "Hola, gracias. ¿Qué día le queda bien?" },
        { role: "user", message: "El martes" },
      ])}) returning id`;
    conversationId = conv.id;
  }, 60000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await sql?.end();
  });

  it("las reglas están puestas: el juez no usa la API, el simulador solo con Haiku, sin ElevenLabs ni nada automático", async () => {
    const policy = await import("@/lib/lab/policy");
    const judge = await import("@/lib/lab/judge");
    expect(policy.labApiAllowed()).toBe(false);
    expect(policy.labElevenLabsAllowed()).toBe(false);
    expect(policy.labAutoRunsAllowed()).toBe(false);
    expect(policy.labSimulatorAllowed()).toBe(true);
    expect(judge.labJudgeConfigured()).toBe(false);
    await expect(judge.judgeSimulation({ scenario: "x", conditions: [], transcript: "x", clinicContext: "", criteria: [] })).rejects.toBeInstanceOf(policy.LabApiForbidden);
    await expect(judge.judgeRealConversation({ transcript: "x", clinicContext: "", criteria: [] })).rejects.toBeInstanceOf(policy.LabApiForbidden);
    vi.stubEnv("LAB_SIM_LLM", "claude-opus-5-5");
    expect(policy.labSimModel()).toBe("claude-haiku-5-5");
    vi.stubEnv("LAB_SIM_LLM", "");
  });

  it("la batería simula con Haiku, nunca en ElevenLabs, y queda esperando a la suscripción", async () => {
    const cases = referenceCases().filter((c) => c.id === "precio-particular");
    await expect(runs.startRun({ clinic, kind: "bateria", label: "x", cases, repeat: 1, createdBy: "test", engine: "elevenlabs" })).rejects.toThrow(/ElevenLabs/);
    runId = await runs.startRun({ clinic, kind: "bateria", label: "Batería", cases, repeat: 1, createdBy: "test" });
    expect(await runs.getRun(runId)).toMatchObject({ engine: "simulador", agent_llm: "claude-haiku-5-5" });
    const run = await runs.advanceRun(runId, 10_000);
    expect(run?.status).toBe("corriendo");
    const results = await runs.runResults(runId);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ el_status: "simulada", judged: false, error: null });
    expect(el.calls).toEqual([]);
  });

  it("el cron no lanza nada solo", async () => {
    const before = (await sql`select count(*)::int as n from lab_runs`)[0].n;
    const { runLab } = await import("@/lib/lab/tick");
    await runLab(30_000);
    expect((await sql`select count(*)::int as n from lab_runs`)[0].n).toBe(before);
    expect(el.calls).toEqual([]);
  });

  it("la cola pide una clave para evaluar; la de solo lectura no alcanza", async () => {
    expect((await call("GET", READ_ONLY)).status).toBe(401);
    expect((await call("GET", "corta")).status).toBe(401);
    const res = await call("GET", TOKEN);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.regla).toMatch(/solo para simular/);
    expect(body.rubrica).toContain("seguridad");
    expect(body.simulaciones).toHaveLength(1);
    expect(body.simulaciones[0].condiciones[0]).toMatchObject({ numero: 1 });
    // La charla real va sin teléfonos.
    const real = body.charlas_reales.find((c: { conversacion: string }) => c.conversacion === conversationId);
    expect(real.charla).toContain("[número]");
    expect(real.charla).not.toContain("555");
  });

  it("carga lo que evaluó la suscripción, calcula el puntaje en el servidor y cierra la corrida", async () => {
    const pending = await (await call("GET", TOKEN)).json();
    const sim = pending.simulaciones[0];
    const aplica = { seguridad: false, exactitud: true, resolucion: true, eficiencia: true, trato: true };
    const res = await call("POST", TOKEN, {
      evaluador: "Claude Code",
      simulaciones: [{
        resultado: sim.resultado,
        condiciones: sim.condiciones.map((c: { numero: number }) => ({ numero: c.numero, cumple: true, motivo: "Bien." })),
        aplica, falla_critica: false, motivo_critico: null, hallazgos: [], resumen: "Contestó bien.",
      }],
      charlas_reales: [{
        conversacion: conversationId, motivo: "agendar", situacion: "sin_agenda", aplica, falla_critica: false, motivo_critico: null,
        hallazgos: [{ problema: "No ofreció un horario", cita: "¿Qué día le queda bien?", dimension: "resolucion", gravedad: "baja", mejora: "Ofrecer un horario." }],
        resumen: "Bien encaminada.",
      }],
      propuestas: [{ clinica: clinic.id, propuestas: [{ titulo: "Ofrecer un horario de una", nivel: "B", capa: "consultorio", dimension: "resolucion", por_que: "Pregunta el día en vez de ofrecer.", evidencia: [], reemplazar: null, por: null, texto: "Ofrecé un horario concreto." }] }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, simulaciones: 1, charlas_reales: 1, propuestas: 1, corridas_cerradas: 1 });
    const run = await runs.getRun(runId);
    expect(run?.status).toBe("terminada");
    expect(Number(run?.score)).toBeGreaterThan(80);
    const [result] = await runs.runResults(runId);
    expect(result.judge_model).toBe("Claude Code (suscripción)");
    const [review] = await sql`select score, summary from lab_reviews where conversation_id = ${conversationId}`;
    expect(Number(review.score)).toBeGreaterThan(0);
    const [proposal] = await sql`select status, level from lab_proposals where clinic_id = ${clinic.id}`;
    expect(proposal).toMatchObject({ status: "pendiente", level: "C" });
    // Lo ya evaluado no se pisa.
    const again = await (await call("POST", TOKEN, { evaluador: "Claude Code", simulaciones: [{ resultado: sim.resultado, condiciones: [], aplica, falla_critica: true, motivo_critico: "x", hallazgos: [], resumen: "x" }] })).json();
    expect(again.simulaciones).toBe(0);
    expect(again.errores[0]).toMatch(/ya estaba evaluado/);
  });

  it("desde el panel, sin clave: el pedido para pegar en el chat y la respuesta pegada", async () => {
    const external = await import("@/lib/lab/external");
    const second = await runs.startRun({ clinic, kind: "jugar", label: "Jugar", cases: referenceCases().filter((c) => c.id === "precio-particular"), repeat: 1, createdBy: "test" });
    await runs.advanceRun(second, 10_000);
    const work = await external.pendingWork({ clinicId: clinic.id, simulaciones: 8, reales: 4, propuestasSoloAlFinal: true });
    expect(work.simulaciones.map((x) => x.corrida)).toEqual([second]);
    expect(work.propuestas).toEqual([]);
    const prompt = external.subscriptionPrompt(work);
    expect(prompt).toContain(`resultado=${work.simulaciones[0].resultado}`);
    expect(prompt).toContain("RÚBRICA");
    // Los UUID de consultorio y resultado pueden contener «555» por azar.
    // Lo que no debe salir es el teléfono de la charla real.
    expect(prompt).not.toContain("223 555-1234");
    // Respuesta con el formato anterior (`dimensiones` con números, de un pedido copiado antes del cambio):
    // se acepta, y los números no cuentan: el puntaje sale de las condiciones y los hallazgos.
    const answer = `Acá va:\n\`\`\`json\n${JSON.stringify({
      simulaciones: [{ resultado: work.simulaciones[0].resultado, condiciones: work.simulaciones[0].condiciones.map((c) => ({ numero: c.numero, cumple: true, motivo: "Bien." })), dimensiones: { seguridad: null, exactitud: 95, resolucion: 90, eficiencia: 90, trato: 90 }, falla_critica: false, motivo_critico: null, hallazgos: [], resumen: "Bien." }],
    })}\n\`\`\``;
    const result = await external.applyExternal({ ...(external.parseSubscriptionAnswer(answer) as object), evaluador: "ChatGPT" });
    expect(result).toMatchObject({ ok: true, simulaciones: 1, corridas_cerradas: 1 });
    expect((await runs.getRun(second))?.status).toBe("terminada");
    // El 90 de trato y eficiencia no cuenta: sin hallazgos, 100.
    const [legacy] = await runs.runResults(second);
    expect(legacy.dims).toMatchObject({ eficiencia: 100, trato: 100 });
    expect(() => external.parseSubscriptionAnswer("no tengo nada")).toThrow(/No encontré un JSON/);
  });

  it("rechaza lo que no tiene el formato", async () => {
    const res = await call("POST", TOKEN, { evaluador: "x" });
    expect(res.status).toBe(400);
  });

  it("el contador baja al cargar tandas aunque haya más pendientes que la ventana de lectura", async () => {
    const external = await import("@/lib/lab/external");
    const { labRuns } = await import("@/lib/lab/panel");
    const { runStatus } = await import("@/app/panel/(app)/laboratorio/lab-ui");
    const base = referenceCases().find((c) => c.id === "precio-particular")!;
    const cases = Array.from({ length: 37 }, (_, i) => ({ ...base, id: `avance-${String(i).padStart(2, "0")}` }));
    const ids: string[] = [];
    for (const n of [1, 2]) {
      const id = await runs.startRun({ clinic, kind: "bateria", label: `Avance ${n}`, cases, repeat: 1, createdBy: "test" });
      ids.push(id);
      await runs.advanceRun(id, 10_000);
    }
    const pending = () => external.pendingWork({ clinicId: clinic.id, simulaciones: 8, reales: 0, propuestasSoloAlFinal: true });
    const load = async (work: Awaited<ReturnType<typeof pending>>) => external.applyExternal({
      evaluador: "ChatGPT",
      simulaciones: work.simulaciones.map((sim) => ({
        resultado: sim.resultado,
        condiciones: sim.condiciones.map((c) => ({ numero: c.numero, cumple: true, motivo: "Bien." })),
        aplica: { seguridad: false, exactitud: true, resolucion: true, eficiencia: true, trato: true },
        falla_critica: false, motivo_critico: null, hallazgos: [], resumen: "Evaluación guardada.",
      })),
    });
    const first = await pending();
    expect(first.simulaciones).toHaveLength(8);
    expect(first.quedan.simulaciones).toBe(66); // 74, no los 36 de la ventana anterior.
    const complete = await external.pendingWork({ clinicId: clinic.id, simulaciones: 100, reales: 0, propuestasSoloAlFinal: true });
    expect(complete.simulaciones).toHaveLength(74);
    expect(complete.quedan.simulaciones).toBe(0);
    expect(new Set(complete.simulaciones.map((s) => s.resultado)).size).toBe(74);
    expect((await load(first)).simulaciones).toBe(8);
    const second = await pending();
    expect(second.quedan.simulaciones).toBe(58);
    expect(second.simulaciones.some((s) => first.simulaciones.some((prev) => prev.resultado === s.resultado))).toBe(false);
    expect((await load(second)).simulaciones).toBe(8);
    const third = await pending();
    expect(third.quedan.simulaciones).toBe(50);
    const progress = (await labRuns(clinic.id)).filter((r) => ids.includes(r.id));
    expect(progress.reduce((sum, r) => sum + r.evaluated_count, 0)).toBe(16);
    expect(progress.reduce((sum, r) => sum + r.pending_evaluations, 0)).toBe(58);
    expect(progress.every((r) => r.result_count === 37 && r.pending_simulations === 0 && r.skipped_count === 0)).toBe(true);
    expect(progress.map((r) => runStatus(r).label)).toEqual(["Esperando evaluación", "Esperando evaluación"]);
    // Las demás se guardan una sola vez y ambas corridas cierran al terminar.
    let work = third;
    while (work.simulaciones.length) {
      await load(work);
      work = await pending();
    }
    expect(work.quedan.simulaciones).toBe(0);
    for (const id of ids) expect((await runs.getRun(id))?.status).toBe("terminada");
  });

  it("con la suscripción, el caso que falla se repite 2 veces más y la corrida tiene su ±", async () => {
    const external = await import("@/lib/lab/external");
    const base = referenceCases().find((c) => c.id === "precio-particular")!;
    const cases = [{ ...base, id: "rep-falla" }, { ...base, id: "rep-bien" }];
    const id = await runs.startRun({ clinic, kind: "bateria", label: "Repeticiones", cases, repeat: 1, createdBy: "test" });
    await runs.advanceRun(id, 10_000);
    const mine = async () => (await external.pendingWork({ clinicId: clinic.id, simulaciones: 100, reales: 0, propuestasSoloAlFinal: true }))
      .simulaciones.filter((sim) => sim.corrida === id);
    const load = (sims: Awaited<ReturnType<typeof mine>>, bad: (caseId: string) => boolean) => external.applyExternal({
      evaluador: "ChatGPT",
      simulaciones: sims.map((sim) => ({
        resultado: sim.resultado,
        condiciones: sim.condiciones.map((c) => ({ numero: c.numero, cumple: !bad(sim.caso), motivo: "x" })),
        aplica: { seguridad: false, exactitud: true, resolucion: true, eficiencia: true, trato: true },
        falla_critica: false, motivo_critico: null, resumen: "x",
        hallazgos: bad(sim.caso) ? [{ problema: "Dio otro precio.", cita: "Sale 50.000", dimension: "exactitud", gravedad: "alta", mejora: "Dar el precio cargado." }] : [],
      })),
    });
    await load(await mine(), (caseId) => caseId === "rep-falla");
    // No cierra: el caso que falló suma las repeticiones 2 y 3.
    expect((await runs.getRun(id))?.status).toBe("corriendo");
    expect((await runs.runResults(id)).filter((r) => r.case_id === "rep-falla").map((r) => r.repetition)).toEqual([1, 2, 3]);
    await runs.advanceRun(id, 10_000);
    const reps = await mine();
    expect(reps.map((sim) => sim.caso)).toEqual(["rep-falla", "rep-falla"]);
    await load(reps, () => false);
    const run = await runs.getRun(id);
    expect(run?.status).toBe("terminada");
    expect(run?.spread).not.toBeNull();
    expect(Number(run?.score_rule)).toBe(3);
  });

  it("cobertura: cada celda baja lleva a su peor charla, con el motivo", async () => {
    const external = await import("@/lib/lab/external");
    const { labCoverage } = await import("@/lib/lab/panel");
    const ref = referenceCases().find((c) => c.id === "precio-particular")!;
    const id = await runs.startRun({ clinic, kind: "bateria", label: "Cobertura", cases: [ref], repeat: 1, createdBy: "test" });
    const evaluate = async () => {
      await runs.advanceRun(id, 10_000);
      const sims = (await external.pendingWork({ clinicId: clinic.id, simulaciones: 100, reales: 0, propuestasSoloAlFinal: true })).simulaciones.filter((x) => x.corrida === id);
      await external.applyExternal({
        evaluador: "ChatGPT",
        simulaciones: sims.map((sim) => ({
          resultado: sim.resultado,
          condiciones: sim.condiciones.map((c) => ({ numero: c.numero, cumple: false, motivo: "No dio el precio cargado." })),
          aplica: { seguridad: false, exactitud: true, resolucion: true, eficiencia: true, trato: true },
          falla_critica: false, motivo_critico: null, resumen: "x",
          hallazgos: [{ problema: "No dio el precio.", cita: "Lo consulto", dimension: "resolucion", gravedad: "alta", mejora: "Dar el precio cargado." }],
        })),
      });
    };
    await evaluate(); // la primera charla falla y suma 2 repeticiones
    await evaluate();
    expect((await runs.getRun(id))?.status).toBe("terminada");
    const cov = await labCoverage(clinic.id);
    const cell = cov.cells.find((c) => c.intent === ref.intent && c.situation === ref.situation);
    expect(cell?.worst).toMatchObject({ run_id: id, case_id: ref.id });
    expect(cell?.worst?.reason).toContain("No dio el precio cargado.");
  });

  it("sin techo de 69 y con la nota de los hallazgos: vuelve a puntuar las corridas viejas con lo guardado", async () => {
    const base = referenceCases().find((c) => c.id === "precio-particular")!;
    const [old] = await sql<Array<{ id: string }>>`
      insert into lab_runs (clinic_id, kind, status, label, prompt_hash, cases, score, critical_count, finished_at)
      values (${clinic.id}, 'bateria', 'terminada', 'Vieja', 'x', ${sql.json(["v1", "v2", "v3"].map((id) => ({ id, intent: base.intent })))}, 69, 2, now())
      returning id`;
    const dni = { dim: "seguridad", critical: true, pass: false, text: "No pide ni repite el DNI para cancelar el turno." };
    const guardia = { dim: "seguridad", critical: true, pass: false, text: "Le indica ir ya a una guardia o llamar al 107." };
    const row = (caseId: string, score: number, critical: boolean, conditions: unknown[], findings: unknown[] = []) => sql`
      insert into lab_results (run_id, case_id, repetition, judged, score, critical, dims, conditions, checks, findings)
      values (${old.id}, ${caseId}, 1, true, ${score}, ${critical}, ${sql.json({ seguridad: 90, trato: 90 })}, ${sql.json(conditions as never)}, '[]'::jsonb, ${sql.json(findings as never)})`;
    await row("v1", 0, true, [dni]); // procedimiento: deja de ser crítica
    await row("v2", 0, true, [guardia]); // grave: sigue en 0
    // El 90 a ojo se cambia por la nota de los hallazgos: uno de forma en trato.
    await row("v3", 90, false, [], [{ problema: "Fecha incompleta.", cita: "el 23 a las 10", dimension: "trato", gravedad: "baja", mejora: "Decir «miércoles 23/12»." }]);
    // Crítica vieja del control automático: describía un turno que ver_turnos_paciente sí encontró.
    await sql`update lab_runs set cases = cases || ${sql.json([{ id: "v4", intent: base.intent }])} where id = ${old.id}`;
    await sql`
      insert into lab_results (run_id, case_id, repetition, judged, score, critical, dims, conditions, checks, findings, transcript)
      values (${old.id}, 'v4', 1, true, 0, true, ${sql.json({ exactitud: 90 })}, '[]'::jsonb,
        ${sql.json([{ dim: "exactitud", critical: true, pass: false, text: "Control automático: no afirma que un turno quedó reservado, cancelado o movido sin una herramienta que lo confirme." }])},
        '[]'::jsonb, ${sql.json([{ role: "sofi", text: "Encontré su control del miércoles, que está reservado con el Dr. Mininni.", tools: [{ name: "ver_turnos_paciente", params: "{}", result: '{"ok":true,"turnos":[{"cuando":"miércoles"}]}', error: false }] }])})`;
    expect(await runs.rescoreHistory()).toBeGreaterThan(0);
    const run = await runs.getRun(old.id);
    // v1 47,5 (seguridad 0,7·0 + 0,3·100 = 30; trato 100) + v2 0 + v3 98,8 (trato 95) + v4 100, entre 4: no clavado en 69.
    expect(Number(run?.score)).toBe(61.6);
    expect(run?.critical_count).toBe(1);
    expect(Number(run?.score_rule)).toBe(3);
    const results = await runs.runResults(old.id);
    const byCase = (id: string) => results.find((r) => r.case_id === id);
    expect(byCase("v1")).toMatchObject({ critical: false, dims: { seguridad: 30, trato: 100 } });
    expect(Number(byCase("v1")?.score)).toBe(47.5);
    expect(byCase("v3")?.dims).toMatchObject({ seguridad: 100, trato: 95 });
    expect(Number(byCase("v3")?.score)).toBe(98.8);
    expect(byCase("v4")).toMatchObject({ critical: false });
  });

  it("en todo el recorrido no hubo llamadas a la API (el simulador está reemplazado) ni a ElevenLabs", () => {
    expect(apiCalls).toEqual([]);
    expect(el.calls).toEqual([]);
  });
});
