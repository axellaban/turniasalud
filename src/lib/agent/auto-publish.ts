import "server-only";
import { sql } from "../db";
import { getClinic } from "../clinic";
import { isConfigured } from "../env";
import { notifyAxel } from "../chat-guard";
import { effectivePrompt } from "../lab/prompt";
import { agentFingerprint, setupAgent } from "./setup";
import type { Clinic } from "../types";

// Sofi se publica sola con cada deploy de producción (antes había que apretar «Actualizar a Sofi»).
//
// Cuando arranca la versión nueva en producción (src/instrumentation.ts) y cada 10 minutos desde el cron
// (/api/automations/calendario), se compara la huella de lo publicado en ElevenLabs con la que da el código
// de ahora más las mejoras aprobadas. Si cambió, se publica una vez, las charlas abiertas arrancan con el
// agente nuevo y le llega el aviso a Axel por WhatsApp. Los previews y el desarrollo local nunca publican.
// Si algo falla, queda el error en Panel → Sistema y el cron lo reintenta. Volver atrás: el deploy anterior
// en Vercel (al arrancar vuelve a publicar su versión) o el historial de versiones del Laboratorio.

/** Cuánto dura el turno de una instancia para publicar: si se cae a mitad, otra lo toma después. */
const LEASE_MINUTES = 5;

export type AgentSyncResult = { clinic: string; agentId?: string; error?: string };

/** ¿Este proceso puede publicar? Solo producción en Vercel (o forzado a mano con AGENT_AUTOPUBLISH=1). */
export function autoPublishEnabled(envVars: Record<string, string | undefined> = process.env): boolean {
  if (envVars.AGENT_AUTOPUBLISH === "0") return false;
  return envVars.VERCEL_ENV === "production" || envVars.AGENT_AUTOPUBLISH === "1";
}

/** Las clínicas cuyo agente quedó desactualizado: la principal y las que tienen agente propio. Puro. */
export function staleAgents<T extends Pick<Clinic, "id" | "agent_published_hash">>(clinics: T[], expected: (c: T) => string): T[] {
  return clinics.filter((c) => c.agent_published_hash !== expected(c));
}

/** Toma el turno para publicar esa clínica; false si otra instancia ya lo está haciendo. */
async function claim(clinicId: string): Promise<boolean> {
  const rows = await sql`
    update clinics set agent_publish_started_at = now()
    where id = ${clinicId}
      and (agent_publish_started_at is null or agent_publish_started_at < now() - make_interval(mins => ${LEASE_MINUTES}))
    returning id`;
  return rows.length > 0;
}

/**
 * Publica en ElevenLabs los agentes desactualizados. Devuelve null si no corresponde (preview, local, sin
 * claves) o si no se pudieron leer las mejoras aprobadas (no se publica a Sofi sin ellas).
 */
export async function syncAgentsIfStale(reason: "deploy" | "cron"): Promise<AgentSyncResult[] | null> {
  if (!autoPublishEnabled()) return null;
  const configured = isConfigured();
  if (!configured.elevenlabs || !configured.tools || !configured.database) return null;

  const version = await effectivePrompt().catch((e) => {
    console.error("Sofi: no se pudieron leer las mejoras aprobadas; no se publica", e instanceof Error ? e.message : e);
    return null;
  });
  if (!version) return null;

  const main = await getClinic();
  const own = await sql<Clinic[]>`
    select * from clinics
    where id <> ${main.id} and not is_demo and elevenlabs_agent_id is not null
      and elevenlabs_agent_id is distinct from ${main.elevenlabs_agent_id}`;
  const stale = staleAgents([main, ...own], (c) => agentFingerprint(c, c.elevenlabs_voice_id, version.prompt, c.id === main.id));
  if (!stale.length) return [];

  const results: AgentSyncResult[] = [];
  for (const clinic of stale) {
    if (!(await claim(clinic.id))) continue;
    try {
      const done = await setupAgent(clinic);
      // ElevenLabs fija el agente al empezar cada charla: las abiertas arrancan de nuevo con el actual.
      if (clinic.id === main.id) {
        await sql`update clinics set context_revision = context_revision + 1 where id in (select clinic_id from channel_conversations where closed_at is null)`;
      } else {
        await sql`update clinics set context_revision = context_revision + 1 where id = ${clinic.id}`;
      }
      results.push({ clinic: clinic.name, agentId: done.agentId });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      console.error(JSON.stringify({ evento: "sofi_publicacion_fallida", clinica: clinic.id, motivo: reason, error }));
      await sql`update clinics set agent_publish_error = ${error.slice(0, 500)}, agent_publish_started_at = null where id = ${clinic.id}`;
      results.push({ clinic: clinic.name, error });
    }
  }
  if (results.length) await notifyAxel(syncMessage(results, version.hash, reason)).catch(() => false);
  return results;
}

/** El aviso por WhatsApp. Puro. */
export function syncMessage(results: AgentSyncResult[], promptHash: string, reason: "deploy" | "cron", commit = process.env.VERCEL_GIT_COMMIT_SHA): string {
  const ok = results.filter((r) => !r.error);
  const failed = results.filter((r) => r.error);
  const origin = reason === "deploy" ? `con el deploy${commit ? ` ${commit.slice(0, 7)}` : ""}` : "en el control de cada 10 minutos";
  const lines = [
    ok.length ? `Sofi se actualizó sola ${origin} (prompt ${promptHash}): ${ok.map((r) => r.clinic).join(", ")}.` : `Sofi no se pudo actualizar ${origin}.`,
    ...failed.map((r) => `No se pudo publicar ${r.clinic}: ${r.error}. Se reintenta cada 10 minutos; el error está en Panel → Sistema.`),
  ];
  return lines.join("\n");
}
