// La investigación de la demo de una clínica estética, la parte pura: encontrar su agenda online, leer su
// catálogo y armar el texto de «Datos para la demo». La usa src/lib/demo/research.ts y la prueban los tests.

import { AESTHETIC_SERVICES } from "./aesthetic-services";
import type { DemoProfile } from "./profile";

export type AgendaPro = { webAddress: string; locationId: string; country: string };

/**
 * Su agenda de AgendaPro, si la publica: «aurea.site.agendapro.com/ar/sucursal/534877» o
 * «agendapro.com/site/ar/dermaskin/82609». Los links cortos (link.agendapro.com) no traen la sucursal.
 */
export function findAgendaPro(texts: Array<string | null | undefined>): AgendaPro | null {
  for (const text of texts) {
    if (!text) continue;
    const site = /https?:\/\/([a-z0-9-]+)\.site\.agendapro\.com\/([a-z]{2})\/sucursal\/(\d+)/i.exec(text);
    if (site) return { webAddress: site[1].toLowerCase(), country: site[2].toLowerCase(), locationId: site[3] };
    const old = /https?:\/\/(?:www\.)?agendapro\.com\/site\/([a-z]{2})\/([a-z0-9-]+)\/(\d+)/i.exec(text);
    if (old) return { webAddress: old[2].toLowerCase(), country: old[1].toLowerCase(), locationId: old[3] };
  }
  return null;
}

export type CatalogService = { category: string; name: string; price: number | null; duration: number | null };

type RawService = { name?: unknown; price?: unknown; show_price?: unknown; duration?: unknown; show_duration?: unknown };
type RawCatalog = { categories?: Array<{ category?: unknown; services?: RawService[] }> };

/**
 * Los tratamientos de su catálogo público. Afuera: las membresías y los paquetes armados para un paciente
 * (llevan su nombre: «Pallini, Marcelo», «pack capilar Luciano») y los precios de relleno (1, 3, 4).
 */
export function parseAgendaProCatalog(raw: unknown): CatalogService[] {
  const out: CatalogService[] = [];
  const seen = new Set<string>();
  for (const c of (raw as RawCatalog)?.categories ?? []) {
    const category = typeof c.category === "string" ? c.category.trim() : "";
    for (const s of c.services ?? []) {
      const name = typeof s.name === "string" ? s.name.replace(/\s+/g, " ").trim() : "";
      if (!name || name.length > 80) continue;
      if (/membres|memebres|\bpack\b|personalizad|,/i.test(name)) continue;
      const price = s.show_price === true && typeof s.price === "number" && s.price >= 1000 ? s.price : null;
      if (s.show_price === true && typeof s.price === "number" && s.price > 0 && s.price < 1000) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ category, name, price, duration: typeof s.duration === "number" && s.duration > 0 && s.duration <= 480 ? s.duration : null });
    }
  }
  return out;
}

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
const DAY = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const hour = (hhmm: string) => (hhmm.endsWith(":00") ? String(Number(hhmm.slice(0, 2))) : hhmm.replace(/^0/, ""));

/** «lunes a viernes de 14 a 20 h, sábados de 10 a 14 h». Agrupa los días seguidos con el mismo horario. Puro. */
export function hoursLine(horarios: DemoProfile["horarios"]): string | null {
  const byDay = [...horarios].filter((h) => h.dia >= 0 && h.dia <= 6).sort((a, b) => ((a.dia + 6) % 7) - ((b.dia + 6) % 7));
  if (!byDay.length) return null;
  const groups: Array<{ from: number; to: number; desde: string; hasta: string }> = [];
  for (const h of byDay) {
    const last = groups.at(-1);
    if (last && last.desde === h.desde && last.hasta === h.hasta && (last.to + 1) % 7 === h.dia) last.to = h.dia;
    else groups.push({ from: h.dia, to: h.dia, desde: h.desde, hasta: h.hasta });
  }
  return groups
    .map((g) => `${g.from === g.to ? `${DAY[g.from]}${g.from === 6 || g.from === 0 ? "s" : ""}` : `${DAY[g.from]} a ${DAY[g.to]}`} de ${hour(g.desde)} a ${hour(g.hasta)} h`)
    .join(", ");
}

export type ResearchSources = { catalog: CatalogService[]; profile: DemoProfile | null; agendaUrl: string | null; siteText?: string | null };

