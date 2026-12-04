import { describe, expect, it } from "vitest";
import { hasTimeWindow, nearestToWindow, windowDistance, windowReachable } from "./nearest-slots";

const TZ = "America/Argentina/Buenos_Aires";
const at = (iso: string) => ({ inicio: iso });
const start = (s: { inicio: string }) => Date.parse(s.inicio);

describe("turnos más cercanos al horario pedido", () => {
  it("mide cuánto le falta a cada hora para entrar", () => {
    expect(windowDistance(17 * 60 + 30, { desde_hora: "18:00" })).toBe(30);
    expect(windowDistance(19 * 60, { desde_hora: "18:00" })).toBe(0);
    expect(windowDistance(14 * 60, { franja: "manana" })).toBe(61);
    expect(windowDistance(12 * 60, { franja: "tarde" })).toBe(60);
    expect(windowDistance(12 * 60, { hasta_hora: "11:00" })).toBe(60);
  });

  it("después de las 18: ofrece las 17:30 antes que las 9", () => {
    const slots = [at("2026-12-03T09:00:00-03:00"), at("2026-12-03T17:30:00-03:00"), at("2026-12-09T17:00:00-03:00"), at("2026-12-10T10:00:00-03:00")];
    const near = nearestToWindow(slots, start, { desde_hora: "18:00" }, TZ, 2);
    expect(near.map((s) => s.inicio)).toEqual(["2026-12-03T17:30:00-03:00", "2026-12-09T17:00:00-03:00"]);
  });

  it("sin horario pedido no hay cercanos que buscar", () => {
    expect(hasTimeWindow({})).toBe(false);
    expect(hasTimeWindow({ franja: "cualquiera" })).toBe(false);
    expect(hasTimeWindow({ desde_hora: "18:00" })).toBe(true);
  });

  it("sabe si la agenda puede dar un turno en ese horario", () => {
    const blocks = [{ start_time: "09:00", end_time: "18:00" }];
    expect(windowReachable(blocks, { desde_hora: "18:00" }, 30)).toBe(false);
    expect(windowReachable(blocks, { desde_hora: "17:00" }, 30)).toBe(true);
    expect(windowReachable(blocks, { desde_hora: "17:45" }, 30)).toBe(false);
    expect(windowReachable([{ start_time: "14:00", end_time: "19:00" }], { franja: "manana" }, 30)).toBe(false);
  });
});
