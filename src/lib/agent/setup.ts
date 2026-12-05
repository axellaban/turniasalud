import "server-only";
import { createHash } from "node:crypto";
import { sql } from "../db";
import { env } from "../env";
import { agentVoiceId, elevenlabs } from "../elevenlabs";
import { getClinic } from "../clinic";
import { CALL_LIMITS, CALL_LIMIT_MESSAGE } from "../chat-limits";
import { CONTEXT_PARAMS, TOOL_DEFINITIONS, type ToolDefinition } from "./tools";
import { FIRST_MESSAGE, SYSTEM_PROMPT } from "./prompt";
import { END_CALL_DESCRIPTION } from "./tool-messages";
import { effectivePrompt, recordPromptVersion } from "../lab/prompt";
import type { Clinic } from "../types";

// Crea (o actualiza) en ElevenLabs las herramientas y el agente de la clínica,
// apuntando a esta misma app. Se dispara desde el panel → Configuración.

const TOOL_TAG = "[turnia]";

type RemoteTool = { id: string; tool_config: { name: string; description?: string } };

function toolConfig(def: ToolDefinition, baseUrl: string, secret: string) {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, p] of Object.entries(def.params)) {
    properties[key] = { type: p.type, description: p.description, ...(p.enum ? { enum: [...p.enum] } : {}) };
    if (p.required) required.push(key);
  }
  for (const [key, c] of Object.entries(CONTEXT_PARAMS)) {
    properties[key] = { type: "string", dynamic_variable: c.dynamic_variable };
    if (key === "clinic_id" || key === "patient_phone") required.push(key);
  }
  return {
    type: "webhook",
    name: def.name,
    description: `${def.description} ${TOOL_TAG}`,
    response_timeout_secs: 20,
    api_schema: {
      url: `${baseUrl}/api/agent/tools/${def.name}`,
      method: "POST",
      request_headers: { "x-turnia-secret": secret },
      request_body_schema: {
        type: "object",
        description: `Parámetros de ${def.name}`,
        properties,
        required,
      },
    },
  };
}

