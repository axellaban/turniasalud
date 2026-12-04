import "server-only";
import { claimProfileHandoff } from "./handoff";
import { randomBytes } from "node:crypto";
import { sql } from "../db";
import { saveInitialImport } from "../clinic-imports";
import type { ScrapeResult } from "./scraper";
import { env } from "../env";
import { buildDynamicVariables, getClinic } from "../clinic";
import { forwardToAgent } from "../channel";
import { startPhoneCall, voiceLlmFor } from "../elevenlabs";
import { syncLeadsToSheet } from "../leads-sheet";
import { syncTurniaSheet } from "../sheets/turnia-sheet";
import { notifyN8n } from "../n8n";
import { captureLater } from "../analytics-server";
import { demoDistinctId } from "../analytics-shared";
import { wahaSendText } from "../waha";
import { chatIsActive, requireActiveWhatsapp } from "../messaging-settings";
import type { Clinic } from "../types";
import { DEMO_TEXTS, clinicTestContext, demoAgentContext, hostOf, parseCommand, parseDemoRequest, parseModeChoice, type DemoMode, type DemoStatus } from "./flow";
import { buildProfile, manualProfile, type DemoProfile } from "./profile";
import { ScrapeError, scrapeSite } from "./scraper";

// Lead magnet por WhatsApp: el interesado manda su web, Turnia la lee, arma
// una clínica temporal con esos datos y el agente lo atiende como si fuera un
// paciente de ese consultorio, por llamada, audios o chat.

/** Una demo sigue activa mientras haya mensajes en este lapso. */
const ACTIVE_HOURS = 24;
/** Si el análisis no terminó en este tiempo (la función se cortó), se avisa y se puede reintentar. */
const STUCK_MINUTES = 4;
/** Menos texto que esto en toda la web (sin títulos repetidos): no hay con qué armar la demo. */
const MIN_SITE_CHARS = 80;

const readableChars = (site: ScrapeResult) => site.pages.reduce((n, p) => n + p.text.replace(/\s+/g, " ").trim().length, 0);

/** Por qué no se armó la demo, guardado en demo_sessions.error. */
export const DEMO_ERRORS = {
  poco_texto: "La web casi no tiene texto para leer.",
  no_salud: "No parece la web de un consultorio de salud.",
} as const;

export function demoErrorReason(error: string | null | undefined): keyof typeof DEMO_ERRORS | null {
  const found = Object.entries(DEMO_ERRORS).find(([, text]) => error === text);
  return found ? (found[0] as keyof typeof DEMO_ERRORS) : null;
}

/** Horario de prueba cuando la web no dice cuándo atienden. */
const DEFAULT_HOURS = [1, 2, 3, 4, 5].map((dia) => ({ dia, desde: "09:00", hasta: "18:00" }));

export type DemoSession = {
  id: string;
  channel_revision: number;
  phone: string;
  chat_id: string;
  website: string;
  status: DemoStatus;
  clinic_id: string | null;
  lead_id: string | null;
  call_token: string | null;
  pages_read: number | null;
  error: string | null;
  /** Demo sin web: el consultorio se arma con estos datos en vez de leer una web. */
  manual_name: string | null;
  manual_address: string | null;
  manual_specialty: string | null;
  manual_professional: string | null;
  manual_services: string | null;
  /** Abierta con un perfil guardado desde el panel (puede ser el consultorio de verdad). */
  reused_profile?: boolean;
  /** La persona de PostHog que la empezó en el navegador (src/lib/analytics-server.ts). */
  analytics_id: string | null;
  /** La persona de la prospección, si la empezó desde el link de su demo (/p/<código>). */
  outreach_code?: string | null;
  created_at: string;
  updated_at: string;
};

/** Demo en el navegador (desde /probar-demo): no pasa por WhatsApp. */
export const isWebChat = (chatId: string) => chatId.startsWith("web:");

/** En PostHog, la demo es de quien la empezó en el navegador; por WhatsApp, de la propia demo. */
const demoPerson = (s: Pick<DemoSession, "id" | "analytics_id">) => s.analytics_id ?? demoDistinctId(s.id);
const demoVia = (chatId: string) => (isWebChat(chatId) ? "navegador" : "whatsapp");

