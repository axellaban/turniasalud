import { describe, expect, it } from "vitest";
import { displayPhone, normalizePhone } from "./phone";

describe("normalizePhone", () => {
  it.each([
    ["+54 9 11 5555-0001", "5491155550001"],
    ["+54 11 5555-0001", "5491155550001"],
    ["011 15 5555-0001", "5491155550001"],
    ["11 5555 0001", "5491155550001"],
    ["0351 15 555-0001", "5493515550001"],
    ["5491155550001", "5491155550001"],
    ["web-abc123", "web-abc123"],
    ["+1 212 555-0100", "12125550100"],
    ["+598 99 123 456", "59899123456"],
    ["11 15 5555-0001", "5491155550001"],
    ["2235 15 12-3456", "5492235123456"],
    ["01155550001", "5491155550001"],
    // De WhatsApp llegan sin «+» y con el código de país: no son argentinos.
    ["393517339031", "393517339031"],
    ["12125550100", "12125550100"],
    ["59899123456", "59899123456"],
    ["34612345678", "34612345678"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("devuelve vacío para valores vacíos", () => {
    expect(normalizePhone(undefined)).toBe("");
    expect(normalizePhone("   ")).toBe("");
  });
});

describe("displayPhone", () => {
  it("formatea celulares argentinos", () => {
    expect(displayPhone("5491155550001")).toBe("+54 9 11 5555-0001");
  });
});
