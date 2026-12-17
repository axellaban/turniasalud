import { readAppointmentAccess } from "./agent/appointment-access";
import "server-only";
import { json, sql, type Sql, type TransactionSql } from "./db";
import { INBOUND_CONTEXT, buildDynamicVariables, findPatientByPhone, getClinic } from "./clinic";
import { agentVoiceId, sendChannelMessage, textToSpeech } from "./elevenlabs";
import { updateCampaignRecipient } from "./conversations";
import { notifyN8n } from "./n8n";
import { isHealthFormText, splitHealthFormMessage } from "./health-form";
import { wahaSeen, wahaSendBubbles, wahaSendText, wahaSendVoice, wahaTyping } from "./waha";
import { splitBubbles, toWhatsAppText } from "./whatsapp-style";
import { announcePause, checkChatFuse, guardIncoming, isMuted, notifyAxel } from "./chat-guard";
import { staffForPhone } from "./staff";
import { isTesterPhone } from "./testers";
import { chatIsActive, requireActiveWhatsapp, ChannelPausedError } from "./messaging-settings";
import type { Clinic } from "./types";
import { currentWahaConnection, currentWahaTransport, currentDemoWaha, demoWahaConnection, withDemoWaha, wahaConnectionById, wahaConnections, withWahaConnection } from "./waha-connections";

// Conversaciones de WhatsApp por WAHA + Custom Channel de ElevenLabs.
// WAHA entrega cada mensaje suelto; acá decidimos a qué conversación del
// agente pertenece y a qué chat va su respuesta.

/** Sin mensajes durante este tiempo, el próximo arranca una conversación nueva. */
export const IDLE_MINUTES = 15;
/** Un mensaje de campaña espera la respuesta del paciente hasta 3 días. */
const CAMPAIGN_REPLY_HOURS = 72;

export type TranscriptLine = { role: "user" | "agent"; message: string; at: string; voiceReplyFor?: string };

/** Lo último que se habló, para que el agente siga el hilo al arrancar una conversación nueva. */
export function recapTranscript(lines: TranscriptLine[], max = 1200): string {
  const text = lines.slice(-6).map((l) => `${l.role === "user" ? "Paciente" : "Agente"}: ${l.message.replace(/\s+/g, " ").trim()}`).join(" | ");
  return text.length > max ? `…${text.slice(-max)}` : text;
}

export type ChannelConversation = {
  id: string;
  channel_revision: number;
  waha_connection_id: string | null;
  clinic_id: string;
  phone: string;
  chat_id: string;
  elevenlabs_conversation_id: string | null;
  campaign_id: string | null;
  context: string | null;
  transcript: TranscriptLine[];
  /** El agente contesta con notas de voz (modo audio de la demo). */
  reply_with_voice: boolean;
  /** Revisión de la ficha de la clínica con la que arrancó la conversación del agente. */
  context_revision: number | null;
  last_activity_at: string;
  closed_at: string | null;
  created_at: string;
};

/**
 * Clínica que atiende el WhatsApp general de WAHA (la primera con ese proveedor, o la de por defecto).
 * Nunca una que tiene su propia línea (WAHA_CONNECTIONS), aunque esté pausada: esa clínica solo atiende
 * por su número, y el general no puede contestar como si fuera ella.
 */
export async function whatsappClinic(): Promise<Clinic> {
  const ownLines = [...new Set(wahaConnections().map((c) => c.clinicId))];
  const [clinic] = await sql<Clinic[]>`
    select * from clinics where whatsapp_provider = 'waha' and not is_demo
      ${ownLines.length ? sql`and id <> all(${ownLines}::uuid[])` : sql``}
    order by created_at limit 1`;
  return clinic ?? getClinic();
}

/** Marca un mensaje como procesado. Devuelve false si ya lo estaba (reintento del webhook). */
export async function claimEvent(key: string): Promise<boolean> {
  const rows = await sql`insert into channel_events (key) values (${key}) on conflict do nothing returning key`;
  return rows.length > 0;
}

/** Libera la marca si el envío falló, para que el reintento lo vuelva a procesar. */
export async function releaseEvent(key: string): Promise<void> {
  await sql`delete from channel_events where key = ${key}`;
}

const line = (role: TranscriptLine["role"], message: string): TranscriptLine => ({ role, message, at: new Date().toISOString() });

