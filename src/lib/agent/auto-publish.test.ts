import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ sql: vi.fn() }));
vi.mock("../chat-guard", () => ({ notifyAxel: vi.fn() }));

const { autoPublishEnabled, staleAgents, syncMessage } = await import("./auto-publish");
const { agentFingerprint } = await import("./setup");

describe("Sofi se publica sola con el deploy", () => {
  it("solo publica en producción (o forzado a mano)", () => {
    expect(autoPublishEnabled({ VERCEL_ENV: "production" })).toBe(true);
    expect(autoPublishEnabled({ VERCEL_ENV: "preview" })).toBe(false);
    expect(autoPublishEnabled({})).toBe(false);
    expect(autoPublishEnabled({ AGENT_AUTOPUBLISH: "1" })).toBe(true);
    expect(autoPublishEnabled({ VERCEL_ENV: "production", AGENT_AUTOPUBLISH: "0" })).toBe(false);
  });

  it("elige solo los agentes cuya huella no coincide", () => {
    const clinics = [{ id: "a", agent_published_hash: "x" }, { id: "b", agent_published_hash: null }, { id: "c", agent_published_hash: "viejo" }];
    expect(staleAgents(clinics, () => "x").map((c) => c.id)).toEqual(["b", "c"]);
  });

  it("la huella cambia con el prompt y con la ficha, y no con nada más", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://turniasalud.app");
    vi.stubEnv("APP_URL", "https://turniasalud.app");
    vi.stubEnv("AGENT_TOOLS_SECRET", "secreto");
    const clinic = { id: "a", name: "Guerra", timezone: "America/Argentina/Buenos_Aires", handoff_phone: null } as never;
    const base = agentFingerprint(clinic, "voz", "prompt", true);
    expect(agentFingerprint(clinic, "voz", "prompt", true)).toBe(base);
    expect(agentFingerprint(clinic, "voz", "prompt distinto", true)).not.toBe(base);
    expect(agentFingerprint({ ...(clinic as object), name: "Otra" } as never, "voz", "prompt", true)).not.toBe(base);
    expect(agentFingerprint(clinic, "otra voz", "prompt", true)).not.toBe(base);
    vi.unstubAllEnvs();
  });

  it("solo avisa lo grave: una publicación que falla por primera vez", () => {
    // «Sofi se actualizó sola…» llegaba cada vez que se publicaba bien: rutina (Axel, 18/12/2026).
    expect(syncMessage([{ clinic: "Turnia", agentId: "ag" }, { clinic: "Guerra", agentId: "ag2" }], "cron")).toBeNull();
    expect(syncMessage([], "deploy")).toBeNull();
    const text = syncMessage([{ clinic: "Centro Plaza", agentId: "ag" }, { clinic: "Guerra", error: "401" }], "deploy", "1234567890");
    expect(text).toContain("Sofi no se pudo actualizar con el deploy 1234567");
    expect(text).toContain("Guerra: 401");
    expect(text).not.toContain("Centro Plaza");
    // La misma falla, reintentada cada 10 minutos, no vuelve a avisar.
    expect(syncMessage([{ clinic: "Guerra", error: "401", repeated: true }], "cron")).toBeNull();
    expect(syncMessage([{ clinic: "Guerra", error: "x" }], "cron")).toContain("en el control de cada 10 minutos");
  });
});