export type DemoInput = { messageId: string; chatId: string; phone: string; text: string };
/** handled: el mensaje era de la demo. analyze: id de la demo cuya web hay que leer después de responder. */
export type DemoOutcome = { handled: true; status: DemoStatus; analyze?: string };

async function latestSession(phone: string): Promise<DemoSession | null> {
  const [s] = await sql<DemoSession[]>`
    select * from demo_sessions
    where phone = ${phone} and waha_connection_id is null and updated_at > now() - make_interval(hours => ${ACTIVE_HOURS})
    order by updated_at desc limit 1`;
  return s ?? null;
}

async function setStatus(id: string, status: DemoStatus, extra: { error?: string | null } = {}): Promise<void> {
  await sql`update demo_sessions set status = ${status}, error = ${extra.error ?? null}, updated_at = now() where id = ${id}`;
}

/**
 * Decide si un mensaje de WhatsApp es parte de la demo. Devuelve null si no
 * (lo atiende la clínica de siempre).
 */
export async function handleDemoMessage(input: DemoInput): Promise<DemoOutcome | null> {
  await requireActiveWhatsapp();
  // Los audios llegan transcriptos con este prefijo; para elegir opciones no cuenta.
  const said = input.text.replace(/^\(audio\)\s*/, "");
  const savedToken = /\bp_[A-Za-z0-9_-]{24}(?![A-Za-z0-9_-])/.exec(said)?.[0];
  if (savedToken && /perfil/i.test(said)) {
    const clinicId = await claimProfileHandoff(savedToken, input.phone);
    if (!clinicId) {
      await wahaSendText(input.chatId, "Este enlace ya no sirve porque esa clínica ya no existe en Turnia. Pedile un link nuevo a quien te lo pasó.");
      return { handled: true, status: "terminada" };
    }
    return startSavedProfile(input, clinicId);
  }
  const request = parseDemoRequest(said);
  const session = await latestSession(input.phone);
  if (request) return startDemo(input, request.website);
  if (!session || session.status === "terminada") return null;

  // Después de un error, alcanza con mandar la dirección corregida.
  if (session.status === "error") {
    const retry = parseDemoRequest(`demo ${said}`);
    return retry ? startDemo(input, retry.website) : null;
  }

  const command = parseCommand(said);
  if (command === "salir") {
    await setStatus(session.id, "terminada");
    await closeAgentConversations(session);
    captureLater("demo_exited", demoPerson(session), { via: demoVia(input.chatId), from_status: session.status });
    const clinic = session.clinic_id ? await demoClinic(session) : null;
    await wahaSendText(input.chatId, DEMO_TEXTS.ended(clinic?.name ?? null));
    return { handled: true, status: "terminada" };
  }

  if (session.status === "analizando") {
    if (Date.now() - new Date(session.created_at).getTime() > STUCK_MINUTES * 60_000) {
      await setStatus(session.id, "error", { error: "El análisis no terminó a tiempo." });
      await wahaSendText(input.chatId, DEMO_TEXTS.failed);
      return { handled: true, status: "error" };
    }
    await wahaSendText(input.chatId, DEMO_TEXTS.stillReading);
    return { handled: true, status: "analizando" };
  }

  const clinic = session.clinic_id ? await demoClinic(session) : null;
  if (!clinic) {
    await setStatus(session.id, "error", { error: "La clínica de la demo ya no existe." });
    await wahaSendText(input.chatId, DEMO_TEXTS.failed);
    return { handled: true, status: "error" };
  }

  if (command === "menu") {
    await closeAgentConversations(session);
    await setStatus(session.id, "eligiendo");
    await wahaSendText(input.chatId, await optionsText(clinic));
    return { handled: true, status: "eligiendo" };
  }

  if (session.status === "eligiendo" || session.status === "llamada") {
    const mode = parseModeChoice(said);
    if (!mode) {
      await sql`update demo_sessions set updated_at = now() where id = ${session.id}`;
      await wahaSendText(input.chatId, session.status === "llamada" ? DEMO_TEXTS.inCall : DEMO_TEXTS.chooseAgain);
      return { handled: true, status: session.status };
    }
    await startMode({ ...session, chat_id: input.chatId }, clinic, mode);
    return { handled: true, status: mode };
  }

  // chat o audio: el mensaje va al agente, con la clínica de la demo.
  await sql`update demo_sessions set updated_at = now() where id = ${session.id}`;
  captureLater("demo_message_sent", demoPerson(session), { via: demoVia(input.chatId), mode: session.status, audio: said !== input.text });
  await forwardToAgent(clinic, input, {
    context: clinic.is_demo ? demoAgentContext(clinic.name, { defaultHours: !clinic.hours_text }) : clinicTestContext(clinic.name),
    replyWithVoice: session.status === "audio",
  });
  return { handled: true, status: session.status };
}

