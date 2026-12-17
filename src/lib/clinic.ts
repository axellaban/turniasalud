import "server-only";
import { CONSULTATION_INSTRUCTIONS } from './consultation-reason';
import { sql } from "./db";
import { env } from "./env";
import { expandBlocks, isOpenAt } from "./slots";
import { formatDate, formatDateTime } from "./time";
import { householdOf, patientForPhone } from "./patients";
import { agentCanMove, bookingDaysText, coverageRuleText, durationPhrase, parseTerms, receptionOnlyTerm } from "./booking-rules";
import { DENTAL_PROTOCOL, isDentalSpecialty } from "./agent/modules/odontologia";
import { hoursTextMismatch, scheduleSummary } from "./hours-summary";
import { wahaConnections } from "./waha-connections";
import { staffContextText, staffForPhone } from "./staff";
import type { Appointment, AppointmentType, Clinic, CoverageRule, Patient, Professional, ProfessionalType, Schedule, ScheduleBlock, Task } from "./types";
import { professionalGender } from "./professional-gender";

const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export async function getClinic(id?: string): Promise<Clinic> {
  const clinicId = id || env.defaultClinicId();
  if (isUuid(clinicId)) {
    const [clinic] = await sql<Clinic[]>`select * from clinics where id = ${clinicId}`;
    if (clinic) return clinic;
  }
  // Si el ID por defecto no existe, usamos la primera clínica cargada.
  const [first] = await sql<Clinic[]>`select * from clinics where not is_demo order by created_at limit 1`;
  if (!first) throw new Error("No hay ninguna clínica cargada. Corré supabase/seed.sql o creá una.");
  return first;
}

/** Busca la clínica que corresponde a un agente o a un número de WhatsApp (multi-clínica). */
export async function resolveClinic(opts: { agentId?: string | null; whatsappPhoneNumberId?: string | null }): Promise<Clinic> {
  if (opts.whatsappPhoneNumberId) {
    const [clinic] = await sql<Clinic[]>`select * from clinics where whatsapp_phone_number_id = ${opts.whatsappPhoneNumberId} limit 1`;
    if (clinic) return clinic;
  }
  if (opts.agentId) {
    const [clinic] = await sql<Clinic[]>`select * from clinics where elevenlabs_agent_id = ${opts.agentId} limit 1`;
    if (clinic) return clinic;
  }
  return getClinic();
}

export class InboundClinicError extends Error {}

/** La recepción telefónica requiere un agente asignado inequívocamente; nunca usa la clínica predeterminada. */
export async function resolveInboundClinic(opts: { agentId: string; calledNumber?: string | null }): Promise<Clinic> {
  const agents = await sql<Clinic[]>`select * from clinics where elevenlabs_agent_id = ${opts.agentId} limit 2`;
  if (agents.length !== 1) throw new InboundClinicError("El agente entrante no tiene una clínica exclusiva configurada.");
  const clinic = agents[0];
  if (opts.calledNumber) {
    // WhatsApp oficial envía su ID; telefonía envía el número llamado. Un número técnico de desvío
    // puede ser distinto del público: en ese caso la asignación exclusiva del agente decide la clínica.
    const numbers = await sql<{ id: string }[]>`select id from clinics where whatsapp_phone_number_id = ${opts.calledNumber} limit 2`;
    const phone = opts.calledNumber.replace(/\D/g, "").replace(/^00/, "");
    const own = wahaConnections().filter((c) => c.phone === phone);
    if ([...numbers.map((c) => c.id), ...own.map((c) => c.clinicId)].some((id) => id !== clinic.id)) {
      throw new InboundClinicError("El destino y el agente entrante corresponden a clínicas distintas.");
    }
  }
  return clinic;
}

export type Catalog = {
  professionals: Professional[];
  appointmentTypes: AppointmentType[];
  schedules: Schedule[];
  /** Qué prestaciones hace cada profesional (sin filas: todas las de su especialidad). */
  links?: ProfessionalType[];
  /** Matriz de coberturas. */
  coverageRules?: CoverageRule[];
};

