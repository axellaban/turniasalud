import "server-only";
import { sql } from "../db";
import { getOutreach } from "../sales/outreach";
import { buildProfile, type DemoProfile } from "./profile";
import { composeDemoInfo, findAgendaPro, parseAgendaProCatalog, type AgendaPro, type CatalogService } from "./research-parse";
import { scrapeSite } from "./scraper";

// La demo de una clínica estética se arma sola cuando muestra interés (02/12/2026, pedido de Axel: «no quiero
// cargar los datos de la demo»). Lee su web con la misma lectura de la demo web (scrapeSite + buildProfile,
// la función de producción que ya usa la API para armar la ficha de una demo) y, si publica su agenda de
// AgendaPro, su catálogo público con precios y duraciones. Deja «Datos para la demo» y los tratamientos en
// «Especialidad», que es lo que usan la demo web (/p/<código>) y la del WhatsApp de las demos (5483).

export type ResearchStatus = "investigando" | "lista" | "sin_datos" | "error";

/** Las palabras de «Especialidad» que no dicen qué tratamientos hace: se reemplazan por los que se encontraron. */
const GENERIC_SPECIALTY = /^(|medicina est[eé]tica|est[eé]tica|cl[ií]nica est[eé]tica|centro de est[eé]tica)$/i;

async function catalogOf(agenda: AgendaPro): Promise<CatalogService[]> {
  const url = `https://ap-api.agendapro.com/marketplace-minisite-bff/v1/minisite/catalog?location_id=${agenda.locationId}&web_address=${encodeURIComponent(agenda.webAddress)}&country_code=${agenda.country}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } });
  if (!res.ok) return [];
  return parseAgendaProCatalog(await res.json());
}

const agendaLink = (a: AgendaPro) => `https://${a.webAddress}.site.agendapro.com/${a.country}/sucursal/${a.locationId}`;

/**
 * Investiga y arma la demo de una clínica estética. Sin `force`, no pisa los «Datos para la demo» que ya tenga
 * (si alguien los cargó, mandan). Deja el resultado en la ficha (`demo_research_*` y una nota en su historia).
 */
export async function researchOutreachDemo(id: string, { force = false } = {}): Promise<{ status: ResearchStatus; note: string }> {
  const p = await getOutreach(id);
  if (!p || p.vertical !== "estetica") return { status: "error", note: "Solo para clínicas estéticas." };
  if (!force && p.demo_info.trim()) return { status: "lista", note: "Ya tenía los datos para la demo." };
  const [claimed] = await sql`update sales_outreach set demo_research_status = 'investigando', demo_research_at = now(), demo_research_note = ''
    where id = ${id} and (demo_research_status is distinct from 'investigando' or demo_research_at < now() - interval '5 minutes') returning id`;
  if (!claimed) return { status: "investigando", note: "Ya se está investigando." };

  const finish = async (status: ResearchStatus, note: string, data?: { info: string; specialty: string | null }) => {
    await sql.begin(async (tx) => {
      if (data) {
        await tx`update sales_outreach set
            demo_info = case when ${force} or demo_info = '' then ${data.info} else demo_info end,
            specialty = case when ${data.specialty !== null} and (${force} or specialty ~* ${GENERIC_SPECIALTY.source}) then ${data.specialty ?? ""} else specialty end
          where id = ${id}`;
      }
      await tx`update sales_outreach set demo_research_status = ${status}, demo_research_at = now(), demo_research_note = ${note}, updated_at = now() where id = ${id}`;
      await tx`insert into sales_outreach_events (outreach_id, kind, detail) values (${id}, 'nota', ${`Demo armada sola: ${note}`})`;
    });
    return { status, note };
  };

  try {
    let agenda = findAgendaPro([p.website]);
    let profile: DemoProfile | null = null;
    let siteText: string | null = null;
    const sources: string[] = [];
    if (p.website && !agenda && !/agendapro|instagram\.com|facebook\.com|linktr\.ee|wa\.me/i.test(p.website)) {
      const site = await scrapeSite(p.website).catch(() => null);
      if (site) {
        const built = await buildProfile(site);
        if (!("noEsSalud" in built && built.noEsSalud)) profile = built;
        sources.push("su web");
        siteText = site.text;
        agenda = findAgendaPro([...(site.links ?? []), site.text]);
      }
    }
    const catalog = agenda ? await catalogOf(agenda).catch(() => []) : [];
    if (catalog.length) sources.push("su agenda de AgendaPro");
    const composed = composeDemoInfo({ catalog, profile, siteText, agendaUrl: agenda ? agendaLink(agenda) : null });
    const withHours = composed.info.includes("\nHorario: ") || composed.info.startsWith("Horario: ");
    if (!composed.treatments && !withHours) {
      return finish(
        "sin_datos",
        p.website
          ? "no encontré tratamientos ni horarios en su web. Pedile 3 o 4 precios de lo que más le consultan y cargalos en «Datos para la demo»."
          : "no tiene web cargada. Pedile 3 o 4 precios de lo que más le consultan, o cargá su web en la ficha y tocá «Investigar y armar la demo».",
      );
    }
    const what = `${composed.treatments} tratamientos (${composed.priced} con precio)${withHours ? ", horario" : ""}`;
    return finish("lista", `${what}, de ${sources.join(" y ")}. Revisalo en «Datos para la demo» antes de mandarla.`, composed);
  } catch (e) {
    console.error("Demo: no se pudo investigar la clínica", e instanceof Error ? e.message : e);
    return finish("error", "no se pudo investigar (error al leer su web). Probá de nuevo con «Investigar y armar la demo».");
  }
}
