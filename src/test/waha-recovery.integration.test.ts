import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";
vi.mock("@/lib/chat-guard", () => ({ notifyAxel: vi.fn(async () => true) }));
const base = testDatabaseUrl();
const TOKEN = "token-easypanel-solo-test";
const own = { id: "clinica-test", clinicId: "00000000-0000-4000-8000-000000000111", phone: "5491155550376", url: "https://n8n-clinic-waha.panel.test", apiKey: "clave-waha-solo-test", webhookHmac: "firma-waha-solo-test", session: "default", enabled: true, revision: 1 };
let status: string, phone: string, capping: string, reachable: boolean, posted: number;
const calls: Array<{ url: string; method: string }> = [];
async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const u = new URL(String(input)), method = init.method ?? "GET";
  calls.push({ url: u.href, method });
  if (u.host === "panel.test") {
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer " + TOKEN);
    if (u.pathname.endsWith("listProjectsAndServices")) return Response.json({ services: [{ projectName: "n8n", name: "clinic-waha", type: "app", source: { image: "devlikeapro/waha@sha256:abc" }, resources: { memoryLimit: 768 } }] });
    if (u.pathname.endsWith("inspectAppService")) return Response.json({ env: "WAHA_API_KEY=secreto-que-no-se-guarda\nWAHA_NOWEB_WA_VERSION=2.3000.1050000000" });
    if (u.pathname.endsWith("getMonitorTableData")) return Response.json([{ projectName: "n8n", serviceName: "clinic-waha", stats: { memory: { usage: 250 * 1048576 } } }]);
  }
  if (u.host === "web.whatsapp.com") return new Response('{"client_revision":1057788672}');
  if (u.host === "n8n-clinic-waha.panel.test") {
    expect(new Headers(init.headers).get("x-api-key")).toBe(own.apiKey);
    if (!reachable) throw new Error("Sin conexión");
    if (u.pathname === "/api/sessions/default/restart") {
      expect(method).toBe("POST"); posted++; return Response.json({ status: "STARTING" }, { status: 201 });
    }
    if (u.pathname === "/api/sessions/default") return Response.json({ status, me: { id: phone + "@c.us", pushName: "Nombre privado que no se guarda", messageCapping: { cappingStatus: capping }, reachoutTimelock: { isActive: false } }, engine: { engine: "NOWEB" } });
    if (u.pathname === "/api/server/version") return Response.json({ version: "2026.9.2" });
    if (u.pathname === "/api/server/status") return Response.json({ startTimestamp: Date.now() - 86400_000 });
  }
  throw new Error("Proveedor o acción no autorizados en la prueba: " + u.pathname);
}
describe.runIf(base)("diagnóstico y recuperación de WAHA con proveedores simulados", () => {
  let sql: typeof import("@/lib/db").sql;
  let health: typeof import("@/lib/waha-recovery");
  let radar: typeof import("@/lib/infra-radar");
  let route: typeof import("@/app/api/infra/waha-health/route");
  beforeAll(async () => {
    const db = await scratchDatabase(base!, "turnia_waha_recovery_test"); await resetTestDatabase(db);
    vi.stubEnv("DATABASE_URL", db); vi.stubEnv("EASYPANEL_API_URL", "https://panel.test/api"); vi.stubEnv("EASYPANEL_API_TOKEN", TOKEN);
    ({ sql } = await import("@/lib/db"));
    health = await import("@/lib/waha-recovery"); radar = await import("@/lib/infra-radar"); route = await import("@/app/api/infra/waha-health/route");
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date());
    vi.stubEnv("WAHA_CONNECTIONS", JSON.stringify([own])); vi.stubEnv("WAHA_CONNECTION_TRANSPORTS", "{}"); vi.stubEnv("WAHA_DEMO", ""); vi.stubEnv("WAHA_RECOVERY_DISABLED", "false");
    status = "WORKING"; phone = own.phone; capping = "NONE"; reachable = true; posted = 0; calls.length = 0;
    await sql`truncate infra_radar_state, infra_radar_events, infra_radar_samples`;
  });
  afterAll(async () => { vi.useRealTimers(); await (await import("@/lib/db")).closeDb(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  async function signal(text = "session:default - ECONNRESET", live = true) {
    await radar.ingestWahaLogs("n8n/clinic-waha", [{ text: "[" + new Date().toISOString() + "] " + text, level: "ERROR", live, observedAt: new Date().toISOString() }]);
  }
  async function failed() { status = "FAILED"; await signal(); return health.inspectWahaHealth(own.id, "recover"); }
  const advance = (ms = 30_000) => vi.setSystemTime(Date.now() + ms);
  it("los chequeos sanos no mutan WAHA y el diagnóstico no guarda claves ni teléfonos", async () => {
    expect(await health.inspectWahaHealth(own.id, "recover")).toMatchObject({ outcome: "healthy" });
    expect(calls.every(c => c.method === "GET")).toBe(true);
    await failed();
    const saved = JSON.stringify(await sql`select value from infra_radar_state where key like 'waha-recovery:%'`);
    for (const secret of [TOKEN, own.apiKey, own.phone, "secreto-que-no-se-guarda", "Nombre privado"]) expect(saved).not.toContain(secret);
    expect(saved).toContain("2.3000.1057788672"); expect(saved).toContain("250");
  });
  it("confirma dos veces y solo reinicia una sesión aunque lleguen solicitudes simultáneas", async () => {
    expect(await failed()).toMatchObject({ outcome: "observing" }); expect(posted).toBe(0);
    advance();
    await Promise.all(Array.from({ length: 3 }, () => health.inspectWahaHealth(own.id, "recover")));
    expect(posted).toBe(1);
    advance(120_000);
    expect(await health.inspectWahaHealth(own.id, "recover")).toMatchObject({ outcome: "manual" });
    expect(posted).toBe(1);
  });
  it("verifica la recuperación y limita dos intentos por hora entre incidentes", async () => {
    for (let i = 0; i < 3; i++) {
      status = "WORKING"; await health.inspectWahaHealth(own.id, "recover");
      advance(); await failed(); advance();
      const r = await health.inspectWahaHealth(own.id, "recover");
      expect(r.outcome).toBe(i < 2 ? "restarting" : "cooldown");
    }
    expect(posted).toBe(2);
    status = "WORKING"; await health.inspectWahaHealth(own.id, "recover");
    expect((await radar.radarOverview()).recovery?.[0].outcome).toBe("healthy");
    expect((await sql`select kind from infra_radar_events where kind = 'recovery_verified'`).length).toBeGreaterThan(0);
  });
  it.each(["historial", "sin-causa", "QR", "detenida", "bloqueo", "numero", "API", "observacion", "apagado"])("no interviene ante %s", async kind => {
    status = kind === "QR" ? "SCAN_QR_CODE" : kind === "detenida" ? "STOPPED" : "FAILED";
    if (kind === "bloqueo") capping = "CAPPED";
    if (kind === "numero") phone = "5491155559999";
    if (kind === "API") reachable = false;
    if (kind === "apagado") vi.stubEnv("WAHA_RECOVERY_DISABLED", "true");
    await signal(kind === "sin-causa" ? "Connection Failure" : "ECONNRESET", kind !== "historial");
    const mode = kind === "observacion" ? "observe" : "recover";
    await health.inspectWahaHealth(own.id, mode); advance(180_000); await health.inspectWahaHealth(own.id, mode);
    expect(posted).toBe(0);
  });
  it("la API exige firma y no permite elegir URLs ni acciones arbitrarias", async () => {
    const secret = createHmac("sha256", TOKEN).update("turnia-waha-radar").digest("hex");
    expect((await route.GET(new Request("https://turnia.test/api/infra/waha-health"))).status).toBe(401);
    const headers = { Authorization: "Bearer " + secret, "Content-Type": "application/json" };
    const targets = await (await route.GET(new Request("https://turnia.test/api/infra/waha-health", { headers }))).json();
    expect(targets.targets).toEqual([{ id: own.id, url: own.url, session: "default", service: "n8n/clinic-waha", phone: "0376" }]);
    expect(JSON.stringify(targets)).not.toContain(own.apiKey);
    expect((await route.POST(new Request("https://turnia.test/api/infra/waha-health", { method: "POST", headers, body: JSON.stringify({ connectionId: own.id, url: "https://evil.test", action: "logout" }) }))).status).toBe(400);
    expect(await health.inspectWahaHealth("general", "recover")).toMatchObject({ outcome: "inactive" });
    vi.stubEnv("WAHA_CONNECTIONS", JSON.stringify([{ ...own, phone: "5491164090022" }]));
    expect(await health.wahaHealthTargets()).toEqual([]);
    expect(posted).toBe(0);
  });
});
