import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

// Ejecuta las funciones reales del archivo que se monta en el VPS, sin iniciar sockets ni proveedores.
const source = readFileSync("scripts/waha-radar/radar.mjs", "utf8");
const guards = runInNewContext(source.slice(source.indexOf("function redact("), source.indexOf("function keep(")) + "\n({redact,recentLogClock})", { Intl, Date, process: { env: { TZ: "America/Argentina/Buenos_Aires" } } }) as {
  redact: (text: string) => string;
  recentLogClock: (clock: string | undefined, now: Date) => boolean;
};
describe("lector del VPS: privacidad y antigüedad del log", () => {
  it("un reloj viejo, ausente o adelantado no se considera evidencia en vivo", () => {
    const now = new Date("2026-12-14T14:00:00-03:00");
    for (const clock of ["13:59:30.000", "13:57:00.000", "14:00:04.000"]) expect(guards.recentLogClock(clock, now)).toBe(true);
    for (const clock of [undefined, "11:00:00.000", "13:56:59.000", "14:00:06.000", "incorrecto"]) expect(guards.recentLogClock(clock, now)).toBe(false);
    expect(guards.recentLogClock("23:59:30.000", new Date("2026-12-15T00:00:15-03:00"))).toBe(true);
  });
  it("oculta claves y contenido de chats antes de escribir el volumen o enviarlo a Turnia", () => {
    const text = 'ECONNRESET {"Authorization":"Bearer clave-privada","x-api-key":"otra-clave","password":"password-privado","text":"Contenido del paciente","pushName":"Nombre privado"} token=token-privado chat=5491100001234@c.us';
    const safe = guards.redact(text);
    for (const value of ["clave-privada", "otra-clave", "password-privado", "Contenido del paciente", "Nombre privado", "token-privado", "5491100001234"]) expect(safe).not.toContain(value);
    expect(safe).toContain("ECONNRESET"); expect(safe).toContain("…1234@c.us");
  });
});

describe("cola del lector durante una ráfaga de logs", () => {
  it("vacía tandas de hasta 200 y conserva todas las demás para el siguiente envío", async () => {
    const queue = Array.from({ length: 350 }, (_, n) => ({ text: "log " + n }));
    const sent: Array<Array<{ text: string }>> = [];
    const flush = runInNewContext(source.slice(source.indexOf("async function flushOnce("), source.indexOf("function cleanup(")) + "\nflushOnce", {
      queues: new Map([["service", queue]]), TURNIA: "https://turnia.test", SECRET: "test", AbortSignal,
      console: { log() {} }, fetch: async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body).lines); return { ok: true }; },
    }) as (service: string) => Promise<void>;
    await flush("service"); expect(sent[0]).toHaveLength(200); expect(queue).toHaveLength(150);
    await flush("service"); expect(sent[1]).toHaveLength(150); expect(queue).toHaveLength(0);
    expect(sent.flat().map(x => x.text)).toEqual(Array.from({ length: 350 }, (_, n) => "log " + n));
  });
});
