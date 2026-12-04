import { describe, expect, it } from "vitest";
import { staffContextText } from "../staff";
import { SYSTEM_PROMPT } from "./prompt";
import { TOOL_DEFINITIONS } from "./tools";

// Mejora del laboratorio 85a699a3: alguien del equipo pidió la lista de espera por WhatsApp y Sofi contestó
// «No tengo una herramienta para ver la lista de espera», aunque su contexto le decía que la usara. El
// contexto y el prompt nombraban una herramienta que el agente de ElevenLabs todavía no tenía. Desde la
// publicación automática (#325) cada deploy sube todas las de TOOL_DEFINITIONS; esto cuida que lo que se le
// indica al equipo sean herramientas que existen.

/** Nombres con guion bajo que no son herramientas (campos de las respuestas o parámetros). */
const NOT_TOOLS = new Set(["paciente_id", "turno_id", "siguiente_pagina", "inscripcion_confirmada"]);

function namesIn(text: string): string[] {
  return [...new Set(text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])].filter((n) => !NOT_TOOLS.has(n));
}

const TOOLS = new Set(TOOL_DEFINITIONS.map((t) => t.name));

describe("herramientas del equipo del consultorio", () => {
  it("el contexto del equipo solo nombra herramientas que existen", () => {
    const names = namesIn(staffContextText("Dra. Prueba"));
    expect(names).toContain("ver_lista_espera");
    expect(names.filter((n) => !TOOLS.has(n))).toEqual([]);
  });

  it("la sección del equipo en el prompt solo nombra herramientas que existen", () => {
    const section = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("# Equipo del consultorio"), SYSTEM_PROMPT.indexOf("# Otros casos"));
    expect(section.length).toBeGreaterThan(100);
    const names = namesIn(section);
    expect(names).toContain("ver_lista_espera");
    expect(names.filter((n) => !TOOLS.has(n))).toEqual([]);
  });
});
