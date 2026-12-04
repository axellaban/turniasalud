import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "../db";
import type { Clinic } from "../types";
import { getOutreach, recordDemo, recordOpen, type Outreach } from "../sales/outreach";
import { AXEL_WHATSAPP } from "../sales/contacto-axel";
import { createDemoClinic, type DemoInput } from "./session";
import { manualProfile } from "./profile";
import { demoAgentContext } from "./flow";
import { demoKeyword, demoKeywordBase, outreachDemoProfile, parseDemoKeyword } from "./outreach-profile";
import { claimEvent, forwardToAgent, requestsVoiceReply } from "../channel";
import { currentDemoWaha, demoWahaConnection } from "../waha-connections";
import { wahaSendText } from "../waha";
import { captureLater } from "../analytics-server";
import { demoDistinctId } from "../analytics-shared";

type Binding = { phone: string; outreach_id: string; clinic_id: string; session_id: string; profile_version: string; activation_message_id: string };
const profileVersion = (p: Outreach) => createHash("sha256").update(JSON.stringify([outreachDemoProfile(p), p.demo_info])).digest("hex");

/** Estable y único: dos clínicas con el mismo nombre reciben códigos distintos. */
export async function ensureDemoWhatsappCode(p: Outreach): Promise<string> {
  if (p.vertical !== "estetica") throw new Error("Esta demo por WhatsApp es para clínicas estéticas.");
  const [saved] = await sql<{ code: string }[]>`select code from demo_whatsapp_codes where outreach_id = ${p.id}`;
  if (saved) return saved.code;
  const base = demoKeywordBase(outreachDemoProfile(p).nombre);
  for (let attempt = 0; attempt < 8; attempt++) {
    // Sin guiones: la palabra clave es SOFI + el código, todo junto (SOFIAUREA, SOFIAUREA2).
    const code = attempt ? `${base}${attempt < 4 ? attempt + 1 : randomBytes(2).toString("hex")}` : base;
    const [created] = await sql<{ code: string }[]>`insert into demo_whatsapp_codes (outreach_id, code)
      values (${p.id}, ${code}) on conflict do nothing returning code`;
    if (created) return created.code;
    const [concurrent] = await sql<{ code: string }[]>`select code from demo_whatsapp_codes where outreach_id = ${p.id}`;
    if (concurrent) return concurrent.code;
  }
  throw new Error("No se pudo generar un código único para la demo.");
}

export async function demoWhatsappAccess(p: Outreach) {
  if (p.vertical !== "estetica") return null;
  const code = await ensureDemoWhatsappCode(p);
  const connection = demoWahaConnection();
  const phone = connection?.phone ?? null;
  const keyword = demoKeyword(code);
  const link = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(keyword)}` : null;
  const share = phone && link ? `Ya está lista Sofi de ${outreachDemoProfile(p).nombre}.\n\nEscribile al +${phone} y mandale: ${keyword}\n${link}\n\nProbala como una paciente: preguntale por un tratamiento, un precio o un turno. También podés mandarle audios. La agenda es de prueba.` : null;
  return { code, keyword, phone, link, share, enabled: Boolean(connection?.enabled) };
}

/**
 * El link de la demo por WhatsApp (wa.me con la palabra clave escrita) de cada clínica que ya tiene código, para
 * usarlo como {link} en sus mensajes. Vacío si la línea de demos no está habilitada.
 */
export async function whatsappDemoLinks(ids: string[]): Promise<Map<string, string>> {
  const connection = demoWahaConnection();
  if (!ids.length || !connection?.enabled || !connection.phone) return new Map();
  const rows = await sql<{ outreach_id: string; code: string }[]>`select outreach_id, code from demo_whatsapp_codes where outreach_id in ${sql(ids)}`;
  return new Map(rows.map((r) => [r.outreach_id, `https://wa.me/${connection.phone}?text=${encodeURIComponent(demoKeyword(r.code))}`]));
}

export async function activeWhatsappDemo(phone: string): Promise<Binding | null> {
  const [binding] = await sql<Binding[]>`select d.* from demo_whatsapp_chats d join clinics c on c.id = d.clinic_id
    where d.phone = ${phone} and d.expires_at > now() and c.is_demo`;
  return binding ?? null;
}