async function startSavedProfile(input: DemoInput, clinicId: string): Promise<DemoOutcome> {
  const settings = await requireActiveWhatsapp();
  // El enlace lo arma el panel de esa clínica: puede ser una demo o el consultorio de verdad.
  const [clinic] = await sql<Clinic[]>`select * from clinics where id = ${clinicId}`;
  if (!clinic) throw new Error("La clínica del perfil ya no existe.");
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`turnia-demo:${input.phone}`}, 0))`;
    const [existing] = await tx`select id from demo_sessions where phone = ${input.phone} and request_message_id = ${input.messageId}`;
    if (existing) return;
    await tx`update channel_conversations set closed_at = now() where phone = ${input.phone} and closed_at is null`;
    await tx`update demo_sessions set status = 'terminada', updated_at = now() where phone = ${input.phone} and status not in ('terminada', 'error')`;
    await tx`insert into demo_sessions (phone, chat_id, website, clinic_id, status, request_message_id, channel_revision, reused_profile)
      values (${input.phone}, ${input.chatId}, ${clinic.website || env.appUrl()}, ${clinic.id}, 'eligiendo', ${input.messageId}, ${settings.revision}, true)`;
  });
  await wahaSendText(input.chatId, await optionsText(clinic));
  return { handled: true, status: "eligiendo" };
}

async function startDemo(input: DemoInput, website: string): Promise<DemoOutcome> {
  const settings = await requireActiveWhatsapp();
  const source = "demo-whatsapp";
  const name = `WhatsApp +${input.phone}`;
  // WAHA reintenta entregas fallidas y puede entregar varios mensajes juntos.
  // La cuota, el interesado y la sesión se deciden bajo el mismo lock por teléfono.
  const result = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`turnia-demo:${input.phone}`}, 0))`;
    const [retry] = await tx<DemoSession[]>`
      select * from demo_sessions where phone = ${input.phone} and request_message_id = ${input.messageId}`;
    if (retry) return { session: retry, createdLead: false };

    const [{ count }] = await tx<{ count: number }[]>`
      select count(*)::int as count from demo_sessions where phone = ${input.phone} and not reused_profile and created_at > now() - interval '1 day'`;
    // El límite diario por persona se ajusta en Panel → Sistema (sin límite por defecto).
    if (settings.demo_daily_limit && count >= settings.demo_daily_limit) return null;

    await tx`
      update channel_conversations set closed_at = now()
      where phone = ${input.phone} and closed_at is null and clinic_id in (
        select clinic_id from demo_sessions where phone = ${input.phone} and status not in ('terminada', 'error'))`;
    await tx`
      update demo_sessions set status = 'terminada', updated_at = now()
      where phone = ${input.phone} and status not in ('terminada', 'error')`;

    // Un interesado es un solo pedido en el panel, aunque pruebe varias webs.
    const note = `Probó la demo con su web: ${website}`;
    const [existing] = await tx<{ id: string }[]>`
      update leads set message = concat_ws(' · ', message, ${note}::text), updated_at = now()
      where id = (
        select id from leads where phone = ${input.phone} and source = ${source}
        order by created_at desc limit 1)
      returning id`;
    const lead = existing ?? (await tx<{ id: string }[]>`
      insert into leads (name, phone, organization, message, source)
      values (${name}, ${input.phone}, ${hostOf(website)}, ${note}, ${source})
      returning id`)[0];
    const [session] = await tx<DemoSession[]>`
      insert into demo_sessions (phone, chat_id, website, lead_id, request_message_id, channel_revision)
      values (${input.phone}, ${input.chatId}, ${website}, ${lead.id}, ${input.messageId}, ${settings.revision})
      returning *`;
    return { session, createdLead: !existing };
  });
  if (!result) {
    await wahaSendText(input.chatId, DEMO_TEXTS.tooMany);
    return { handled: true, status: "terminada" };
  }
  const { session } = result;
  const host = hostOf(website);
  const note = `Probó la demo con su web: ${website}`;
  if (result.createdLead) {
    await notifyN8n("lead.nuevo", {
      // Misma forma que el formulario de /pedi-una-demo, para que el aviso de n8n lo muestre igual.
      lead: {
        id: session.lead_id,
        nombre: name,
        email: null,
        telefono: input.phone,
        organizacion: host,
        mensaje: note,
        origen: source,
        web: website,
      },
    });
  }
  // A las planillas de pedidos (si hay alguna conectada); no se espera: la demo sigue.
  if (session.lead_id) void Promise.all([syncLeadsToSheet([session.lead_id]), syncTurniaSheet()]);
  if (session.status !== "analizando") return { handled: true, status: session.status };
  captureLater("demo_requested", demoPerson(session), { via: demoVia(input.chatId), with_web: true, new_lead: result.createdLead });
  await wahaSendText(input.chatId, DEMO_TEXTS.started(website));
  return { handled: true, status: "analizando", analyze: session.id };
}