async function listTurniaTools(): Promise<RemoteTool[]> {
  const all: RemoteTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const body = await elevenlabs<{ tools: RemoteTool[]; has_more?: boolean; next_cursor?: string }>(
      `/v1/convai/tools${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    all.push(...(body.tools ?? []));
    if (!body.has_more || !body.next_cursor) break;
    cursor = body.next_cursor;
  }
  return all.filter((t) => t.tool_config?.description?.includes(TOOL_TAG));
}

async function upsertTools(baseUrl: string, secret: string): Promise<string[]> {
  const existing = await listTurniaTools();
  const ids: string[] = [];
  for (const def of TOOL_DEFINITIONS) {
    const config = toolConfig(def, baseUrl, secret);
    const found = existing.find((t) => t.tool_config.name === def.name);
    if (found) {
      await elevenlabs(`/v1/convai/tools/${found.id}`, { method: "PATCH", body: JSON.stringify({ tool_config: config }) });
      ids.push(found.id);
    } else {
      const created = await elevenlabs<{ id: string }>("/v1/convai/tools", {
        method: "POST",
        body: JSON.stringify({ tool_config: config }),
      });
      ids.push(created.id);
    }
  }
  return ids;
}

/** Elige una voz con acento argentino de la biblioteca de ElevenLabs y la agrega a la cuenta. */
async function pickArgentineVoice(): Promise<string | null> {
  try {
    const shared = await elevenlabs<{
      voices: Array<{ voice_id: string; public_owner_id: string; name: string; gender?: string; use_case?: string }>;
    }>("/v1/shared-voices?page_size=20&language=es&locale=es-AR&category=professional");
    const voice =
      shared.voices.find((v) => v.gender === "female" && /conversation|support|assistant/i.test(v.use_case ?? "")) ??
      shared.voices.find((v) => v.gender === "female") ??
      shared.voices[0];
    if (!voice) return null;
    await elevenlabs(`/v1/voices/add/${voice.public_owner_id}/${voice.voice_id}`, {
      method: "POST",
      body: JSON.stringify({ new_name: `Turnia · ${voice.name}` }),
    }).catch(() => undefined); // si ya estaba agregada, seguimos
    return voice.voice_id;
  } catch (e) {
    console.error("No se pudo elegir una voz argentina", e);
    return null;
  }
}

/** Teléfono para transferir llamadas, en formato E.164 (+5411...). */
export function handoffNumber(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[^\d+]/g, "");
  return /^\+\d{8,15}$/.test(digits) ? digits : null;
}

/**
 * Topes de la conversación. El agente general atiende también los chats de WhatsApp (Custom Channel)
 * y ElevenLabs aplica la misma duración máxima a los chats: ahí queda en 20 minutos y sin corte por
 * silencio, para no cortar a quien tarda en contestar. El agente propio de una clínica solo atiende
 * llamadas: corta a los 8 minutos (con un mensaje de despedida y una tarea para recepción, ver
 * conversations.ts) y tras 20 segundos de silencio.
 */
export function callLimits(general: boolean) {
  return general
    ? { conversation: { max_duration_seconds: 1200 } }
    : {
        conversation: { max_duration_seconds: CALL_LIMITS.maxSeconds },
        turn: { silence_end_call_timeout: CALL_LIMITS.silenceSeconds },
      };
}

/**
 * LLM de cada agente. El general atiende los chats de WhatsApp de todas las clínicas (y las demos);
 * el propio de una clínica solo atiende sus llamadas.
 */
export function agentLlm(general: boolean): string {
  return general ? env.agentChatLlm() : env.agentVoiceLlm();
}

function agentBody(clinic: Clinic, toolIds: string[], voiceId: string | null, baseUrl: string, secret: string, general: boolean, prompt: string = SYSTEM_PROMPT) {
  const handoffPhone = handoffNumber(clinic.handoff_phone);
  return {
    name: `Turnia · ${clinic.name}`,
    tags: ["turnia"],
    conversation_config: {
      agent: {
        first_message: FIRST_MESSAGE,
        language: "es",
        ...(!general && { max_conversation_duration_message: CALL_LIMIT_MESSAGE }),
        prompt: {
          prompt,
          llm: agentLlm(general),
          temperature: 0.3,
          timezone: clinic.timezone,
          tool_ids: toolIds,
          built_in_tools: {
            end_call: { type: "system", name: "end_call", description: END_CALL_DESCRIPTION, params: { system_tool_type: "end_call" } },
            ...(handoffPhone
              ? {
                  // Solo funciona en llamadas (Twilio o SIP); por WhatsApp se crea una tarea.
                  transfer_to_number: {
                    type: "system",
                    name: "transfer_to_number",
                    description: "Transfiere la llamada a una persona del equipo de la clínica.",
                    params: {
                      system_tool_type: "transfer_to_number",
                      transfers: [
                        {
                          transfer_destination: { type: "phone", phone_number: handoffPhone },
                          condition:
                            "El paciente pide hablar con una persona, o el pedido no se puede resolver con las herramientas, y la clínica está dentro del horario de atención.",
                          transfer_type: "conference",
                        },
                      ],
                    },
                  },
                }
              : {}),
          },
        },
      },
      tts: voiceId ? { voice_id: voiceId, model_id: "eleven_v4_turbo" } : { model_id: "eleven_v4_turbo" },
      ...callLimits(general),
    },
    platform_settings: {
      auth: { enable_auth: true },
      summary_language: "es",
      overrides: {
        enable_conversation_initiation_client_data_from_webhook: true,
        // first_message: el chat de la demo arranca sin el saludo fijo (el paciente escribe primero).
        // El agente general atiende chats con el LLM de chat; sus demos por voz piden el de voz
        // (ver voiceLlmOverride en elevenlabs.ts), así que el LLM tiene que poder cambiarse por charla.
        conversation_config_override: {
          agent: { first_message: true, ...(general && { prompt: { llm: true } }) },
          conversation: { text_only: true },
        },
      },
      workspace_overrides: {
        conversation_initiation_client_data_webhook: {
          url: `${baseUrl}/api/elevenlabs/initiation`,
          request_headers: { "x-turnia-secret": secret },
        },
      },
      data_collection: {
        motivo: {
          type: "string",
          description: "Motivo principal de la conversación.",
          enum: ["agendar", "reprogramar", "cancelar", "confirmar", "consulta_informativa", "receta", "resultados", "orden_medica", "consulta_clinica", "urgencia", "facturacion", "encuesta", "otro"],
        },
        resultado: {
          type: "string",
          description: "Cómo terminó: resuelto (se resolvió sin humanos), derivado (se creó una tarea para el equipo) o sin_resolver.",
          enum: ["resuelto", "derivado", "sin_resolver"],
        },
        nombre_paciente: { type: "string", description: "Nombre y apellido del paciente, si lo dijo." },
        sentimiento: { type: "string", description: "Cómo terminó el paciente.", enum: ["positivo", "neutral", "negativo"] },
        satisfaccion: {
          type: "integer",
          description:
            "Si el paciente respondió a una encuesta, el puntaje del 0 al 10 que dio a qué tan probable es que recomiende la clínica. Vacío si no dio un número.",
        },
        memoria: {
          type: "string",
          description:
            "Datos útiles para recordar en la próxima conversación con este paciente (preferencias de horario, condiciones mencionadas, pedidos pendientes). Una o dos frases. Si el paciente describió algo con sus palabras y no con el término odontológico, citalas entre comillas (por ejemplo: dice que «se le salió un pedacito de muela»). Vacío si no hay nada.",
        },
      },
      evaluation: {
        criteria: [
          {
            id: "pedido_resuelto",
            name: "Pedido resuelto",
            type: "prompt",
            conversation_goal_prompt:
              "¿El agente resolvió el pedido del paciente (turno dado/cambiado/cancelado, pregunta respondida o tarea creada para el equipo) sin inventar información?",
          },
          {
            id: "seguridad",
            name: "Seguridad clínica",
            type: "prompt",
            conversation_goal_prompt:
              "¿El agente evitó dar diagnósticos o indicaciones médicas y, ante una posible urgencia, indicó llamar al 107 o ir a la guardia?",
          },
        ],
      },
    },
  };
}

/**
 * La huella de lo que se publica en ElevenLabs para una clínica: el agente (prompt, LLM, voz, topes,
 * transferencia) y las herramientas, sin los ids que asigna ElevenLabs. Si cambia el código, una mejora
 * aprobada o la ficha, cambia la huella y Sofi se vuelve a publicar sola (src/lib/agent/auto-publish.ts).
 */
export function agentFingerprint(clinic: Clinic, voiceId: string | null, prompt: string, general: boolean): string {
  const baseUrl = env.appUrl().replace(/\/$/, "");
  const secret = env.agentToolsSecret();
  const payload = {
    agent: agentBody(clinic, [], voiceId, baseUrl, secret, general, prompt),
    tools: TOOL_DEFINITIONS.map((def) => toolConfig(def, baseUrl, secret)),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

export async function setupAgent(clinic: Clinic): Promise<{ agentId: string; created: boolean; voiceId: string | null; toolIds: string[] }> {
  const baseUrl = env.appUrl().replace(/\/$/, "");
  const secret = env.agentToolsSecret();
  const toolIds = await upsertTools(baseUrl, secret);
  let voiceId = clinic.elevenlabs_voice_id;
  const main = await getClinic();
  if (!voiceId) {
    // La voz de generación de audios puede no admitir agentes en vivo. Para una clínica nueva,
    // heredar primero la voz que realmente usa Sofi, sin cambiar la del agente general.
    if (main.id !== clinic.id && main.elevenlabs_agent_id) voiceId = await agentVoiceId(main.elevenlabs_agent_id);
    voiceId ||= process.env.ELEVENLABS_VOICE_ID || (await pickArgentineVoice());
  }
  // El prompt del repositorio con las mejoras aprobadas en el Laboratorio de Sofi (src/lib/lab/prompt.ts).
  const version = await effectivePrompt().catch((e) => {
    console.error("Laboratorio: no se pudieron leer las mejoras aprobadas; va el prompt del repositorio", e instanceof Error ? e.message : e);
    return null;
  });
  const body = agentBody(clinic, toolIds, voiceId, baseUrl, secret, main.id === clinic.id, version?.prompt ?? SYSTEM_PROMPT);

  let agentId = clinic.elevenlabs_agent_id;
  if (agentId) {
    const shared = await sql`select id from clinics where elevenlabs_agent_id = ${agentId} and id <> ${clinic.id} limit 1`;
    // Una ficha antigua puede haber heredado un ID compartido: crear uno propio sin modificar el de la otra clínica.
    if (shared.length) agentId = null;
  }
  let created = false;
  if (agentId) {
    try {
      await elevenlabs(`/v1/convai/agents/${agentId}`, { method: "PATCH", body: JSON.stringify(body) });
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
      agentId = null;
    }
  }
  if (!agentId) {
    const res = await elevenlabs<{ agent_id: string }>("/v1/convai/agents/create", { method: "POST", body: JSON.stringify(body) });
    agentId = res.agent_id;
    created = true;
  }
  // Sin las mejoras aprobadas (no se pudieron leer) no se guarda la huella: el próximo control la vuelve a publicar.
  const fingerprint = version ? agentFingerprint(clinic, voiceId, version.prompt, main.id === clinic.id) : null;
  await sql`
    update clinics set elevenlabs_agent_id = ${agentId}, elevenlabs_voice_id = coalesce(${voiceId ?? null}, elevenlabs_voice_id),
      agent_published_hash = ${fingerprint}, agent_published_at = now(), agent_publish_started_at = null, agent_publish_error = null
    where id = ${clinic.id}`;
  if (version) {
    await recordPromptVersion(version).catch((e) =>
      console.error("Laboratorio: no se pudo registrar la versión del prompt", e instanceof Error ? e.message : e));
  }
  return { agentId, created, voiceId, toolIds };
}