/**
 * Primero lo que más se pregunta por WhatsApp: la consulta de evaluación y después los tratamientos en el orden
 * de AESTHETIC_SERVICES (toxina, ácido hialurónico, bioestimuladores…). El resto, como venía. Puro.
 */
export function rankTreatments<T extends { name: string }>(items: T[]): T[] {
  const rank = (name: string) =>
    /consulta|evaluaci/i.test(name) ? -1 : (() => {
      const i = AESTHETIC_SERVICES.findIndex((s) => s.re.test(name));
      return i < 0 ? AESTHETIC_SERVICES.length : i;
    })();
  return items.map((item, i) => ({ item, i, r: rank(item.name) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.item);
}

const DAY_RANGE = /\b(lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\w*\.?\s*(?:a|al|-)\s*(lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\w*\.?,?\s*(?:de\s*)?\d{1,2}(?:[:.]\d{2})?\s*(?:h|hs)?\s*(?:a|-)\s*\d{1,2}/i;

/** Un renglón de la web con el horario («Lun a vie, 14 a 20 h»), para cuando la ficha no lo trae. Puro. */
export function hoursFromSiteText(text: string | null | undefined): string | null {
  const line = (text ?? "").split("\n").find((l) => DAY_RANGE.test(l) && l.length < 160);
  return line ? line.replace(/\s+/g, " ").replace(/^\s*horarios?\s*(de atenci[oó]n)?\s*:?\s*/i, "").trim().replace(/[.]$/, "") : null;
}

/** Hasta cuántos tratamientos van en la ficha: los suficientes para que Sofi conteste lo que más preguntan. */
const MAX_TREATMENTS = 30;

/**
 * El texto de «Datos para la demo» y los tratamientos para «Especialidad», con lo que se encontró. Va en
 * renglones, como lo carga una persona: cada tratamiento con su precio, el horario («Horario: …», que la
 * demo usa para su agenda), el equipo y lo que dice la web de cómo trabajan. Lo que no figura no se inventa.
 */
export function composeDemoInfo({ catalog, profile, agendaUrl, siteText }: ResearchSources): { info: string; specialty: string | null; treatments: number; priced: number } {
  const lines: string[] = [];
  const ranked = rankTreatments(catalog);
  const fromCatalog = [...ranked.filter((s) => s.price !== null), ...ranked.filter((s) => s.price === null)].slice(0, MAX_TREATMENTS);
  const fromWeb = rankTreatments((profile?.prestaciones ?? []).filter((t) => t.nombre).map((t) => ({ ...t, name: t.nombre })));
  if (fromCatalog.length) {
    for (const s of fromCatalog) {
      const dur = s.duration ? ` (${s.duration} min)` : "";
      lines.push(`${s.name}${dur}: ${s.price !== null ? pesos(s.price) : "el valor se confirma en la consulta"}`);
    }
  } else {
    for (const t of fromWeb.slice(0, MAX_TREATMENTS)) {
      const dur = t.duracion_min ? ` (${t.duracion_min} min)` : "";
      lines.push(`${t.nombre}${dur}: ${t.precio ? pesos(t.precio) : "el valor se confirma en la consulta"}`);
    }
  }
  const hours = profile?.horarios.length ? hoursLine(profile.horarios) : profile?.horario_texto ?? hoursFromSiteText(siteText);
  if (hours) lines.push(`Horario: ${hours}.`);
  const team = (profile?.profesionales ?? []).map((p) => p.nombre).filter(Boolean).slice(0, 6);
  if (team.length) lines.push(`Equipo: ${team.join(", ")}.`);
  if (profile?.direccion) lines.push(`Dirección: ${profile.direccion}.`);
  if (profile?.descripcion) lines.push(`Sobre la clínica: ${profile.descripcion}`);
  if (agendaUrl) lines.push(`Turnos online: ${agendaUrl}`);
  const names = (fromCatalog.length ? fromCatalog.map((s) => s.name) : fromWeb.map((t) => t.nombre)).slice(0, 12);
  let specialty: string | null = null;
  for (const n of names) {
    const next: string = specialty ? `${specialty}, ${n}` : n;
    if (next.length > 200) break;
    specialty = next;
  }
  const treatments = fromCatalog.length || fromWeb.length;
  const priced = fromCatalog.length ? fromCatalog.filter((s) => s.price !== null).length : fromWeb.filter((t) => t.precio).length;
  return { info: lines.join("\n").slice(0, 4000), specialty, treatments, priced };
}
