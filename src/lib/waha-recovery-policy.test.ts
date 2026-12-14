import { describe, expect, it } from "vitest";
import { diagnoseWaha } from "./waha-recovery-policy";
const now = Date.parse("2026-12-07T23:00:00Z");
const base = { status: "FAILED", identityMatches: true, restriction: false, restrictionKnown: true, now, since: now - 60_000, logs: [] };
const log = (text: string, extra = {}) => ({ text, live: true, observedAt: new Date(now - 5000).toISOString(), ...extra });
describe("recuperación conservadora de WAHA", () => {
  it("solo acepta errores transitorios explícitos capturados en vivo", () => {
    expect(diagnoseWaha({ ...base, logs: [log("ECONNRESET")] })).toMatchObject({ kind: "network", restartable: true });
    expect(diagnoseWaha({ ...base, logs: [log("Stream Errored (restart required)")] })).toMatchObject({ kind: "restart_required", restartable: true });
    for (const logs of [[log("Connection Failure")], [log("ECONNRESET", { live: false })], [log("ECONNRESET", { observedAt: new Date(now - 600_000).toISOString() })], [log("ECONNRESET", { observedAt: new Date(now + 600_000).toISOString() })]]) {
      expect(diagnoseWaha({ ...base, logs })).toMatchObject({ kind: "unknown", certainty: "unknown", restartable: false });
    }
  });
  it.each([
    ["Stream Errored (conflict)", "conflict"], ["status code 440", "conflict"],
    ["Session has been logged out", "authentication"], ["status code 401", "authentication"],
    ["status code 403", "authentication"], ["server returned error 463", "restriction"], ["server returned error 475", "restriction"],
  ])("%s impide reiniciar aunque también haya un error de red", (text, kind) => {
    expect(diagnoseWaha({ ...base, logs: [log("ECONNRESET"), log(text)] })).toMatchObject({ kind, restartable: false });
  });
  it("verifica número, restricciones y estados manuales", () => {
    for (const change of [{ identityMatches: false }, { restriction: true }, { restrictionKnown: false }, { status: "SCAN_QR_CODE" }, { status: "STOPPED" }, { status: "PASSKEY_REQUIRED" }, { status: "UNREACHABLE" }, { httpStatus: 401 }]) {
      expect(diagnoseWaha({ ...base, ...change, logs: [log("ECONNRESET")] }).restartable).toBe(false);
    }
  });
  it("el contexto de una petición antigua no equivale a una pérdida de autenticación", () => {
    expect(diagnoseWaha({ ...base, logs: [log('Connection lost {"req":{"url":"/api/sessions/default/logout"}}')] })).toMatchObject({ kind: "network", restartable: true });
  });
});