/** Solo cuando la persona pide una respuesta en audio, aunque ella haya escrito. */
export function requestsVoiceReply(text: string): boolean {
  const request = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/^\(audio\)\s*/, "").trim();
  const format = /\b(?:en audio|(?:por|un|una) (?:audio|nota de voz|mensaje de voz))\b/;
  if (!format.test(request) || /\b(?:no|sin|nunca) (?:\w+ ){0,4}(?:audio|nota de voz|mensaje de voz)\b/.test(request)) return false;
  return /^(?:en audio|por audio|una nota de voz|un audio)[\s,.!?¡¿]*$/.test(request)
    || /\b(?:manda\w*|envia\w*|deci\w*|respon\w*|contesta\w*|pasa\w*|recorda\w*|prefiero|quiero|pod\w*)\b/.test(request);
}

async function findOpen(db: Sql | TransactionSql, clinicId: string, phone: string): Promise<ChannelConversation | null> {
  const [conv] = await db<ChannelConversation[]>`
    select * from channel_conversations
    where clinic_id = ${clinicId} and phone = ${phone} and closed_at is null
      and waha_connection_id is not distinct from ${currentWahaTransport()?.id ?? null}::text
      and (last_activity_at > now() - make_interval(mins => ${IDLE_MINUTES})
        or (elevenlabs_conversation_id is null and created_at > now() - make_interval(hours => ${CAMPAIGN_REPLY_HOURS})))
    order by last_activity_at desc
    limit 1`;
  return conv ?? null;
}

/**
 * Guarda un mensaje saliente (campaña, lista de espera, respuesta a un pedido)
 * para que, si el paciente contesta, el agente sepa qué le escribimos.
 */