/**
 * Lee la web, arma la clínica de la demo y le ofrece las tres opciones.
 * Corre después de responder el webhook (puede tardar ~1 minuto).
 */
export async function analyzeDemo(sessionId: string): Promise<void> {
  // Un reintento del webhook puede volver a programar este trabajo. Solo uno
  // reclama la sesión antes de consultar la web o consumir créditos de Claude.
  const [session] = await sql<DemoSession[]>`
    update demo_sessions set analysis_started_at = now()
    where id = ${sessionId} and status = 'analizando' and analysis_started_at is null
    returning *`;
  if (!session) return;
  const web = isWebChat(session.chat_id);
  // En el navegador no hay chat que se pueda pausar: la página consulta el estado.
  const stillActive = () => web || chatIsActive(session.chat_id, session.channel_revision);
  if (!(await stillActive())) return;
  try {
    // Sin web no hay nada que leer: la ficha sale del nombre del consultorio.
    // Si viene del link de su demo (/p/<código>), lo que se cargó a pedido en su ficha (tratamientos, precios).
    const [ficha] = session.manual_name && session.outreach_code
      ? await sql<Array<{ demo_info: string }>>`select demo_info from sales_outreach where code = ${session.outreach_code}`
      : [];
    const manual = session.manual_name
      ? manualProfile(
          {
            nombre: session.manual_name,
            direccion: session.manual_address,
            especialidad: session.manual_specialty,
            profesional: session.manual_professional,
            servicios: session.manual_services,
          },
          ficha?.demo_info,
        )
      : null;
    const site = manual ? null : await scrapeSite(session.website);
    // Una portada con dos frases no alcanza para armar un consultorio: Sofi respondería sin datos.
    if (site && readableChars(site) < MIN_SITE_CHARS) throw new ScrapeError(DEMO_ERRORS.poco_texto);
    const [active] = await sql`select id from demo_sessions where id = ${session.id} and status = 'analizando'`;
    if (!active) return;
    if (!(await stillActive())) return;
    const profile = manual ?? (await buildProfile(site!));
    if ("noEsSalud" in profile && profile.noEsSalud) throw new ScrapeError(DEMO_ERRORS.no_salud);
    const clinic = await createDemoClinic(profile, site?.url ?? "", { id: session.id, pages: site?.pages.length ?? 0, site: site ?? undefined });
    if (!clinic) return; // la persona salió o pidió otra demo mientras leíamos
    captureLater("demo_prepared", demoPerson(session), {
      via: demoVia(session.chat_id),
      with_web: !manual,
      pages_read: site?.pages.length ?? 0,
      preparation_ms: Date.now() - new Date(session.created_at).getTime(),
    });
    if (session.lead_id) {
      await sql`
        update leads set organization = ${clinic.name}, specialty = ${clinic.specialty}, updated_at = now()
        where id = ${session.lead_id}`;
    }
    if (!web) await wahaSendText(session.chat_id, await optionsText(clinic));
  } catch (e) {
    const scrapeFailed = e instanceof ScrapeError;
    console.error("Demo: no se pudo preparar", session.website, e instanceof Error ? e.message : e);
    const [failed] = await sql`
      update demo_sessions set status = 'error', error = ${e instanceof Error ? e.message.slice(0, 300) : "error"}, updated_at = now()
      where id = ${session.id} and status in ('analizando', 'eligiendo') returning id`;
    if (failed)
      captureLater("demo_preparation_failed", demoPerson(session), {
        via: demoVia(session.chat_id),
        with_web: !session.manual_name,
        error_kind: scrapeFailed ? "scrape" : "other",
        preparation_ms: Date.now() - new Date(session.created_at).getTime(),
      });
    const reason = e instanceof Error ? demoErrorReason(e.message) : null;
    const text = reason === "no_salud" ? DEMO_TEXTS.notHealth(session.website)
      : reason === "poco_texto" ? DEMO_TEXTS.thinSite(session.website)
      : scrapeFailed ? DEMO_TEXTS.scrapeFailed(session.website) : DEMO_TEXTS.failed;
    if (failed && !web) await wahaSendText(session.chat_id, text).catch(() => {});
  }
}