export async function getCatalog(clinicId: string): Promise<Catalog> {
  const [professionals, appointmentTypes, schedules, links, coverageRules] = await Promise.all([
    sql<Professional[]>`select * from professionals where clinic_id = ${clinicId} and active order by full_name`,
    sql<AppointmentType[]>`select * from appointment_types where clinic_id = ${clinicId} and active order by specialty, name`,
    sql<Schedule[]>`
      select s.* from schedules s
      join professionals p on p.id = s.professional_id
      where p.clinic_id = ${clinicId} and p.active
      order by s.weekday, s.start_time`,
    sql<ProfessionalType[]>`
      select l.professional_id, l.appointment_type_id from professional_appointment_types l
      join professionals p on p.id = l.professional_id
      where p.clinic_id = ${clinicId}`,
    sql<CoverageRule[]>`select * from coverage_rules where clinic_id = ${clinicId} order by coverage, plan nulls first, created_at`,
  ]);
  return {
    professionals: [...professionals],
    appointmentTypes: [...appointmentTypes],
    schedules: [...schedules],
    links: [...links],
    coverageRules: [...coverageRules],
  };
}

/** Feriados, vacaciones y bloqueos que se superponen con el rango pedido. */
export async function getScheduleBlocks(clinicId: string, from: Date | string, to: Date | string): Promise<ScheduleBlock[]> {
  const rows = await sql<ScheduleBlock[]>`
    select * from schedule_blocks
    where clinic_id = ${clinicId} and starts_at < ${to} and ends_at > ${from}
    order by starts_at`;
  return [...rows];
}

/**
 * ¿La clínica es odontológica? Por su especialidad o, si dice otra cosa (por ejemplo,
 * «Multiespecialidad»), por la de sus profesionales y prestaciones.
 */
export function isDentalClinic(clinic: Pick<Clinic, "specialty">, catalog?: Pick<Catalog, "professionals" | "appointmentTypes">): boolean {
  return (
    isDentalSpecialty(clinic.specialty) ||
    Boolean(catalog?.professionals.some((p) => isDentalSpecialty(p.specialty)) || catalog?.appointmentTypes.some((t) => isDentalSpecialty(t.specialty)))
  );
}

/**
 * Texto con la información fija de la clínica que el agente usa para responder. `dental`: si la
 * clínica es odontológica (por defecto, por su especialidad), para sumar el protocolo odontológico.
 */