export async function registerOutbound(
  clinicId: string,
  msg: { phone: string; chatId: string; text: string; context: string; campaignId?: string },
): Promise<void> {
  const settings = await requireActiveWhatsapp();
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`${clinicId}:${msg.phone}`}, 0))`;
    await tx`update channel_conversations set closed_at = now() where clinic_id = ${clinicId} and phone = ${msg.phone} and closed_at is null
      and waha_connection_id is not distinct from ${currentWahaTransport()?.id ?? null}::text`;
    await tx`
      insert into channel_conversations ${tx({
        clinic_id: clinicId,
        waha_connection_id: currentWahaTransport()?.id ?? null,
        channel_revision: settings.revision,
        phone: msg.phone,
        chat_id: msg.chatId,
        campaign_id: msg.campaignId ?? null,
        context: `${msg.context} Ya le mandamos este mensaje por WhatsApp: «${msg.text}»`,
        transcript: json([line("agent", msg.text)]),
      })}`;
  });
}

/**
 * Pasa el mensaje del paciente al agente. Sigue la conversación abierta o
 * arranca una nueva, siempre con todas las variables dinámicas (si falta una,
 * ElevenLabs corta la conversación). `context` y `replyWithVoice` valen para
 * una conversación nueva (la demo del lead magnet).
 */
/** Una charla del mismo día que se cerró por inactividad: si el paciente vuelve, se sigue, no se empieza. */
const RESUME_HOURS = 12;

/** Lo último que se habló por este chat en las últimas horas, si la charla abierta ya venció. */
async function recentConversation(db: TransactionSql, clinicId: string, phone: string) {
  const [conv] = await db<Array<{ transcript: TranscriptLine[]; minutes: number }>>`
    select transcript, extract(epoch from now() - last_activity_at)::int / 60 as minutes from channel_conversations
    where clinic_id = ${clinicId} and phone = ${phone}
      and waha_connection_id is not distinct from ${currentWahaTransport()?.id ?? null}::text
      and last_activity_at > now() - make_interval(hours => ${RESUME_HOURS}) and jsonb_array_length(transcript) > 0
    order by last_activity_at desc limit 1`;
  return conv && conv.transcript.some((l) => l.role === "agent") ? conv : null;
}

/** Para que Sofi siga la charla en vez de saludar y presentarse otra vez. */
export function resumeContext(minutes: number, transcript: TranscriptLine[]): string {
  const ago = minutes < 60 ? `hace ${Math.max(1, minutes)} minutos` : `hace ${Math.round(minutes / 60)} horas`;
  return ` Ya venían hablando por este chat (el último mensaje fue ${ago}): es la misma charla, no una nueva. Respondé directo a lo que escribe ahora, sin saludar de nuevo. Lo último que se habló: ${recapTranscript(transcript)}`;
}

export async function forwardToAgent(
  clinic: Clinic,
  input: { messageId: string; chatId: string; phone: string; text: string },
  opts: { context?: string; replyWithVoice?: boolean; voiceForMessage?: boolean } = {},
): Promise<ForwardResult> {
  if (currentWahaConnection() && currentWahaConnection()!.clinicId !== clinic.id) throw new Error("La línea de WhatsApp no corresponde a esta clínica.");
  if (currentDemoWaha() && !clinic.is_demo) throw new Error("La línea de demos no atiende clínicas reales.");
  const settings = await requireActiveWhatsapp();
  // Cuándo llegó: sirve para notar a un bot que contesta al instante (ver chat-limits.ts).
  const receivedAt = new Date().toISOString();
  // Fuera de la transacción: son varias consultas y no conviene retener la conexión.
  // WhatsApp garantiza el número: si es del equipo del consultorio, Sofi lo sabe.
  const vars = await buildDynamicVariables(clinic, input.phone, { verifiedPhone: true });
  const staff = Boolean(await staffForPhone(clinic.id, input.phone));
  // Los avisos automáticos que le llegaron por este chat en las últimas horas (la confirmación de Smile
  // Connect, por ejemplo). Se leen antes de la transacción, que queda abierta mientras ElevenLabs responde:
  // así clinic_notices no queda tomada todo ese rato (frenaba los deploys, 17/12/2026).
  const recentNotices = await sql<Array<{ body: string; sent_at: Date }>>`
    select body, sent_at from clinic_notices
    where clinic_id = ${clinic.id} and phone = ${input.phone} and status = 'enviado'
      and kind = any(${["smile_paciente", "smile_confirmado", "smile_cancelado"]}::text[])
      and sent_at > now() - interval '6 hours'
    order by sent_at`;
  const result = await sql.begin(async (tx): Promise<ForwardResult> => {
    // Dos mensajes seguidos del mismo paciente no pueden abrir dos conversaciones.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`${clinic.id}:${input.phone}`}, 0))`;
    const open = await findOpen(tx, clinic.id, input.phone);
    // Topes de Sofi: un número en silencio, un bot o alguien que escribe sin parar no le llega.
    // La charla abierta se cierra, así tampoco se entrega una respuesta que estaba en camino.
    const guard = await guardIncoming(tx, clinic, input, open?.transcript ?? [], { staff });
    if (!guard.ok) {
      if (open) await tx`update channel_conversations set closed_at = now() where id = ${open.id}`;
      return { conversation_id: null, continued: false, blocked: guard.reason };
    }
    // Si la ficha de la clínica cambió durante la charla (alguien editó reglas, horarios o
    // prestaciones), el agente arranca una conversación nueva con los datos actuales y un
    // resumen de lo que ya se habló. ElevenLabs fija las variables al empezar cada conversación.
    const revision = clinic.context_revision ?? null;
    const stale = Boolean(open?.elevenlabs_conversation_id) && open!.context_revision != null && revision != null && open!.context_revision !== revision;
    await tx`
      update channel_conversations set closed_at = now()
      where clinic_id = ${clinic.id} and phone = ${input.phone} and closed_at is null and id is distinct from ${open?.id ?? null}::uuid
        and waha_connection_id is not distinct from ${currentWahaTransport()?.id ?? null}::text`;

    vars.conversation_context = open?.context ?? opts.context ?? INBOUND_CONTEXT;
    // La charla abierta venció (15 minutos sin mensajes) pero es del mismo día: Sofi la retoma.
    const previous = open ? null : await recentConversation(tx, clinic.id, input.phone);
    if (previous) vars.conversation_context += resumeContext(previous.minutes, previous.transcript);
    if (stale && open?.transcript.length) vars.conversation_context += ` La información de la clínica o tus herramientas se actualizaron durante esta charla: usá las de ahora, aunque antes hayas dicho que no podías hacer algo. Lo último que se habló: ${recapTranscript(open.transcript)}`;
    vars.campaign_id = open?.campaign_id ?? "ninguna";
    // El webhook decide: un audio del paciente, o un pedido de audio en una línea propia con voz.
    const voiceForMessage = Boolean(opts.voiceForMessage);
    // Los avisos automáticos que le llegaron por este chat después de la última respuesta de Sofi (la
    // confirmación de Smile Connect, por ejemplo). Sin esto, Sofi le volvía a decir «le aviso apenas quede
    // hecho» a una paciente que ya tenía la confirmación (Micaela, 17/12/2026).
    const lastAgentAt = open?.transcript.findLast((l) => l.role === "agent")?.at;
    const sentNotices = recentNotices.filter((n) => !lastAgentAt || new Date(n.sent_at).getTime() > new Date(lastAgentAt).getTime());
    const noticeNote = sentNotices.length
      ? `\n[Ya le llegó por este chat, en un aviso automático: ${sentNotices.map((n) => `«${n.body.replace(/\s+/g, " ").trim().slice(0, 400)}»`).join(" ")}. Tenelo en cuenta: no le digas que le vas a avisar de eso ni lo repitas.]`
      : "";
    const text = `${guard.text}${noticeNote}${voiceForMessage ? "\n[Canal: esta respuesta se enviará como nota de voz. Respondé a lo que pide con frases breves para escuchar.]" : ""}`;
    const res = await sendChannelMessage({
      messageId: input.messageId,
      text,
      userIdentifier: input.phone,
      conversationId: stale ? undefined : open?.elevenlabs_conversation_id,
      dynamicVariables: vars,
    });

    const userLine = json([{ role: "user", message: guard.text, at: receivedAt, ...(voiceForMessage && { voiceReplyFor: input.messageId }) }]);
    if (open) {
      await tx`
        update channel_conversations set
          elevenlabs_conversation_id = ${res.conversation_id},
          context_revision = ${revision},
          chat_id = ${input.chatId},
          transcript = transcript || ${userLine},
          last_activity_at = now()
        where id = ${open.id}`;
    } else {
      await tx`
        insert into channel_conversations ${tx({
          clinic_id: clinic.id,
          waha_connection_id: currentWahaTransport()?.id ?? null,
          channel_revision: settings.revision,
          phone: input.phone,
          chat_id: input.chatId,
          elevenlabs_conversation_id: res.conversation_id,
          context: opts.context ?? null,
          reply_with_voice: opts.replyWithVoice ?? false,
          context_revision: revision,
          transcript: userLine,
        })}
        on conflict (elevenlabs_conversation_id) do update set
          closed_at = null, chat_id = excluded.chat_id, last_activity_at = now(),
          transcript = channel_conversations.transcript || excluded.transcript`;
    }
    return { conversation_id: res.conversation_id, continued: Boolean(open?.elevenlabs_conversation_id) && !stale };
  });
  // Visto y, mientras Sofi piensa, «escribiendo…», como con una persona.
  if (!result.blocked && result.conversation_id) {
    await wahaSeen(input.chatId);
    await wahaTyping(input.chatId);
  }
  if (result.blocked === "exceso") await announcePause(clinic, input.phone, input.chatId, wahaSendText);
  if (!result.blocked) await checkChatFuse(clinic).catch((e) => console.error("Fusible de chat: no se pudo revisar", e instanceof Error ? e.message : e));
  return result;
}