/** La clínica de la demo. Un consultorio de verdad solo si lo abrió su panel (un perfil guardado). */
async function demoClinic(session: Pick<DemoSession, "clinic_id" | "reused_profile">): Promise<Clinic | null> {
  if (!session.clinic_id) return null;
  const [clinic] = await sql<Clinic[]>`select * from clinics where id = ${session.clinic_id} and (is_demo or ${Boolean(session.reused_profile)})`;
  return clinic ?? null;
}

async function optionsText(clinic: Clinic): Promise<string> {
  const [counts] = await sql<{ professionals: number; types: number }[]>`
    select (select count(*)::int from professionals where clinic_id = ${clinic.id}) as professionals,
           (select count(*)::int from appointment_types where clinic_id = ${clinic.id}) as types`;
  const coverages = clinic.accepted_coverages.filter((c) => !/particular/i.test(c)).length;
  return DEMO_TEXTS.options({ name: clinic.name, professionals: counts.professionals, types: counts.types, coverages });
}

/** Al cambiar de modo o salir, la próxima charla con el agente arranca de cero. */
async function closeAgentConversations(session: DemoSession): Promise<void> {
  if (!session.clinic_id) return;
  await sql`
    update channel_conversations set closed_at = now()
    where clinic_id = ${session.clinic_id} and phone = ${session.phone} and closed_at is null`;
}

