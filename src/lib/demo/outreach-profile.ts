import type { PublicOutreach } from "../sales/outreach";
import type { ManualClinic } from "./website";
import { dentalServices } from "./dental-services";

/** Una sola ficha de origen para la demo web y la demo por WhatsApp. */
export function outreachDemoProfile(p: Pick<PublicOutreach, "vertical" | "business_name" | "name" | "title" | "address" | "zone" | "specialty">): ManualClinic & { especialidad: string; profesional: string; servicios: string | null } {
  const aesthetic = p.vertical === "estetica";
  return {
    nombre: aesthetic ? p.business_name.split(/\s+[|–-]\s+/)[0].trim() || p.name : p.business_name || `Consultorio de ${p.name}`,
    direccion: [p.address, p.zone].filter(Boolean).join(", ") || null,
    especialidad: aesthetic ? "Medicina estética" : "Odontología",
    profesional: aesthetic && !p.title ? "" : `${p.title ? `${p.title} ` : ""}${p.name}`,
    servicios: aesthetic ? p.specialty || null : dentalServices(p.specialty).length ? p.specialty : null,
  };
}

/**
 * La base del código de la demo por WhatsApp: hasta dos palabras del nombre, sin las genéricas y sin
 * guiones («Clínica Áurea Estética» → «aurea»). La palabra clave que se manda es SOFI + el código
 * (SOFIAUREA): ver `demoKeyword`.
 */
export function demoKeywordBase(name: string): string {
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const stop = new Set(["clinica", "clinicas", "centro", "medicina", "estetica", "esteticas", "consultorio", "dr", "dra", "de", "del", "la", "el", "y", "sofi"]);
  const base = words.filter(w => !stop.has(w)).slice(0, 2).join("").slice(0, 20) || "demo";
  return /^[a-z]/.test(base) && base.length >= 3 ? base : `demo${base}`;
}

/** La palabra clave que activa la demo de una clínica en el WhatsApp de las demos: «SOFIAUREA». */
export const demoKeyword = (code: string) => `SOFI${code.replace(/-/g, "").toUpperCase()}`;

/**
 * El código que trae un mensaje, sin guiones para comparar (`replace(code, '-', '')`). La palabra clave es
 * SOFI + el código, junto o separado («SOFIAUREA», «Sofi Aurea»). También valen «DEMO AUREA», «código aurea»
 * y «#aurea», el formato de las primeras invitaciones. El código solo, o una frase que lo nombra, no activa
 * nada: una consulta nunca abre ni cambia una demo por accidente.
 */
export function parseDemoKeyword(text: string): { code: string | null; explicit: boolean } {
  const said = text.replace(/^\(audio\)\s*/, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/[.!?]+$/, "");
  const sofi = /^sofi\s*[:-]?\s*([a-z][a-z0-9-]{2,29})$/.exec(said);
  if (sofi) return { code: sofi[1].replace(/-/g, ""), explicit: true };
  const explicit = /^(?:hola[,!]?\s*)?(?:(?:quiero\s+)?(?:probar\s+)?(?:la\s+)?demo\b|codigo\b|#)/.test(said);
  const code = /^(?:(?:hola[,!]?\s*)?(?:(?:quiero\s+)?(?:probar\s+)?(?:la\s+)?demo(?:\s+(?:de|para))?|codigo)[:\s]+|#)([a-z][a-z0-9-]{2,29})$/.exec(said)?.[1] ?? null;
  return { code: code ? code.replace(/-/g, "") : null, explicit };
}