async function activate(input: DemoInput, p: Outreach): Promise<Binding> {
  const connection = currentDemoWaha();
  if (!connection?.enabled) throw new Error("La línea de demos está pausada.");
  const old = await activeWhatsappDemo(input.phone);
  const version = profileVersion(p);
  if (old?.outreach_id === p.id && old.profile_version === version) return old;
  // Mismo generador y mismos datos que /p/<código>, sin scraping ni llamadas a un LLM.
  // Cada chat recibe su propia agenda de prueba, como cada sesión de la demo web.
  const clinic = await createDemoClinic(manualProfile(outreachDemoProfile(p), p.demo_info), "");
  return sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`demo-wa:${input.phone}`}, 0))`;
    const [previous] = await tx<Binding[]>`select * from demo_whatsapp_chats where phone = ${input.phone} for update`;
    await tx`update channel_conversations set closed_at = now() where phone = ${input.phone}
      and waha_connection_id = ${connection.id} and closed_at is null`;
    if (previous) await tx`update demo_sessions set status = 'terminada', updated_at = now() where id = ${previous.session_id}`;
    const [lead] = p.lead_id ? [{ id: p.lead_id }] : await tx<{ id: string }[]>`insert into leads (name, phone, organization, source, message)
      values (${p.business_name || p.name}, ${input.phone}, ${clinic.name}, 'demo-whatsapp', 'Probó la demo de estética por código') returning id`;
    const [session] = await tx<{ id: string }[]>`insert into demo_sessions
      (phone, chat_id, website, clinic_id, lead_id, status, request_message_id, channel_revision, outreach_code, waha_connection_id)
      values (${input.phone}, ${input.chatId}, '', ${clinic.id}, ${lead.id}, 'chat', ${`${connection.id}:${input.messageId}`},
        ${connection.revision}, ${p.code}, ${connection.id}) returning id`;
    const [binding] = await tx<Binding[]>`insert into demo_whatsapp_chats
      (phone, outreach_id, clinic_id, session_id, profile_version, activation_message_id)
      values (${input.phone}, ${p.id}, ${clinic.id}, ${session.id}, ${version}, ${input.messageId})
      on conflict (phone) do update set outreach_id = excluded.outreach_id, clinic_id = excluded.clinic_id,
        session_id = excluded.session_id, profile_version = excluded.profile_version,
        activation_message_id = excluded.activation_message_id, expires_at = now() + interval '24 hours' returning *`;
    await tx`update sales_outreach set lead_id = coalesce(lead_id, ${lead.id}) where id = ${p.id}`;
    return binding;
  });
}

export async function handleOutreachWhatsappDemo(input: DemoInput, opts: { audio?: boolean } = {}) {
  const connection = currentDemoWaha();
  if (!connection) throw new Error("Falta el transporte de la demo.");
  const said = input.text.replace(/^\(audio\)\s*/, "").trim();
  const binding = await activeWhatsappDemo(input.phone);
  if (/^(salir|terminar|finalizar|stop)$/i.test(said)) {
    await sql.begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`demo-wa:${input.phone}`}, 0))`;
      await tx`update demo_whatsapp_chats set expires_at = now() where phone = ${input.phone}`;
      await tx`update channel_conversations set closed_at = now() where phone = ${input.phone} and waha_connection_id = ${connection.id} and closed_at is null`;
      if (binding) await tx`update demo_sessions set status = 'terminada', updated_at = now() where id = ${binding.session_id}`;
    });
    await wahaSendText(input.chatId, `Gracias por probar a Sofi. Para seguir con Axel, escribile a https://wa.me/${AXEL_WHATSAPP}. Podés volver a empezar mandando la palabra clave de tu clínica.`);
    return "terminada";
  }
  const keyword = parseDemoKeyword(said);
  // Ya dentro de una clínica, «piel» o «láser» son consultas, aunque otra clínica use ese código.
  // Cambiar de clínica requiere la palabra clave (SOFIAUREA) o «DEMO CODIGO» de las primeras invitaciones.
  const [match] = keyword.code && (!binding || keyword.explicit)
    ? await sql<{ outreach_id: string }[]>`select outreach_id from demo_whatsapp_codes where replace(code, '-', '') = ${keyword.code}` : [];
  // Con la demo abierta, una palabra clave que no existe («Sofi gracias») es parte de la charla, no un error.
  const sigue = binding && (!keyword.explicit || /^sofi\b/i.test(said));
  const p = match ? await getOutreach(match.outreach_id) : sigue ? await getOutreach(binding.outreach_id) : null;
  if (!p || p.vertical !== "estetica") {
    // Una única orientación por cada cuarto de hora, sin invocar al agente ni transcribir contactos viejos.
    if (keyword.explicit || await claimEvent(`demo-wa-help:${input.phone}:${Math.floor(Date.now() / 900_000)}`)) {
      await wahaSendText(input.chatId, keyword.explicit
        ? "No encontré esa palabra clave. Copiá y pegá la que te pasó Axel: SOFI y el nombre de tu clínica, todo junto."
        : "Hola! Este es el WhatsApp de las demos de Sofi para clínicas estéticas. Mandame la palabra clave que te pasó Axel (SOFI y el nombre de tu clínica) para abrir la tuya.");
    }
    return "sin_codigo";
  }
  const active = await activate(input, p);
  if (match) {
    await recordOpen(p.code);
    await recordDemo(p.code, p.lead_id);
    await wahaSendText(input.chatId, `Hola! Soy Sofi de ${outreachDemoProfile(p).nombre}. Esta es una demo con agenda de prueba. Podés escribirme o mandarme un audio como si fueras una paciente. En qué te puedo ayudar?`);
    return "activada";
  }
  // Otra activación concurrente gana: una respuesta de la clínica anterior nunca se entrega.
  const still = await activeWhatsappDemo(input.phone);
  if (still?.clinic_id !== active.clinic_id) return "cambio_de_clinica";
  const [clinic] = await sql<Clinic[]>`select * from clinics where id = ${active.clinic_id} and is_demo`;
  if (!clinic) throw new Error("La clínica de prueba ya no está disponible.");
  await sql`update demo_whatsapp_chats set expires_at = now() + interval '24 hours' where phone = ${input.phone} and clinic_id = ${clinic.id}`;
  await sql`update demo_sessions set updated_at = now() where id = ${active.session_id}`;
  captureLater("demo_message_sent", demoDistinctId(active.session_id), { via: "whatsapp", mode: opts.audio ? "audio" : "chat", audio: Boolean(opts.audio) });
  await forwardToAgent(clinic, input, {
    context: demoAgentContext(clinic.name, { defaultHours: !clinic.hours_text }) + ` Para hablar con Axel al terminar: https://wa.me/${AXEL_WHATSAPP}.`,
    voiceForMessage: Boolean(opts.audio) || requestsVoiceReply(input.text),
  });
  return "chat";
}