async function startMode(session: DemoSession, clinic: Clinic, mode: DemoMode): Promise<void> {
  await closeAgentConversations(session);
  await sql`update demo_sessions set status = ${mode}, chat_id = ${session.chat_id}, updated_at = now() where id = ${session.id}`;
  captureLater("demo_mode_chosen", demoPerson(session), { via: demoVia(session.chat_id), mode, from_status: session.status });
  if (session.lead_id) {
    await sql`
      update leads set message = concat_ws(' · ', message, ${`Eligió: ${mode}`}::text), updated_at = now()
      where id = ${session.lead_id}`;
  }
  const agent = clinic.agent_name;
  if (mode === "chat") return void (await wahaSendText(session.chat_id, DEMO_TEXTS.chat(agent, clinic.name)));
  if (mode === "audio") return void (await wahaSendText(session.chat_id, DEMO_TEXTS.audio(agent, clinic.name)));

  const phoneNumberId = process.env.ELEVENLABS_PHONE_NUMBER_ID;
  const main = await getClinic();
  if (phoneNumberId && main.elevenlabs_agent_id) {
    if (!(await reserveDemoCall(session.id))) {
      await wahaSendText(session.chat_id, DEMO_TEXTS.callLimit);
      return;
    }
    try {
      const [dynamicVariables, llm] = await Promise.all([
        demoDynamicVariables(clinic, session.phone),
        voiceLlmFor(main.elevenlabs_agent_id),
      ]);
      await startPhoneCall({
        agentId: main.elevenlabs_agent_id,
        phoneNumberId,
        toNumber: `+${session.phone}`,
        dynamicVariables,
        llm,
      });
    } catch (e) {
      await releaseDemoCall(session.id);
      console.error("Demo: no se pudo llamar; mando el link de llamada web", e instanceof Error ? e.message : e);
      await sendCallLink(session, agent, clinic.name);
      return;
    }
    // La llamada ya salió: un fallo de WhatsApp no debe devolver la cuota ni
    // provocar que el reintento del webhook vuelva a llamar a la persona.
    await wahaSendText(session.chat_id, DEMO_TEXTS.callPhone(agent, clinic.name, session.phone)).catch((e) => {
      console.error("Demo: llamada iniciada, pero no se pudo avisar por WhatsApp", e instanceof Error ? e.message : e);
    });
    return;
  }
  await sendCallLink(session, agent, clinic.name);
}

async function sendCallLink(session: DemoSession, agent: string, clinicName: string): Promise<void> {
  const token = session.call_token ?? randomBytes(18).toString("base64url");
  await sql`update demo_sessions set call_token = ${token} where id = ${session.id}`;
  await wahaSendText(session.chat_id, DEMO_TEXTS.callLink(agent, clinicName, `${env.appUrl()}/probar-demo/llamada/${token}`));
}

/** Variables del agente para la clínica de la demo (llamadas por teléfono o por la web). */
export async function demoDynamicVariables(clinic: Clinic, phone: string): Promise<Record<string, string>> {
  const context = clinic.is_demo
    ? demoAgentContext(clinic.name, { defaultHours: !clinic.hours_text, enPantalla: isWebChat(phone) })
    : clinicTestContext(clinic.name);
  return buildDynamicVariables(clinic, phone, { context });
}

/** Demo y clínica del link de llamada web, si sigue vigente. */
export async function sessionForCallToken(token: string): Promise<{ session: DemoSession; clinic: Clinic } | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const [session] = await sql<DemoSession[]>`
    select * from demo_sessions
    where call_token = ${token} and status = 'llamada' and updated_at > now() - make_interval(hours => ${ACTIVE_HOURS})`;
  if (!session?.clinic_id || !(await chatIsActive(session.chat_id, session.channel_revision))) return null;
  const clinic = await demoClinic(session);
  return clinic ? { session, clinic } : null;
}

/** Cuota compartida por el enlace y las llamadas telefónicas de una demo. */
export async function reserveDemoCall(sessionId: string): Promise<boolean> {
  const [claimed] = await sql`
    update demo_sessions set call_attempts = call_attempts + 1
    where id = ${sessionId} and status = 'llamada' and call_attempts < 3
      and updated_at > now() - make_interval(hours => ${ACTIVE_HOURS})
    returning id`;
  return Boolean(claimed);
}

/** Un fallo antes de entregar el token o iniciar la llamada no consume la cuota. */
export async function releaseDemoCall(sessionId: string): Promise<void> {
  await sql`update demo_sessions set call_attempts = greatest(0, call_attempts - 1) where id = ${sessionId}`;
}

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const hoursText = (hours: DemoProfile["horarios"]) =>
  [...hours].sort((a, b) => a.dia - b.dia || a.desde.localeCompare(b.desde)).map((h) => `${WEEKDAYS[h.dia]} de ${h.desde} a ${h.hasta}`).join(", ");

const canon = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/**
 * Arma la clínica temporal: datos, profesionales, tipos de turno y horarios.
 * Cada tipo de turno tiene al menos un profesional de su especialidad, para
 * que consultar_disponibilidad siempre encuentre horarios.
 */