export type ForwardResult = {
  conversation_id: string | null;
  continued: boolean;
  /** Sofi no recibió el mensaje por un límite (ver chat-guard.ts). */
  blocked?: "silenciado" | "bot" | "exceso";
};

// ---------------------------------------------------------------------------
// Respuestas del agente (webhook del Custom Channel)
// ---------------------------------------------------------------------------
export type ChannelReply = {
  version?: string;
  conversation_id: string;
  user_message_ids?: string[];
  status: "completed" | "failed" | string;
  data?: Array<{ type: string; event?: Record<string, unknown> }>;
  error?: string | null;
};

/** Une las respuestas del turno en un solo mensaje y detecta si el agente cerró la conversación. Puro. */
export function summarizeReply(reply: ChannelReply): { text: string; ended: boolean; responseIds: string[] } {
  const texts: string[] = [];
  const responseIds: string[] = [];
  let ended = false;
  for (const item of reply.data ?? []) {
    const event = item.event ?? {};
    if (item.type === "agent_response" && typeof event.agent_response === "string" && event.agent_response.trim()) {
      texts.push(event.agent_response.trim());
      if (typeof event.response_id === "string") responseIds.push(event.response_id);
    }
    if (item.type === "agent_tool_response" && event.tool_name === "end_call" && event.status === "success") ended = true;
  }
  return { text: texts.join("\n\n"), ended, responseIds };
}

export { toWhatsAppText };

export const AUDIO_FAILED_REPLY = "Perdón, no pude escuchar el audio. Me lo escribís?";
export const MEDIA_ONLY_REPLY =
  "No pude ver esa foto o archivo. Me contás por escrito qué necesitás? Si es la credencial o una orden médica, probá mandar otra foto con buena luz, o traela el día del turno.";
export const FAILED_REPLY = "Perdón, tuve un problema para responderte. Me lo escribís de nuevo en un ratito?";

export type ReplyOutcome =
  | { status: "unknown_conversation" }
  | { status: "duplicate" | "inactive" | "paused" }
  | { status: "send_failed"; error: string }
  | { status: "sent" | "empty"; ended: boolean };