export function clinicInfoText(clinic: Clinic, openNow?: boolean, opts: { dental?: boolean; schedules?: Schedule[] } = {}): string {
  const dental = opts.dental ?? isDentalSpecialty(clinic.specialty);
  // El horario que escribió el consultorio. Sin texto, el armado con la agenda; si el texto quedó viejo,
  // también el de la agenda, para que Sofi no le dé al paciente un horario que no es.
  const agendaHours = opts.schedules ? scheduleSummary(opts.schedules) : null;
  const hoursLines = !clinic.hours_text?.trim()
    ? [agendaHours && `Horario de atención: ${agendaHours}`]
    : [
      `Horario de atención: ${clinic.hours_text}`,
      agendaHours && opts.schedules && hoursTextMismatch(clinic.hours_text, opts.schedules) &&
        `Horario según la agenda de turnos: ${agendaHours}. Si no coincide con el de arriba, vale este.`,
    ];
  const samePhone = Boolean(clinic.phone && clinic.handoff_phone && clinic.phone.replace(/\D/g, "") === clinic.handoff_phone.replace(/\D/g, ""));
  return [
    `Nombre: ${clinic.name}`,
    `Especialidad: ${clinic.specialty}`,
    clinic.website && `Web: ${clinic.website}`,
    // Uno solo para todo lo que el paciente resuelve llamando: con dos («derivaciones» y «teléfono»), Sofi daba
    // uno para cancelar y otro para hablar con una persona (prueba de Axel del 11/12/2026).
    receptionPhoneOf(clinic) &&
      `Teléfono para resolver por teléfono (el único que le pasás al paciente para cancelar o mover con poco aviso, urgencias, hablar con una persona o lo que no se puede por este medio, aunque otro texto nombre otro número): ${receptionPhoneOf(clinic)}`,
    openNow !== undefined &&
      `Ahora mismo: ${openNow ? "dentro del horario de atención (hay profesionales atendiendo)" : "fuera del horario de atención"}`,
    clinic.address && `Dirección: ${clinic.address}`,
    clinic.phone && !samePhone && clinic.handoff_phone?.trim() && `Teléfono fijo del consultorio (solo si lo pide): ${clinic.phone}`,
    ...hoursLines,
    clinic.accepted_coverages.length && `Coberturas aceptadas: ${clinic.accepted_coverages.join(", ")}`,
    clinic.faq && `Preguntas frecuentes:\n${clinic.faq}`,
    clinic.policies && `Políticas:\n${clinic.policies}`,
    clinic.payment_methods && `Formas de pago:\n${clinic.payment_methods}`,
    clinic.tone === "usted" && "Trato: de usted con todos los pacientes, en todos los mensajes y desde el primero.",
    clinic.tone === "vos" && "Trato: de vos.",
    clinic.tone === "espejo" && "Trato: como escribe el paciente (de vos si vosea o tutea, de usted si usa usted).",
    bookingDaysText(clinic.booking_weekdays),
    clinic.agent_same_day === false &&
      `Turnos para el mismo día: no los ofrecés, no los reservás ni movés un turno a hoy; los da recepción${receptionPhoneOf(clinic) ? ` (${receptionPhoneOf(clinic)})` : ""}. Si el paciente quiere uno para hoy, pasale ese teléfono y ofrecé buscar desde mañana.`,
    rescheduleRulesText(clinic),
    clinic.collect_visit_reason && `Motivo del turno (obligatorio al reservar): ${CONSULTATION_INSTRUCTIONS}`,
    clinic.dental_protocol && dental && DENTAL_PROTOCOL,
    clinic.agent_context && `Instrucciones de esta clínica:\n${clinic.agent_context}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** El teléfono que Sofi le pasa al paciente: el de derivaciones o, si no hay, el del consultorio. Puro. */
function receptionPhoneOf(clinic: Pick<Clinic, "handoff_phone" | "phone">): string | null {
  return clinic.handoff_phone?.trim() || clinic.phone?.trim() || null;
}

const hoursText = (n: number) => `${n} ${n === 1 ? "hora" : "horas"}`;

/** «implante, extracción y regeneración», como lo escribió el consultorio. */
function termsPhrase(text: string | null): string {
  const terms = [...new Set((text ?? "").split(/[,;\n]/).map((t) => t.trim()).filter((t) => t.length >= 3))];
  return terms.length <= 1 ? (terms[0] ?? "") : `${terms.slice(0, -1).join(", ")} y ${terms.at(-1)}`;
}

/** Las reglas del consultorio para que Sofi mueva o cancele turnos ya dados, si cargó alguna. */
export function rescheduleRulesText(
  clinic: Pick<Clinic, "reschedule_notice_hours" | "cancel_notice_hours" | "reschedule_max_minutes" | "reception_only_terms">,
): string | null {
  const reception = [
    parseTerms(clinic.reception_only_terms).length && `los turnos de ${termsPhrase(clinic.reception_only_terms)} (una consulta o un control de eso sí se pueden mover)`,
    clinic.reschedule_max_minutes && `las visitas de más de ${durationPhrase(clinic.reschedule_max_minutes)}`,
  ].filter(Boolean);
  const lines = [
    reception.length && `Recepción mueve ${reception.join(" y ")}.`,
    clinic.reschedule_notice_hours &&
      `Para mover un turno hacen falta al menos ${hoursText(clinic.reschedule_notice_hours)} de aviso: con menos, no se puede por este medio y el paciente lo gestiona comunicándose con recepción.`,
    clinic.cancel_notice_hours &&
      `Para cancelar un turno hacen falta al menos ${hoursText(clinic.cancel_notice_hours)} de aviso: con menos, no se puede por este medio y el paciente lo gestiona comunicándose con recepción.`,
  ].filter(Boolean);
  if (!lines.length) return null;
  return [
    "Mover y cancelar turnos:",
    ...lines.map((l) => `- ${l}`),
    "- Si la herramienta indica que lo coordina recepción, hacé lo que indica: si te da el teléfono de recepción, pasáselo al paciente sin crear tarea; si no, creá una tarea de derivacion_humana. Aclarale que conserva el turno original.",
  ].join("\n");
}

/** Cómo dice el precio Sofi, según la prestación. */
function priceText(t: Pick<AppointmentType, "price" | "price_mode">): string {
  if (t.price_mode === "no_informar") return " | Precio: no lo informes (el presupuesto se da en el consultorio)";
  if (!t.price) return "";
  if (t.price_mode === "exacto") return ` | Precio: $${t.price}`;
  if (t.price_mode === "desde") return ` | Precio: desde $${t.price} (el presupuesto final se da después de la evaluación)`;
  return ` | Precio de referencia: $${t.price}`;
}

/** Qué puede hacer Sofi con un turno de esta prestación que el paciente ya tiene. */
function moveText(
  t: Pick<AppointmentType, "name" | "panel_only" | "agent_can_reschedule">,
  clinic: { move_panel_only: boolean },
  terms: string[],
): string {
  const movable = agentCanMove(t, clinic) && !receptionOnlyTerm(t.name, terms);
  // Sin cambios de la clínica, el texto de siempre (la herramienta igual frena el cambio).
  if (t.panel_only) {
    return movable
      ? " | Solo la da el consultorio: no la ofrezcas ni la reserves. Si el paciente ya tiene ese turno, sí podés moverlo con su turno_id"
      : " | Solo la da el consultorio: no la ofrezcas ni la reserves";
  }
  return movable ? "" : " | Si el paciente ya tiene ese turno, el cambio lo coordina recepción";
}

/** Catálogo de profesionales y prácticas con sus IDs, para que el agente use las herramientas. */
export function catalogText(
  catalog: Catalog,
  blocks: ScheduleBlock[] = [],
  timeZone?: string,
  clinic?: Pick<Clinic, "reception_only_terms" | "move_panel_only">,
): string {
  const links = catalog.links ?? [];
  const typeName = new Map(catalog.appointmentTypes.map((t) => [t.id, t.name]));
  const terms = parseTerms(clinic?.reception_only_terms);
  const scheduleNote = (s: Schedule) => {
    const only = (s.appointment_type_ids ?? []).map((id) => typeName.get(id)).filter(Boolean);
    return [s.urgent_only && "reservado para urgencias", only.length && `solo ${only.join(", ")}`].filter(Boolean).join(", ");
  };
  const proLines = catalog.professionals.map((p) => {
    const days = catalog.schedules
      .filter((s) => s.professional_id === p.id)
      .sort((a, b) => a.weekday - b.weekday)
      .map((s) => {
        const note = scheduleNote(s);
        return `${WEEKDAY_NAMES[s.weekday]} ${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}${note ? ` (${note})` : ""}`;
      })
      .join(", ");
    const own = links.filter((l) => l.professional_id === p.id).map((l) => typeName.get(l.appointment_type_id)).filter(Boolean);
    const does = own.length ? ` | Hace solo: ${own.join(", ")}` : "";
    const coverages = p.accepted_coverages?.length ? ` | Solo atiende: ${p.accepted_coverages.join(", ")}` : "";
    const gender = professionalGender(p);
    const who = gender ? ` | ${gender === "mujer" ? "Profesional mujer" : "Profesional hombre"}` : "";
    return `- ${p.full_name} (${p.specialty}) id=${p.id}${who} | Atiende: ${days || "sin horarios cargados"}${does}${coverages}${p.bio ? ` | ${p.bio}` : ""}`;
  });
  const typeLines = catalog.appointmentTypes.map(
    (t) =>
      `- ${t.name} (${t.specialty}, ${t.duration_min} min) id=${t.id}${priceText(t)}${t.instructions ? ` | Indicaciones: ${t.instructions}` : ""}${
        t.is_urgent ? " | Turno de urgencia: consultar_disponibilidad busca lugar para hoy y mañana" : ""
      }${t.requires_type_id ? ` | Solo si ya tuvo o tiene reservada: ${typeName.get(t.requires_type_id) ?? "la consulta previa"}` : ""}${
        t.ask_before ? ` | Antes de reservar, preguntá: ${t.ask_before} (anotá la respuesta en notas)` : ""
      }${moveText(t, { move_panel_only: clinic?.move_panel_only ?? false }, terms)}`,
  );
  const proName = new Map(catalog.professionals.map((p) => [p.id, p.full_name]));
  const ruleLines = (catalog.coverageRules ?? []).map((r) =>
    coverageRuleText(r, {
      type: r.appointment_type_id ? (typeName.get(r.appointment_type_id) ?? "otra prestación") : undefined,
      professional: r.professional_id ? (proName.get(r.professional_id) ?? "otro profesional") : undefined,
    }),
  );
  const names = new Map(catalog.professionals.map((p) => [p.id, p.full_name]));
  const blockLines = blocks.map((b) => {
    const who = b.professional_id ? (names.get(b.professional_id) ?? "un profesional") : "toda la clínica";
    const from = formatDateTime(b.starts_at, timeZone);
    const to = formatDateTime(b.ends_at, timeZone);
    // El motivo de un bloqueo de Smile Connect es interno del consultorio («Día cancelado manualmente»):
    // Sofi no lo repite; solo sabe que ese día no se atiende.
    const reason = b.reason && !b.external_id?.startsWith("sc:") ? b.reason : null;
    return `- ${who}: del ${from} al ${to}${reason ? ` (${reason})` : ""}`;
  });
  const coverage = ruleLines.length
    ? `\n\nCOBERTURAS (consultar_disponibilidad y reservar_turno ya las aplican; usalas para contestar preguntas):\n${ruleLines.join("\n")}`
    : "";
  const text = `PROFESIONALES:\n${proLines.join("\n")}\n\nTIPOS DE TURNO:\n${typeLines.join("\n")}${coverage}`;
  return blockLines.length ? `${text}\n\nDÍAS SIN ATENCIÓN (próximos 60 días):\n${blockLines.join("\n")}` : text;
}

/** Sin ficha para este número: puede ser nuevo o un paciente que escribe desde otro lado. */
export const NO_PATIENT_CONTEXT =
  "No hay una ficha para este número. Si dice o da a entender que ya es paciente, usá buscar_paciente con su DNI y su nombre y apellido (pedile solo lo que no te haya dicho) antes de pedir cualquier otro dato. Si es nuevo, pedí nombre y apellido, DNI y cobertura antes de reservar.";

const loaded = (value: unknown, label = "cargado") => (value ? label : "sin dato");

/**
 * Lo que el agente sabe de la ficha con la que habla. `phone`: el número desde el que escribe, para
 * avisarle si ese celular también es de otras fichas (una familia).
 */
export async function patientContextText(clinic: Clinic, patient: Patient | null, phone?: string | null): Promise<string> {
  if (!patient) return NO_PATIENT_CONTEXT;
  const household = await householdOf(sql, clinic.id, phone || patient.phone, patient.id);
  const upcoming = await sql<
    Array<Pick<Appointment, "id" | "starts_at" | "status"> & { professional: string; type_name: string }>
  >`
    select a.id, a.starts_at, a.status, pr.full_name || coalesce(' y ' || p2.full_name, '') as professional, coalesce(a.title, t.name) as type_name
    from appointments a
    join professionals pr on pr.id = a.professional_id
    left join professionals p2 on p2.id = a.second_professional_id
    join appointment_types t on t.id = a.appointment_type_id
    where a.patient_id = ${patient.id} and a.status in ('confirmado', 'pendiente') and a.starts_at >= now()
    order by a.starts_at
    limit 5`;
  const requests = await sql<Array<Pick<Task, "title" | "status" | "response" | "responded_at" | "created_at">>>`
    select title, status, response, responded_at, created_at from tasks
    where patient_id = ${patient.id} and (status <> 'resuelta' or responded_at > now() - interval '30 days')
    order by created_at desc
    limit 5`;
  // Última vez que vino: turnos atendidos en Turnia o visitas traídas de la importación.
  const [last] = await sql<Array<{ visited_at: string; service: string | null }>>`
    select visited_at, service from (
      select (a.starts_at at time zone ${clinic.timezone})::date::text as visited_at, coalesce(a.title, t.name) as service
      from appointments a join appointment_types t on t.id = a.appointment_type_id
      where a.patient_id = ${patient.id} and (a.status = 'atendido' or (a.status = 'confirmado' and a.ends_at < now()))
      union all
      select v.visited_at::text, coalesce(t.name, nullif(v.service, '')) as service
      from patient_visits v left join appointment_types t on t.id = v.appointment_type_id
      where v.patient_id = ${patient.id}
    ) visits
    order by visited_at desc
    limit 1`;
  const particular = /particular/i.test(patient.coverage ?? "");
  const missing = [
    !patient.full_name && "nombre y apellido",
    !patient.dni && "DNI",
    !patient.birth_date && "fecha de nacimiento",
    !patient.email && "mail",
    !patient.coverage && "cobertura",
    patient.coverage && !particular && !patient.member_number && "número de afiliado",
  ].filter(Boolean);
  const yearAgo = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  const others = household.map((h) => h.full_name ?? "una persona sin nombre cargado").join(", ");
  const lines = [
    household.length > 0 &&
      `Este celular también es de: ${others} (cada uno con su ficha). Esta es la ficha de ${patient.full_name ?? "una persona sin nombre cargado"}. No des por hecho quién escribe ni para quién es: preguntalo antes de dar datos o agendar. Si es para otra de esas personas, pedí su DNI y su nombre y apellido y usá buscar_paciente para pasar a su ficha. Si es para alguien que no tiene ficha, registralo con registrar_paciente con su nombre y su DNI: queda en una ficha aparte.`,
    patient.dni
      ? "Ya tiene ficha: no le vuelvas a pedir los datos que están cargados."
      : "Hay una ficha incompleta para este número (sin DNI). Si dice que ya es paciente, usá buscar_paciente con su DNI y su nombre y apellido; si no, pedí los datos que faltan.",
    `Nombre: ${patient.full_name ?? "sin dato"}`,
    `DNI: ${patient.dni ?? "sin dato"}`,
    `Fecha de nacimiento: ${loaded(patient.birth_date, "cargada")}`,
    `Mail: ${loaded(patient.email)}`,
    `Cobertura: ${patient.coverage ?? "sin dato"}${patient.coverage_plan ? ` plan ${patient.coverage_plan}` : ""}`,
    patient.coverage && !particular && `Número de afiliado: ${loaded(patient.member_number)}`,
    missing.length ? `Faltan en la ficha (pedilos antes de reservar): ${missing.join(", ")}` : "La ficha está completa.",
    last
      ? `Ya se atendió en el consultorio. Última visita: ${formatDate(`${last.visited_at}T12:00:00Z`, "UTC")}${last.service ? ` (${last.service})` : ""}${last.visited_at < yearAgo ? ", hace más de un año" : ""}. Si el turno es para esta persona, no le preguntes si ya vino antes; si todavía no sabés para quién es, no lo menciones.`
      : "Todavía no tiene visitas registradas en el consultorio.",
    patient.preferences && `Preferencias: ${patient.preferences}`,
    patient.memory_summary &&
      `Lo que sabemos de conversaciones anteriores (entre corchetes, el día en que lo contó; sin fecha, es una nota vieja): ${patient.memory_summary}`,
    upcoming.length
      ? `Próximos turnos:\n${upcoming
          .map(
            (a) =>
              `  - ${formatDateTime(a.starts_at, clinic.timezone)} · ${a.type_name} con ${a.professional} (turno_id=${a.id})${a.status === "pendiente" ? " · falta confirmar" : ""}`,
          )
          .join("\n")}`
      : "Próximos turnos: ninguno",
    requests.length &&
      `Pedidos al equipo:\n${requests
        .map((t) =>
          t.status === "resuelta"
            ? `  - ${t.title} (pedido el ${formatDate(t.created_at, clinic.timezone)}): resuelto${t.response ? `. Respuesta del equipo: ${t.response}` : ""}`
            : `  - ${t.title} (pedido el ${formatDate(t.created_at, clinic.timezone)}): ${t.status === "en_curso" ? "en curso" : "pendiente"}`,
        )
        .join("\n")}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/** Ficha del paciente que escribe desde este número (o de otro número suyo ya identificado). */
export async function findPatientByPhone(clinicId: string, phone: string): Promise<Patient | null> {
  return patientForPhone(sql, clinicId, phone);
}

/** Variables dinámicas que recibe el agente al empezar cada conversación. */
export const INBOUND_CONTEXT = "El paciente inició la conversación.";

/** Trato de la clínica: lo que eligió en el panel o, si no eligió, lo que piden sus instrucciones. */
export function clinicTone(clinic: Pick<Clinic, "tone" | "agent_context">): "usted" | "vos" | "espejo" {
  if (clinic.tone) return clinic.tone;
  return /\b(tratar|trato|trate)\b[^.\n]{0,30}\bde usted\b/i.test(clinic.agent_context ?? "") ? "usted" : "vos";
}

/** Va arriba de todo en el prompt ({{trato}}): así Sofi escribe en el trato correcto desde la primera palabra. */
export function toneText(clinic: Pick<Clinic, "tone" | "agent_context">): string {
  const chosen = clinicTone(clinic);
  const tone = chosen === "usted"
    ? 'Tratás de usted a todos, pacientes y equipo ("usted", "tiene", "quiere", "le"), en cada mensaje desde la primera palabra, aunque te tuteen.'
    : chosen === "espejo"
      ? 'Tratás a cada persona como te escribe: si vosea o tutea, de vos con voseo rioplatense ("vos", "tenés", "querés", "te"); si usa usted, de usted. Si todavía no se nota (un "hola" solo), de usted.'
      : 'Tratás de vos, con voseo ("vos", "tenés", "querés", "te").';
  return `${tone} Si alguna vez se te escapa el otro trato, seguí con el correcto sin pedir perdón ni repetir el mensaje.`;
}

export async function buildDynamicVariables(
  clinic: Clinic,
  phone: string,
  /** `verifiedPhone`: el número lo garantiza el canal (WhatsApp), así que puede ser del equipo. */
  opts: { context?: string; campaignId?: string; verifiedPhone?: boolean } = {},
): Promise<Record<string, string>> {
  const now = new Date();
  const [catalog, patient, blocks, staff] = await Promise.all([
    getCatalog(clinic.id),
    findPatientByPhone(clinic.id, phone),
    getScheduleBlocks(clinic.id, now, new Date(now.getTime() + 60 * 86400_000)),
    opts.verifiedPhone ? staffForPhone(clinic.id, phone) : null,
  ]);
  const patientContext = await patientContextText(clinic, patient, phone);
  const proIds = catalog.professionals.map((p) => p.id);
  const openNow = isOpenAt(catalog.schedules, expandBlocks(blocks, proIds), now, clinic.timezone);
  const urgency =
    clinic.urgency_instructions || "Ante cualquier emergencia, indicar que llame al 107 (SAME) o vaya a la guardia más cercana.";
  return {
    clinic_id: clinic.id,
    clinic_name: clinic.name,
    agent_name: clinic.agent_name,
    trato: toneText(clinic),
    clinic_info: clinicInfoText(clinic, openNow, { dental: isDentalClinic(clinic, catalog), schedules: catalog.schedules }),
    clinic_catalog: catalogText(catalog, blocks, clinic.timezone, clinic),
    urgency_instructions: clinic.after_hours_instructions
      ? `${urgency}\nFuera del horario de atención: ${clinic.after_hours_instructions}`
      : urgency,
    patient_phone: phone || "desconocido",
    patient_name: patient?.full_name || "desconocido",
    // Alguien del equipo del consultorio: primero lo que puede hacer, después su ficha si tiene.
    patient_context: staff ? `${staffContextText(staff.name)}\n\nSu ficha como paciente:\n${patientContext}` : patientContext,
    conversation_context: opts.context ?? INBOUND_CONTEXT,
    campaign_id: opts.campaignId ?? "ninguna",
  };
}