export async function createDemoClinic(profile: DemoProfile, website: string): Promise<Clinic>;
export async function createDemoClinic(profile: DemoProfile, website: string, session: { id: string; pages: number; site?: ScrapeResult }): Promise<Clinic | null>;
export async function createDemoClinic(profile: DemoProfile, website: string, session?: { id: string; pages: number; site?: ScrapeResult }): Promise<Clinic | null> {
  const main = await getClinic();
  const hours = profile.horarios.length ? profile.horarios : DEFAULT_HOURS;

  // Especialidades con el mismo texto en profesionales y prestaciones.
  const names = new Map<string, string>();
  const specialty = (s: string) => {
    const key = canon(s);
    if (!names.has(key)) names.set(key, s);
    return names.get(key)!;
  };
  const types = profile.prestaciones.length
    ? profile.prestaciones.map((t) => ({ ...t, especialidad: specialty(t.especialidad) }))
    : [
        { nombre: "Consulta de primera vez", especialidad: specialty(profile.especialidad), duracion_min: 30, precio: null, indicaciones: null, primera_vez: true },
        { nombre: "Control", especialidad: specialty(profile.especialidad), duracion_min: 20, precio: null, indicaciones: null, primera_vez: false },
      ];
  const pros = profile.profesionales.map((p) => ({ ...p, especialidad: specialty(p.especialidad) }));
  for (const s of new Set(types.map((t) => t.especialidad))) {
    if (!pros.some((p) => p.especialidad === s)) pros.push({ nombre: `Equipo de ${s}`, especialidad: s, dias: [], bio: null });
  }
  for (const s of new Set(pros.map((p) => p.especialidad))) {
    if (!types.some((t) => t.especialidad === s)) {
      types.push({ nombre: `Consulta de ${s}`, especialidad: s, duracion_min: 30, precio: null, indicaciones: null, primera_vez: true });
    }
  }

  const faq = [profile.descripcion, profile.preguntas_frecuentes].filter(Boolean).join("\n").trim() || null;
  return sql.begin(async (tx) => {
    if (session) {
      const [active] = await tx`select id from demo_sessions where id = ${session.id} and status = 'analizando' for update`;
      if (!active) return null;
    }
    // Las demos no se borran solas: guardan las conversaciones con cada interesado (pedido del
    // usuario, 05/11). Se borran a mano desde Clínicas o al borrar su pedido.
    const [clinic] = await tx<Clinic[]>`
      insert into clinics ${tx({
        name: profile.nombre,
        agent_name: main.agent_name,
        specialty: profile.especialidad,
        address: profile.direccion,
        phone: profile.telefono,
        website,
        timezone: main.timezone,
        hours_text: profile.horario_texto ?? (profile.horarios.length ? hoursText(profile.horarios) : null),
        accepted_coverages: profile.coberturas,
        faq,
        policies: profile.politicas,
        urgency_instructions: main.urgency_instructions,
        is_demo: true,
        demo_source_url: website,
      })}
      returning *`;
    for (const t of types) {
      await tx`
        insert into appointment_types (clinic_id, name, specialty, duration_min, instructions, price, is_first_visit)
        values (${clinic.id}, ${t.nombre}, ${t.especialidad}, ${t.duracion_min}, ${t.indicaciones}, ${t.precio}, ${t.primera_vez})`;
    }
    for (const p of pros) {
      const [pro] = await tx<{ id: string }[]>`
        insert into professionals (clinic_id, full_name, specialty, bio)
        values (${clinic.id}, ${p.nombre}, ${p.especialidad}, ${p.bio}) returning id`;
      const own = p.dias.length ? hours.filter((h) => p.dias.includes(h.dia)) : hours;
      const slots = own.length ? own : p.dias.map((dia) => ({ dia, desde: "09:00", hasta: "18:00" }));
      for (const h of slots) {
        await tx`insert into schedules (professional_id, weekday, start_time, end_time) values (${pro.id}, ${h.dia}, ${h.desde}, ${h.hasta})`;
      }
    }
    if (session?.site) await saveInitialImport(tx, clinic.id, profile, session.site);
    if (session) await tx`
      update demo_sessions set status = 'eligiendo', clinic_id = ${clinic.id}, pages_read = ${session.pages}, updated_at = now()
      where id = ${session.id}`;
    return clinic;
  });
}