export async function handleReply(reply: ChannelReply): Promise<ReplyOutcome> {
  const [conv] = await sql<ChannelConversation[]>`
    select * from channel_conversations where elevenlabs_conversation_id = ${reply.conversation_id}`;
  // Puede llegar antes de que terminemos de guardar la conversación: un 409 hace que ElevenLabs reintente.
  if (!conv) return { status: "unknown_conversation" };

  if (conv.waha_connection_id === "demo-estetica") {
    const demo = demoWahaConnection();
    if (!demo?.enabled || demo.revision !== conv.channel_revision) return { status: "inactive" };
    const [active] = await sql`select 1 from demo_whatsapp_chats d join clinics c on c.id = d.clinic_id
      where d.phone = ${conv.phone} and d.clinic_id = ${conv.clinic_id} and c.is_demo
        and d.expires_at > now()`;
    if (!active) return { status: "inactive" };
    return withDemoWaha(demo, () => deliverReply(reply, conv));
  }
  if (conv.waha_connection_id) {
    const own = wahaConnectionById(conv.waha_connection_id);
    // Nunca usar el WAHA general si una conexión se pausó, borró o reasignó.
    if (!own || !own.enabled || own.clinicId !== conv.clinic_id || own.revision !== conv.channel_revision) return { status: "inactive" };
    return withWahaConnection(own, () => deliverReply(reply, conv));
  }
  return deliverReply(reply, conv);
}

async function deliverReply(reply: ChannelReply, conv: ChannelConversation): Promise<ReplyOutcome> {

  if (conv.closed_at || !(await chatIsActive(conv.chat_id, conv.channel_revision))) return { status: "inactive" };
  // El equipo tomó el chat mientras Sofi escribía (lo pausó en el panel, con pausar_chat o contestando
  // desde el celular): esa respuesta ya no se manda ni queda en la charla. Al reactivarla, Sofi sigue
  // con el próximo mensaje del paciente.
  if (await isMuted(conv.clinic_id, conv.phone)) {
    console.log(JSON.stringify({ evento: "respuesta-descartada", motivo: "chat en pausa", clinica: conv.clinic_id }));
    return { status: "paused" };
  }

  const { text: agentText, ended, responseIds } = summarizeReply(reply);
  const ids = [...(reply.user_message_ids ?? [])].sort();
  const key = `out:${reply.conversation_id}:${(ids.length ? ids : responseIds).join(",") || reply.status}`;
  if (!(await claimEvent(key))) return { status: "duplicate" };

  const failed = reply.status === "failed";
  const noCredits = failed && /(?:0 credits remaining|insufficient.{0,20}credits|exceeds your quota)/i.test(String(reply.error ?? ""));
  if (failed) console.error("Custom Channel: el agente no pudo responder", reply.conversation_id, reply.error);
  const clinic = noCredits ? await getClinic(conv.clinic_id) : null;
  const text = noCredits && clinic?.handoff_phone
    ? `No pude completar la respuesta en este momento. Puede comunicarse con recepción al ${clinic.handoff_phone}. Si pidió un turno o un cambio, espere la confirmación antes de darlo por realizado.`
    : failed ? FAILED_REPLY : agentText;
  // La plantilla de la ficha de salud va en un mensaje aparte y tal cual, para copiarla sola. Lo demás,
  // como lo escribiría una persona: sin negritas ni «¿», en burbujas cortas.
  const parts = (failed ? [text] : splitHealthFormMessage(text))
    .map((part) => (isHealthFormText(part) ? part : toWhatsAppText(part)))
    .filter(Boolean);
  const delivered = parts.join("\n\n");

  if (parts.length) {
    const requestedVoice = conv.transcript.some((t) => t.voiceReplyFor && ids.includes(t.voiceReplyFor));
    const [first, ...rest] = parts;
    const voice = !failed && (conv.reply_with_voice || requestedVoice) && !isHealthFormText(first);
    const [opening, ...more] = voice || isHealthFormText(first) ? [first] : splitBubbles(first);
    try {
      if (voice) await sendVoiceReply(conv, opening, requestedVoice);
      else await wahaSendText(conv.chat_id, opening);
    } catch (e) {
      if (e instanceof ChannelPausedError) return { status: "inactive" };
      await releaseEvent(key);
      return { status: "send_failed", error: e instanceof Error ? e.message : String(e) };
    }
    // Ya salió la primera: si falla una de las siguientes, no se reintenta todo (duplicaría la primera).
    if (more.length || rest.length) {
      await wahaSendBubbles(conv.chat_id, [...more, ...rest], { continuing: true })
        .catch((e) => console.error("Canal: no se pudo mandar una burbuja", e instanceof Error ? e.message : e));
    }
  }

  // Sofi contestó sin texto (a propósito): el mensaje del paciente no quedó perdido, no hay que rescatarlo.
  const unanswered = delivered ? undefined : unansweredLines(conv.transcript).at(-1);
  if (unanswered) {
    const mark = `${conv.id}:${Date.parse(unanswered.at)}`;
    await claimEvent(`rescate:${mark}`);
    await claimEvent(`rescate-aviso:${mark}`);
  }

  const [updated] = await sql<ChannelConversation[]>`
    update channel_conversations set
      transcript = transcript || ${json(delivered ? [line("agent", delivered)] : [])},
      last_activity_at = now(),
      closed_at = case when ${ended || failed} then now() else closed_at end
    where id = ${conv.id}
    returning *`;
  await savePanelConversation(updated, ended);
  if (failed) {
    const error = noCredits ? "ElevenLabs agotó los créditos: la respuesta del agente no se envió." : "El proveedor falló: la respuesta del agente no se envió.";
    await sql`update conversations set status = 'failed',
      analysis = coalesce(analysis, '{}'::jsonb) || ${json({ delivery: { error, at: new Date().toISOString() } })}
      where elevenlabs_conversation_id = ${reply.conversation_id} and clinic_id = ${conv.clinic_id}`;
    if (noCredits && await claimEvent(`provider-credit-alert:${conv.clinic_id}:${new Date().toISOString().slice(0, 13)}`)) {
      await notifyAxel(`⚠️ Turnia · ${clinic?.name ?? "Sofi"}: ElevenLabs agotó los créditos y no puede entregar respuestas. Revisá el saldo en ElevenLabs y probá una respuesta por WhatsApp después de cargarlo.`).catch(() => {});
    }
  }
  return { status: text ? "sent" : "empty", ended };
}

const agentVoices = new Map<string, string | null>();

async function voiceOfAgent(agentId: string): Promise<string | null> {
  if (agentVoices.has(agentId)) return agentVoices.get(agentId) ?? null;
  try {
    const voice = await agentVoiceId(agentId);
    agentVoices.set(agentId, voice);
    return voice;
  } catch (e) {
    // Sin guardar: si ElevenLabs falló un momento, la próxima nota lo vuelve a intentar.
    console.error("Canal: no se pudo leer la voz del agente", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Voz de la nota: la de la clínica que atiende (su voz guardada o la de su agente), así un consultorio
 * suena igual que en sus llamadas. Las clínicas que arma la demo no tienen agente: usan la general.
 */
async function replyVoiceId(clinicId: string): Promise<string | null> {
  const clinic = await getClinic(clinicId).catch(() => null);
  if (clinic?.elevenlabs_voice_id) return clinic.elevenlabs_voice_id;
  if (clinic?.elevenlabs_agent_id) {
    const voice = await voiceOfAgent(clinic.elevenlabs_agent_id);
    if (voice) return voice;
  }
  if (currentDemoWaha()) {
    const main = await getClinic();
    if (main.elevenlabs_voice_id) return main.elevenlabs_voice_id;
    const voice = main.elevenlabs_agent_id ? await voiceOfAgent(main.elevenlabs_agent_id) : null;
    if (voice) return voice;
  }
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID;
  const main = await getClinic();
  if (main.elevenlabs_voice_id) return main.elevenlabs_voice_id;
  return main.elevenlabs_agent_id ? voiceOfAgent(main.elevenlabs_agent_id) : null;
}

/** Contesta con una nota de voz; si no se puede (sin voz, TTS o WAHA sin envío de audio), manda el texto. */
async function sendVoiceReply(conv: ChannelConversation, text: string, requestedVoice: boolean): Promise<void> {
  const hasLink = /https?:\/\//.test(text);
  // El paciente tiene el enlace incluso si después falla la nota de voz.
  if (hasLink) await wahaSendText(conv.chat_id, text);
  try {
    const voiceId = await replyVoiceId(conv.clinic_id);
    if (!voiceId) throw new Error("no hay voz configurada");
    const spoken = text.replace(/[*_~`]/g, "").replace(/https?:\/\/\S+/g, "el enlace del mensaje escrito");
    const audio = await textToSpeech(spoken, voiceId);
    if (!(await chatIsActive(conv.chat_id, conv.channel_revision))) throw new ChannelPausedError();
    await wahaSendVoice(conv.chat_id, audio, { convert: !requestedVoice });
  } catch (e) {
    if (e instanceof ChannelPausedError) throw e;
    console.error("No se pudo mandar la nota de voz; se entrega el texto", e instanceof Error ? e.message : e);
    if (!hasLink) await wahaSendText(conv.chat_id, text);
  }
}

/**
 * Deja la conversación en el panel (Conversaciones) mientras ocurre. Si después
 * llega el webhook post-conversación, ese la completa con resumen y resultado.
 */
async function savePanelConversation(conv: ChannelConversation, ended: boolean): Promise<void> {
  if (!conv.elevenlabs_conversation_id) return;
  const temporaryAccess = await readAppointmentAccess({
    clinicId: conv.clinic_id, patientPhone: conv.phone, conversationId: conv.elevenlabs_conversation_id,
  });
  const patient = temporaryAccess ? null : await findPatientByPhone(conv.clinic_id, conv.phone);
  const started = new Date(conv.created_at).getTime();
  const transcript = conv.transcript.map((t) => ({
    role: t.role,
    message: t.message,
    time_in_call_secs: Math.max(0, Math.round((new Date(t.at).getTime() - started) / 1000)),
  }));
  const direction = conv.campaign_id || (conv.context && conv.context !== INBOUND_CONTEXT) ? "saliente" : "entrante";
  const row = {
    clinic_id: conv.clinic_id,
    patient_id: patient?.id ?? null,
    campaign_id: temporaryAccess ? null : conv.campaign_id,
    elevenlabs_conversation_id: conv.elevenlabs_conversation_id,
    channel: "whatsapp" as const,
    direction,
    started_at: conv.created_at,
    status: ended ? "done" : "in-progress",
    transcript: json(transcript),
    // Modo prueba: la charla de un tester queda marcada (fuera del resumen diario y de las métricas).
    is_test: await isTesterPhone(conv.clinic_id, conv.phone),
  };
  await sql`
    insert into conversations ${sql(row)}
    on conflict (elevenlabs_conversation_id) do update set
      is_test = conversations.is_test or excluded.is_test,
      patient_id = case when ${Boolean(temporaryAccess)} then null else coalesce(conversations.patient_id, excluded.patient_id) end,
      campaign_id = case when ${Boolean(temporaryAccess)} then null else conversations.campaign_id end,
      status = case when conversations.status = 'failed' or conversations.summary is not null then conversations.status else excluded.status end,
      transcript = excluded.transcript`;

  if (patient) await sql`update patients set last_contact_at = now() where id = ${patient.id}`;
  if (conv.campaign_id && patient) {
    await updateCampaignRecipient(conv.campaign_id, patient.id, { agent_id: "", conversation_id: conv.elevenlabs_conversation_id, transcript });
  }
  if (ended) {
    await notifyN8n("conversacion.finalizada", {
      clinic_id: conv.clinic_id,
      conversation_id: conv.elevenlabs_conversation_id,
      channel: "whatsapp",
      patient: patient ? { id: patient.id, name: patient.full_name, phone: patient.phone } : null,
      summary: null,
      intent: null,
      outcome: null,
      satisfaction: null,
    });
  }
}

// ---------------------------------------------------------------------------
// Rescate: el mensaje del paciente que quedó sin respuesta
// ---------------------------------------------------------------------------

/** Si en este tiempo Sofi no contestó, el mensaje del paciente se le vuelve a mandar. */
export const REPLY_WAIT_SECONDS = 90;
/** Más viejo que esto ya no se rescata solo: lo sigue una persona. */
const RESCUE_WINDOW_HOURS = 2;

/**
 * Lo que escribió el paciente después de la última respuesta de Sofi (vacío si ella ya contestó). Puro.
 */
export function unansweredLines(transcript: TranscriptLine[]): TranscriptLine[] {
  const lastAgent = transcript.findLastIndex((l) => l.role === "agent");
  return transcript.slice(lastAgent + 1).filter((l) => l.role === "user");
}

/**
 * ElevenLabs recibe el mensaje (202) y lo procesa después. El 17/12 aceptó dos mensajes de pacientes
 * que seguían una charla («Jueves 17/12 a las 17 hs.», «14:30») y nunca corrió el turno: no hubo
 * respuesta ni error, y las dos quedaron esperando. Acá se busca la charla abierta cuyo último
 * mensaje es del paciente y lleva más de REPLY_WAIT_SECONDS sin respuesta: se le vuelve a mandar a
 * Sofi en una conversación nueva con lo que ya se habló. Si tampoco contesta, se avisa a Axel.
 * Corre a los 90 segundos de cada mensaje y en la tarea de cada 10 minutos.
 */
export async function rescueUnanswered(opts: { clinicId?: string; phone?: string; now?: Date } = {}): Promise<{ reintentados: number; avisados: number }> {
  const now = opts.now ?? new Date();
  const rows = await sql<ChannelConversation[]>`
    select * from channel_conversations
    where closed_at is null and elevenlabs_conversation_id is not null
      and last_activity_at > now() - make_interval(hours => ${RESCUE_WINDOW_HOURS})
      ${opts.clinicId ? sql`and clinic_id = ${opts.clinicId}` : sql``}
      ${opts.phone ? sql`and phone = ${opts.phone}` : sql``}`;
  const result = { reintentados: 0, avisados: 0 };
  for (const conv of rows) {
    const pending = unansweredLines(conv.transcript);
    const last = pending.at(-1);
    if (!last) continue;
    const age = now.getTime() - Date.parse(last.at);
    if (!(age >= REPLY_WAIT_SECONDS * 1000 && age <= RESCUE_WINDOW_HOURS * 3600_000)) continue;
    try {
      const outcome = await inConversationLine(conv, () => rescueOne(conv, pending, age));
      if (outcome === "reintentado") result.reintentados++;
      if (outcome === "avisado") result.avisados++;
    } catch (e) {
      console.error("Rescate: no se pudo volver a mandar el mensaje", e instanceof Error ? e.message : e);
    }
  }
  return result;
}

/** Corre `work` con la línea de WhatsApp de la conversación (la de la clínica, la de demos o la general). */
async function inConversationLine<T>(conv: ChannelConversation, work: () => Promise<T>): Promise<T | "inactivo"> {
  if (conv.waha_connection_id === "demo-estetica") {
    const demo = demoWahaConnection();
    return demo?.enabled ? withDemoWaha(demo, work) : "inactivo";
  }
  if (conv.waha_connection_id) {
    const own = wahaConnectionById(conv.waha_connection_id);
    return own?.enabled && own.clinicId === conv.clinic_id ? withWahaConnection(own, work) : "inactivo";
  }
  return work();
}

async function rescueOne(conv: ChannelConversation, pending: TranscriptLine[], age: number): Promise<"reintentado" | "avisado" | "nada"> {
  if (!(await chatIsActive(conv.chat_id, conv.channel_revision))) return "nada";
  // Si el equipo pausó el chat (o contestó desde el celular), no es un mensaje perdido.
  if (await isMuted(conv.clinic_id, conv.phone)) return "nada";
  const last = pending.at(-1)!;
  const mark = `${conv.id}:${Date.parse(last.at)}`;
  const clinic = await getClinic(conv.clinic_id);
  if (await claimEvent(`rescate:${mark}`)) {
    const vars = await buildDynamicVariables(clinic, conv.phone, { verifiedPhone: true });
    const before = conv.transcript.slice(0, conv.transcript.length - pending.length);
    const minutes = before.length ? Math.round((Date.parse(last.at) - Date.parse(before.at(-1)!.at)) / 60_000) : 0;
    vars.conversation_context = (conv.context ?? INBOUND_CONTEXT) + (before.length ? resumeContext(minutes, before) : "");
    vars.campaign_id = conv.campaign_id ?? "ninguna";
    let res: { conversation_id: string };
    try {
      res = await sendChannelMessage({
        messageId: `rescate-${mark}`,
        text: pending.map((l) => l.message).join("\n"),
        userIdentifier: conv.phone,
        dynamicVariables: vars,
      });
    } catch (e) {
      await releaseEvent(`rescate:${mark}`);
      throw e;
    }
    // La respuesta tardía de la conversación anterior, si llegara, ya no encuentra esta charla y no se duplica.
    await sql`
      update channel_conversations set elevenlabs_conversation_id = ${res.conversation_id}, context_revision = ${clinic.context_revision ?? null}
      where id = ${conv.id} and closed_at is null`;
    console.warn(JSON.stringify({
      evento: "rescate-sin-respuesta", clinica: conv.clinic_id, conversacion_anterior: conv.elevenlabs_conversation_id,
      conversacion_nueva: res.conversation_id, segundos_sin_respuesta: Math.round(age / 1000),
    }));
    return "reintentado";
  }
  // Ya se reintentó y Sofi sigue sin contestar: que lo sepa una persona.
  if (age >= 2 * REPLY_WAIT_SECONDS * 1000 && (await claimEvent(`rescate-aviso:${mark}`))) {
    const patient = await findPatientByPhone(conv.clinic_id, conv.phone).catch(() => null);
    await notifyAxel(
      `⚠️ Turnia · ${clinic.name}: ${clinic.agent_name || "Sofi"} no le contestó a ${patient?.full_name ?? "un paciente"} (+${conv.phone}), ni al volver a mandarle el mensaje. ` +
      `Lo último que escribió: «${last.message.slice(0, 200)}». Escribile desde el WhatsApp del consultorio.`,
    );
    return "avisado";
  }
  return "nada";
}
