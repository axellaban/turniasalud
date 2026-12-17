import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { adminAlertText, alertAdminLater } from "./admin-alert";
import { syncPendingCalendar } from "./calendar/sync";
import { queueAppointmentNotice, retractEarlyNotices, sendPendingNotices } from "./clinic-notices";
import { json, pgErrorCode, retryTransaction, sql, type TransactionSql } from "./db";
import { notifyN8n } from "./n8n";
import { displayPhone } from "./phone";
import {
  fitsFree,
  freeRanges,
  scAppointment,
  scAppointments,
  scAvailability,
  scCancelAppointment,
  scCreateAppointment,
  scCreatePatient,
  SC_BASIC_PATIENT_FIELDS,
  smileBirthDay,
  smileEmail,
  smileIdNumber,
  smileSex,
  smileText,
  scRescheduleAppointment,
  scProfessionalFields,
  sameProfessionals,
  SmileApiError,
  smileErrorText,
  smileRetryAt,
  smilePhone,
  splitName,
  type ScAppointment,
  type ScNewPatient,
  type SmileClient,
} from "./smile-connect-api";
import { clientFor, findSmilePatient, getSmileApiConnection, isLiveSmileMode, SmileBudgetError, SmilePatientReview, writesEnabledOnServer, WRITE_MODES, type SmileApiConnection } from "./smile-connect-link";
import { pushSmileConfirmations, pushSmilePatientUpdates } from "./smile-connect-extras";
import { SMILE_PUSH_FIELDS } from "./smile-connect-patient-patch";
import { healthLineOf, healthNoteLine, matchSmileService, SMILE_NOTES_MAX, smileAppointmentNote, smileCoverage, withBookingNote, withHealthLine, type SmileNoteHealth } from "./smile-connect-note";
import { humanSlot, localDateKey } from "./time";
import { confirmationBubbles } from "./whatsapp-style";
import type { Appointment, Patient, SmileManagement } from "./types";

// Escritura en Smile Connect de lo que hace Turnia (Sofi o el panel) con los turnos. Es la data
// operativa del consultorio, así que cada cambio:
// - va de a un turno, nunca en masa, y nunca devuelve a Smile Connect lo que vino de ahí;
// - se verifica contra Smile Connect justo antes (el turno sigue como Turnia lo conoce, el horario
//   sigue libre); si algo no coincide, no se toca y queda «para revisar»;
// - queda registrado con cómo estaba antes (smile_connect_changes), para poder deshacerlo a mano;
// - no se duplica aunque se reintente (Idempotency-Key por turno);
// - se frena solo si hay demasiados cambios en una hora.
// En modo «sombra», o sin SMILE_CONNECT_WRITES=on en el servidor, solo se registra lo que se haría.

const MAX_ATTEMPTS = 5;
const DEFERRED_ATTEMPTS = 8;
const SMILE_RATE_LIMIT_WAIT_SECONDS = 60;
const MAX_INLINE_RETRY_MS = 65_000;
/** Más que esto en una hora no es normal en un consultorio: se frena la escritura y se avisa. */
const MAX_WRITES_PER_HOUR = 15;
const ACTIVE = ["confirmado", "pendiente"];

type Row = {
  id: string;
  clinic_id: string;
  patient_id: string;
  appointment_type_id: string;
  coverage: string | null;
  professional_id: string;
  second_professional_id: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  source: string;
  notes: string | null;
  consultation_reason: string | null;
  consultation_categories: string[];
  patient_first_visit: boolean | null;
  smile_booking_notes: string | null;
  smile_booking_notes_pending: boolean;
  smile_booking_notes_attempts: number;
  title: string | null;
  external_id: string | null;
  external_status: string | null;
  replaced_by: string | null;
  smile_attempts: number;
  smile_deferred: boolean;
  smile_reply_phone: string | null;
  smile_management: SmileManagement | null;
  type_name: string;
  /** La prestación tal cual (type_name es el nombre propio del turno, si tiene). */
  base_type_name: string;
  patient_coverage: string | null;
  coverage_plan: string | null;
  member_number: string | null;
  smile_notes_refresh: boolean;
  smile_professional_id: number | null;
  smile_box_id: number | null;
  /** El segundo profesional del turno en Smile Connect (turnos con dos profesionales). */
  smile_second_professional_id: number | null;
  second_professional: string | null;
  professional: string;
  timezone: string;
  agent_name: string;
  address: string | null;
  instructions: string | null;
};

type ManagedEffect = { before: Appointment; after: Appointment; request: SmileManagement };
type Outcome = { status: "ok" | "revisar" | "error" | "sombra" | "nada"; message?: string; retryAt?: string; confirmed?: Row; managed?: ManagedEffect };
type RateLimited = { status: "espera"; retryAt: string };

const scIdOf = (external: string | null) => {
  const m = /^sc:(\d+)$/.exec(external ?? "");
  return m ? Number(m[1]) : null;
};
const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);
/** Los profesionales del turno en Smile Connect: el que atiende y, si hay, el segundo. */
const smilePros = (r: Pick<Row, "smile_professional_id" | "smile_second_professional_id">) =>
  [r.smile_professional_id!, ...(r.smile_second_professional_id ? [r.smile_second_professional_id] : [])];
/**
 * ¿Se puede tocar por la API un turno de Smile Connect con estos profesionales? Con dos, solo si la
 * clínica escribe turnos con dos profesionales y Turnia conoce al segundo: así no se pierde ninguno.
 */
const prosWritable = (sc: ScAppointment, row: Pick<Row, "smile_second_professional_id">, twoPros: boolean) =>
  sc.professional_ids.length === 1
  || (sc.professional_ids.length === 2 && twoPros && Boolean(row.smile_second_professional_id)
    && sc.professional_ids.includes(row.smile_second_professional_id!));

class Review extends Error {}
class SlotUnavailable extends Review {}
class VerificationPending extends Error {}

async function logChange(
  tx: TransactionSql,
  row: Pick<Row, "clinic_id" | "id">,
  action: "crear_paciente" | "crear" | "mover" | "cancelar" | "notas",
  status: "hecho" | "sombra" | "error" | "revisar",
  data: { request?: unknown; before?: unknown; result?: unknown; error?: string },
) {
  await tx`
    insert into smile_connect_changes (clinic_id, appointment_id, action, status, request, before, result, error)
    values (${row.clinic_id}, ${row.id}, ${action}, ${status}, ${data.request === undefined ? null : json(data.request)},
      ${data.before === undefined ? null : json(data.before)}, ${data.result === undefined ? null : json(data.result)}, ${data.error ?? null})`;
}

/** La ficha de salud más reciente del paciente, para la nota del turno. */
async function latestHealth(tx: TransactionSql, patientId: string): Promise<SmileNoteHealth | null> {
  const [form] = await tx<Array<{ data: SmileNoteHealth["data"] | null; completed_at: string | null }>>`
    select data, completed_at from patient_health_forms where patient_id = ${patientId} order by created_at desc limit 1`;
  return form?.data ? { data: form.data, completed: Boolean(form.completed_at) } : null;
}

/**
 * Lo que va con el turno nuevo, si la API lo acepta: la nota (prestación, obra social, plan y
 * afiliado, motivo y ficha de salud) y la prestación de Smile Connect que se llama igual.
 */
async function noteFields(tx: TransactionSql, row: Row, conn: SmileApiConnection): Promise<{ notes?: string; service_id?: number }> {
  const serviceId = matchSmileService(conn.api_services, [row.title, row.base_type_name]);
  const service = serviceId ? { service_id: serviceId } : {};
  if (!conn.api_supports_notes) return service;
  return { notes: await bookingNote(tx, row), ...service };
}

/** La nota que tiene que quedar en el turno de Smile Connect: la prestación, la cobertura, el motivo y la ficha. */
async function bookingNote(tx: TransactionSql, row: Row): Promise<string> {
  return smileAppointmentNote({
    prestacion: row.type_name,
    source: row.source,
    agentName: row.agent_name,
    coverage: row.coverage,
    patient: { coverage: row.patient_coverage, coverage_plan: row.coverage_plan, member_number: row.member_number },
    motivo: row.notes,
    health: await latestHealth(tx, row.patient_id),
  });
}

/** Si a la nota de Smile Connect le falta algo de la nota de Turnia (un motivo que cambió recepción no cuenta). */
export function lacksBookingNote(current: string | null | undefined, note: string): boolean {
  try {
    return withBookingNote(current ?? null, note) !== (current ?? "");
  } catch {
    return false;
  }
}

/**
 * Un turno nuevo nunca queda sin su nota en Smile Connect sin que nadie se entere (pedido de Axel,
 * 11/12/2026). Se mira la nota que tiene el turno al releerlo (o, sin relectura, si se mandó). Si le
 * falta, queda en la cola de notas, que la completa sola; si no puede, avisa al 0022 con el texto listo
 * para pegar. Smile Connect responde 500 con una nota de más de 200 caracteres (SMILE_NOTES_MAX) y 409 si el turno
 * cae en un día que el consultorio bloqueó: en esos casos la nota no entra sola y hay que cargarla a mano.
 */
async function ensureBookingNote(tx: TransactionSql, row: Row, check: { inSmile: string | null } | { sent: string | undefined }) {
  const note = await bookingNote(tx, row);
  if (!note.trim()) return;
  const missing = "inSmile" in check ? lacksBookingNote(check.inSmile, note) : !check.sent;
  if (!missing) return;
  await tx`update appointments set smile_booking_notes = ${note}, smile_booking_notes_pending = true,
    smile_booking_notes_attempts = 0, smile_booking_notes_error = null, smile_booking_notes_retry_at = null
    where id = ${row.id}`;
  // La cola de notas la completa sola (la API acepta editarla); si no puede, avisa al 0022.
}

/** Al 0022: la nota que le falta a un turno de Smile Connect, lista para pegar. Una vez por turno. */
async function alertMissingNote(tx: TransactionSql, row: Row, smileId: number | null, note: string, why: string) {
  const [p] = await tx<Array<{ full_name: string | null; phone: string | null }>>`select full_name, phone from patients where id = ${row.patient_id}`;
  const [clinic] = await tx<Array<{ name: string }>>`select name from clinics where id = ${row.clinic_id}`;
  alertAdminLater(`smile-nota:${row.id}`, adminAlertText("Cargar la nota del turno en Smile Connect", [
    `Clínica: ${clinic?.name ?? row.clinic_id}`,
    `Turno: ${describe(row)}${smileId ? ` (Smile Connect ${smileId})` : ""}`,
    `Paciente: ${[p?.full_name ?? "sin nombre", p?.phone ? displayPhone(p.phone) : null].filter(Boolean).join(" · ")}`,
    `Qué pasó: ${why}`,
    "",
    "Pegá esto en Notas:",
    note,
  ]));
}

/**
 * Crea el turno en Smile Connect. Si rechaza la prestación, lo crea sin ella (igual va escrita en la
 * nota): la prestación nunca deja a un paciente sin turno. Devuelve también lo que se mandó.
 */
async function createInSmile(client: SmileClient, request: Parameters<typeof scCreateAppointment>[1], key: string,
  reconcile?: () => Promise<number | null>) {
  try {
    return { result: await scCreateAppointment(client, request, key), sent: request, recovered: false };
  } catch (e) {
    // Un 500 al procesar notas o prestación no debe impedir el alta básica. El proveedor pudo
    // escribir antes de fallar: primero buscar el turno exacto y volver a verificar disponibilidad.
    if (reconcile && (request.notes != null || request.service_id != null)
      && e instanceof SmileApiError && e.status === 500 && e.code === 'internal_error') {
      const id = await reconcile();
      if (id) return { result: { appointment_id: id }, sent: request, recovered: true };
      // Primero sin la prestación, que es lo que suele fallar: la nota es solo texto y tiene que entrar.
      if (request.notes != null && request.service_id != null) {
        const withNote = { ...request };
        delete withNote.service_id;
        try {
          return { result: { ...(await scCreateAppointment(client, withNote, `${key}-con-nota`)), campos_omitidos: ['service_id'],
            error_complementarios: smileErrorText(e) }, sent: withNote, recovered: false };
        } catch (again) {
          if (!(again instanceof SmileApiError && again.status === 500)) throw again;
          const found = await reconcile();
          if (found) return { result: { appointment_id: found }, sent: withNote, recovered: true };
        }
      }
      const sent = { ...request };
      delete sent.notes;
      delete sent.service_id;
      const result = await scCreateAppointment(client, sent, `${key}-basico`);
      return { result: { ...result, campos_omitidos: ['notes', 'service_id'].filter(k => k in request),
        error_complementarios: smileErrorText(e) }, sent, recovered: false };
    }
    if (request.service_id == null || !(e instanceof SmileApiError) || ![400, 422].includes(e.status)) throw e;
    const sent = { ...request };
    delete sent.service_id;
    return { result: await scCreateAppointment(client, sent, `${key}-sin-prestacion`), sent, recovered: false };
  }
}

type SmilePatientSource = {
  full_name: string | null;
  phone: string | null;
  dni: string | null;
  email: string | null;
  birth_date: string | null;
  sex: string | null;
  address: string | null;
  coverage: string | null;
  coverage_plan: string | null;
  member_number: string | null;
};

/**
 * La ficha nueva de Smile Connect con todo lo que Turnia sabe del paciente: nombre, DNI, mail, celular,
 * nacimiento, sexo, domicilio y la obra social con plan y afiliado de la ficha. La cobertura del turno
 * es una condición de atención: puede ser Particular aunque el paciente tenga otra obra social.
 * Solo se usa como respaldo si todavía no hay cobertura registrada en la ficha.
 * Lo que Smile Connect no aceptaría se deja afuera: si no, rechaza el alta y el turno no se escribe.
 */
export function smileNewPatientBody(p: SmilePatientSource | undefined, turnCoverage: string | null, professionalId: number | null): ScNewPatient {
  const coverage = smileCoverage(null, p ?? null) ?? smileCoverage(turnCoverage, null);
  const fields: Partial<ScNewPatient> = {
    id_number: smileIdNumber(p?.dni),
    email: smileEmail(p?.email),
    ...(smilePhone(p?.phone) ?? {}),
    birth_day: smileBirthDay(p?.birth_date),
    sex: smileSex(p?.sex),
    address: smileText(p?.address, 200),
    medical_insurance_name: smileText(coverage?.name, 200),
    medical_insurance_plan: smileText(coverage?.plan, 200),
    medical_insurance_number: smileText(coverage?.member, 100),
    ...(professionalId && { professional_ids: [professionalId] }),
  };
  const body: ScNewPatient = { ...splitName(p?.full_name) };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) (body as Record<string, unknown>)[k] = v;
  return body;
}

/** El alta con lo mínimo, por si Smile Connect rechaza algún dato de la ficha completa. */
function basicPatientBody(body: ScNewPatient): ScNewPatient {
  const out: Record<string, unknown> = {};
  for (const k of SC_BASIC_PATIENT_FIELDS) if (body[k] !== undefined) out[k] = body[k];
  return out as ScNewPatient;
}

/** Paciente de Smile Connect para este paciente de Turnia: vinculado, buscado por DNI o celular, o nuevo. */
async function smilePatientId(tx: TransactionSql, client: SmileClient, row: Row, real: boolean, fillSmile = false): Promise<number | null> {
  const [linked] = await tx<Array<{ external_id: string }>>`
    select external_id from patient_external_ids
    where clinic_id = ${row.clinic_id} and patient_id = ${row.patient_id} and external_id ~ '^sc:[0-9]+$'
    order by created_at desc limit 1`;
  if (linked) return scIdOf(linked.external_id);
  const [p] = await tx<Array<SmilePatientSource>>`
    select full_name, phone, dni, email, birth_date::text as birth_date, sex, address, coverage, coverage_plan, member_number
    from patients where id = ${row.patient_id}`;
  let found;
  try {
    found = await findSmilePatient(client, { dni: p?.dni ?? null, phone: p?.phone ?? null, name: p?.full_name ?? null });
  } catch (e) {
    if (e instanceof SmilePatientReview) throw new Review(e.message);
    throw e;
  }
  if (found) {
    await tx`
      insert into patient_external_ids (clinic_id, external_id, patient_id) values (${row.clinic_id}, ${`sc:${found.patient_id}`}, ${row.patient_id})
      on conflict (clinic_id, external_id) do nothing`;
    // Ya estaba en Smile Connect: lo que le falta allá y Turnia sabe (la obra social que le dio a Sofi,
    // por ejemplo) se completa después, en la cola de datos de pacientes. Sin foto previa, solo completa vacíos.
    if (fillSmile) await tx`update patients set smile_push_fields = ${SMILE_PUSH_FIELDS as unknown as string[]}, smile_push_attempts = 0,
      smile_push_retry_at = null, smile_push_error = null where id = ${row.patient_id}`;
    return found.patient_id;
  }
  const body = smileNewPatientBody(p, row.coverage, row.smile_professional_id);
  if (!real) {
    await logChange(tx, row, "crear_paciente", "sombra", { request: body });
    return null;
  }
  let sent = body;
  let created;
  try {
    created = await scCreatePatient(client, body, `turnia-paciente-${row.patient_id}`);
  } catch (e) {
    // Si rechaza un dato de la ficha completa, el alta va con lo básico: el turno no se frena por eso.
    if (!(e instanceof SmileApiError) || ![400, 422].includes(e.status)) throw e;
    const basic = basicPatientBody(body);
    if (Object.keys(basic).length === Object.keys(body).length) throw e;
    sent = basic;
    created = await scCreatePatient(client, basic, `turnia-paciente-${row.patient_id}-basico`);
  }
  await tx`
    insert into patient_external_ids (clinic_id, external_id, patient_id) values (${row.clinic_id}, ${`sc:${created.patient_id}`}, ${row.patient_id})
    on conflict (clinic_id, external_id) do nothing`;
  // Si fue con lo básico, queda anotada la ficha que rechazó, para ver qué dato no le gustó.
  await logChange(tx, row, "crear_paciente", "hecho", { request: sent, result: sent === body ? created : { ...created, ficha_rechazada: body } });
  return created.patient_id;
}

/** ¿Ese turno de Smile Connect es de este paciente? (Por los vínculos de la ficha.) */
async function belongsToPatient(tx: TransactionSql, row: Row, sc: ScAppointment): Promise<boolean> {
  const [hit] = await tx`
    select 1 from patient_external_ids
    where clinic_id = ${row.clinic_id} and patient_id = ${row.patient_id} and external_id = ${`sc:${sc.patient_id}`}`;
  return Boolean(hit);
}

/** Verificación antes de tocar un turno que ya está en Smile Connect: que siga como Turnia lo conoce. */
async function precheck(tx: TransactionSql, client: SmileClient, row: Row, scId: number, known: { starts_at: string; ends_at: string }, twoPros = false) {
  let sc: ScAppointment;
  try {
    sc = await scAppointment(client, scId);
  } catch (e) {
    if (e instanceof SmileApiError && e.status === 404) throw new Review("Ese turno ya no está en Smile Connect.");
    throw e;
  }
  if (!(await belongsToPatient(tx, row, sc))) throw new Review("En Smile Connect ese turno figura a nombre de otro paciente. No se tocó.");
  if (!sc.cancelled && (!sameInstant(sc.start_date, known.starts_at) || !sameInstant(sc.end_date, known.ends_at))) {
    throw new Review("En Smile Connect ese turno cambió de horario mientras tanto. No se tocó.");
  }
  if (!prosWritable(sc, row, twoPros)) {
    throw new Review("En Smile Connect ese turno tiene dos profesionales: moverlo por la API le sacaría uno. Hacelo a mano.");
  }
  return sc;
}

/**
 * ¿Sigue libre en Smile Connect, para cada profesional del turno? Al mover, el lugar que ocupa hoy el
 * mismo turno cuenta como libre. El consultorio es el del profesional que atiende.
 */
async function assertFreeInSmile(client: SmileClient, row: Row, own?: ScAppointment) {
  const day = localDateKey(new Date(row.starts_at), row.timezone);
  const duration = (Date.parse(row.ends_at) - Date.parse(row.starts_at)) / 60_000;
  for (const pro of smilePros(row)) {
    const main = pro === row.smile_professional_id;
    const slots = await scAvailability(client, day, duration, pro, main ? row.smile_box_id ?? undefined : undefined);
    // Unir celdas de 5 min no demuestra que el proveedor acepte ese inicio para un turno de 30 min.
    if (slots.some((s) => s.professionalId === pro && sameInstant(s.start, row.starts_at) && sameInstant(s.end, row.ends_at))) continue;
    // La consulta de disponibilidad incluye el propio turno como ocupado. Se conserva la posibilidad
    // de mover dentro de ese mismo tramo, pero nunca se inventan inicios en otro hueco del día.
    const overlapsOwn = own && !own.cancelled && own.professional_ids.includes(pro)
      && Date.parse(row.starts_at) < Date.parse(own.end_date) && Date.parse(row.ends_at) > Date.parse(own.start_date);
    if (!overlapsOwn) {
      throw new SlotUnavailable(main
        ? "Smile Connect no admite ese horario de inicio para la duración del turno. El turno original se conserva."
        : `En Smile Connect ${row.second_professional ?? "el segundo profesional"} no tiene libre ese horario. El turno original se conserva.`);
    }
    slots.push({ start: own.start_date, end: own.end_date, professionalId: pro });
    const free = freeRanges(slots).get(pro) ?? [];
    if (!fitsFree(free, Date.parse(row.starts_at), Date.parse(row.ends_at))) {
      throw new SlotUnavailable("En Smile Connect ese horario ya está ocupado o bloqueado: el turno quedó solo en Turnia. Revisalo con el paciente.");
    }
  }
}

function describe(row: Pick<Row, "starts_at" | "professional" | "timezone">): string {
  const d = new Date(row.starts_at);
  const day = new Intl.DateTimeFormat("es-AR", { timeZone: row.timezone, weekday: "long", day: "numeric", month: "numeric" }).format(d);
  const hour = new Intl.DateTimeFormat("es-AR", { timeZone: row.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${day} ${hour} con ${row.professional}`;
}

async function processRow(tx: TransactionSql, conn: SmileApiConnection, client: SmileClient, row: Row, verifyCreation = false): Promise<Outcome> {
  const real = writesEnabledOnServer() && conn.api_mode !== "sombra";
  const scId = scIdOf(row.external_id);
  const times = (r: Row) => ({
    ...scProfessionalFields(smilePros(r)),
    box_id: r.smile_box_id!,
    start_date: new Date(r.starts_at).toISOString(),
    end_date: new Date(r.ends_at).toISOString(),
  });

  // Turno movido: el viejo lo resuelve el nuevo (que mueve el de Smile Connect).
  if (row.status === "reprogramado" && row.replaced_by) {
    const [next] = await tx`select 1 from appointments where id = ${row.replaced_by}`;
    if (next) return { status: "nada" };
  }

  // Cancelado (o movido sin turno nuevo): se cancela en Smile Connect.
  if (row.status === "cancelado" || row.status === "reprogramado") {
    if (!scId) return { status: "nada" };
    if (conn.api_mode === "crear") throw new Review(`Cancelalo a mano en Smile Connect: ${describe(row)}.`);
    const before = await precheck(tx, client, row, scId, row, conn.api_two_professionals);
    if (before.cancelled) return { status: "ok" };
    if (!real) {
      await logChange(tx, row, "cancelar", "sombra", { request: { appointment_id: scId }, before });
      return { status: "sombra" };
    }
    const result = await scCancelAppointment(client, scId);
    await logChange(tx, row, "cancelar", "hecho", { request: { appointment_id: scId }, before, result });
    return { status: "ok" };
  }

  // Atendido o ausente: la API no los registra.
  if (!ACTIVE.includes(row.status)) return { status: "ok" };
  if (Date.parse(row.ends_at) <= Date.now()) return { status: "nada" };
  if (!row.smile_professional_id || !row.smile_box_id) {
    throw new Review(`${row.professional} no está vinculado con un profesional y un consultorio de Smile Connect. Cargá el turno a mano: ${describe(row)}.`);
  }
  if (row.second_professional_id && !conn.api_two_professionals) {
    throw new Review(`El turno tiene dos profesionales y la escritura de turnos con dos profesionales está apagada. Cargalo a mano: ${describe(row)}.`);
  }
  if (row.second_professional_id && !row.smile_second_professional_id) {
    throw new Review(`${row.second_professional ?? "El segundo profesional"} no está vinculado con un profesional de Smile Connect. Cargá el turno a mano: ${describe(row)}.`);
  }

  if (row.smile_deferred && row.status === "pendiente") {
    if (!real) throw new Review("La escritura en Smile Connect está deshabilitada.");
    await processDeferredBooking(tx, client, conn, row, scId);
    return { status: "ok" };
  }

  // ¿Es el turno nuevo de uno que se movió? Entonces se mueve el de Smile Connect.
  const [previous] = scId ? [] : await tx<Row[]>`
    select a.*, '' as type_name from appointments a
    where a.replaced_by = ${row.id} and a.clinic_id = ${row.clinic_id} and a.external_id ~ '^sc:[0-9]+$'`;
  const moving = scId ?? scIdOf(previous?.external_id ?? null);
  if (moving) {
    if (conn.api_mode === "crear") {
      throw new Review(`Movelo a mano en Smile Connect: ${previous ? `de ${describe({ ...row, starts_at: previous.starts_at })} ` : ""}a ${describe(row)}.`);
    }
    const before = await precheck(tx, client, row, moving, previous ? { starts_at: previous.starts_at, ends_at: previous.ends_at } : row, conn.api_two_professionals);
    if (before.cancelled) throw new Review("En Smile Connect ese turno ya estaba cancelado. No se movió: revisalo.");
    const sameTimes = sameInstant(before.start_date, row.starts_at) && sameInstant(before.end_date, row.ends_at)
      && sameProfessionals(before.professional_ids, smilePros(row));
    if (!sameTimes) {
      await assertFreeInSmile(client, row, before);
      // Mover no reescribe la nota: puede tener lo que sumó recepción.
      const request = times(row);
      if (!real) {
        await logChange(tx, row, "mover", "sombra", { request: { appointment_id: moving, ...request }, before });
        return { status: "sombra" };
      }
      const result = await scRescheduleAppointment(client, moving, request);
      await logChange(tx, row, "mover", "hecho", { request: { appointment_id: moving, ...request }, before, result });
    }
    if (previous) {
      // El turno de Smile Connect ahora es este: se pasa el vínculo del viejo al nuevo.
      await tx`update appointments set external_id = null, smile_sync = 'ok', smile_error = null where id = ${previous.id}`;
      await tx`update appointments set external_id = ${previous.external_id}, external_status = ${previous.external_status} where id = ${row.id}`;
    }
    return { status: "ok" };
  }

  // Turno nuevo.
  const patientId = await smilePatientId(tx, client, row, real, conn.api_patient_updates);
  await assertFreeInSmile(client, row);
  const request = { patient_id: patientId ?? 0, ...times(row), ...(await noteFields(tx, row, conn)) };
  if (!real || !patientId) {
    await logChange(tx, row, "crear", "sombra", { request });
    return { status: "sombra" };
  }
  const { result, sent } = await createInSmile(client, { ...request, patient_id: patientId }, `turnia-turno-${row.id}`);
  if (!Number.isSafeInteger(result?.appointment_id) || result.appointment_id <= 0) {
    throw new Review("Smile Connect no devolvió un número de turno válido.");
  }
  await tx`update appointments set external_id = ${`sc:${result.appointment_id}`} where id = ${row.id}`;
  await logChange(tx, row, "crear", "hecho", { request: sent, result });
  const own = verifyCreation ? await verifyNewAppointment(tx, client, row, result.appointment_id, patientId) : null;
  await ensureBookingNote(tx, row, own ? { inSmile: own.notes ?? null } : { sent: sent.notes });
  return { status: "ok" };
}

function matchesNewAppointment(appointment: ScAppointment, row: Row, patientId: number) {
  return appointment.patient_id === patientId && sameProfessionals(appointment.professional_ids, smilePros(row))
    && appointment.box_id === row.smile_box_id
    && sameInstant(appointment.start_date, row.starts_at) && sameInstant(appointment.end_date, row.ends_at);
}

async function liveAppointmentsNear(client: SmileClient, row: Row) {
  const start = Date.parse(row.starts_at);
  const end = Date.parse(row.ends_at);
  return (await scAppointments(client, new Date(start - 86400_000), new Date(end), 25))
    .filter((a) => !a.cancelled && a.attendance !== "Canceled with Notice");
}

async function processDeferredBooking(tx: TransactionSql, client: SmileClient, conn: SmileApiConnection, row: Row, knownId: number | null) {
  if (Date.parse(row.starts_at) <= Date.now()) throw new Review("El horario pedido ya pasó.");
  const patientId = await smilePatientId(tx, client, row, true, conn.api_patient_updates);
  if (!patientId) throw new Review("No pude identificar al paciente en Smile Connect.");
  let id = knownId;
  let createdByTurnia = false;
  if (id) {
    const [record] = await tx`
      select 1 from smile_connect_changes where appointment_id = ${row.id} and action = 'crear' and status = 'hecho'
        and result->>'appointment_id' = ${String(id)} limit 1`;
    createdByTurnia = Boolean(record);
  }
  if (!id) {
    try {
      await assertFreeInSmile(client, row);
    } catch (e) {
      if (!(e instanceof SlotUnavailable)) throw e;
      // Un POST anterior pudo haberse aplicado aunque Turnia haya perdido la respuesta.
      const matches = (await liveAppointmentsNear(client, row)).filter((a) => matchesNewAppointment(a, row, patientId));
      if (matches.length > 1) throw new Review("Hay más de un turno del paciente en el horario pedido. Recepción debe comprobarlo.");
      if (!matches.length) throw e;
      id = matches[0].appointment_id;
    }
    if (!id) {
      const request = {
        patient_id: patientId, ...scProfessionalFields(smilePros(row)), box_id: row.smile_box_id!,
        start_date: new Date(row.starts_at).toISOString(), end_date: new Date(row.ends_at).toISOString(), ...(await noteFields(tx, row, conn)),
      };
      const { result, sent, recovered } = await createInSmile(client, request, `turnia-turno-${row.id}`, async () => {
        const matches = (await liveAppointmentsNear(client, row)).filter(a => matchesNewAppointment(a, row, patientId));
        if (matches.length > 1) throw new Review('Hay más de un turno del paciente en el horario pedido. Recepción debe comprobarlo.');
        if (matches.length) return matches[0].appointment_id;
        await assertFreeInSmile(client, row);
        return null;
      });
      if (!Number.isSafeInteger(result?.appointment_id) || result.appointment_id <= 0) {
        throw new Review("Smile Connect no devolvió un número de turno válido.");
      }
      id = result.appointment_id;
      createdByTurnia = !recovered;
      if (!recovered) await logChange(tx, row, "crear", "hecho", { request: sent, result });
      await tx`update appointments set external_id = ${`sc:${id}`} where id = ${row.id}`;
    }
  }
  const own = await verifyNewAppointment(tx, client, row, id, patientId, createdByTurnia);
  if (!knownId && !createdByTurnia) await tx`update appointments set external_id = ${`sc:${id}`} where id = ${row.id}`;
  await ensureBookingNote(tx, row, { inSmile: own.notes ?? null });
}

async function verifyNewAppointment(tx: TransactionSql, client: SmileClient, row: Row, id: number, patientId: number, canUndo = true) {
  const start = Date.parse(row.starts_at);
  const end = Date.parse(row.ends_at);
  const appointments = await liveAppointmentsNear(client, row);
  const own = appointments.find((a) => a.appointment_id === id);
  if ((row.smile_deferred && !own) || (row.smile_management && (!own || !matchesNewAppointment(own, row, patientId)))) {
    throw new VerificationPending("Todavía no se pudo verificar el turno actualizado en Smile Connect.");
  }
  if (!own || !matchesNewAppointment(own, row, patientId)) {
    throw new Review("Hay un alta en Smile Connect que recepción tiene que comprobar antes de confirmar.");
  }
  const overlap = appointments.some((a) => a.appointment_id !== id && a.professional_ids.some((p) => own.professional_ids.includes(p))
    && Date.parse(a.start_date) < end && Date.parse(a.end_date) > start);
  if (!overlap) return own;
  if (!canUndo) throw new Review("El turno recuperado se superpone con otro. Recepción tiene que revisar la agenda.");
  // Si recepción tomó el horario mientras se creaba, se revierte solo el alta que acabamos de verificar.
  const undone = await scCancelAppointment(client, id);
  if (undone?.appointment_id !== id) throw new Review("Hay un turno superpuesto que recepción tiene que revisar en Smile Connect.");
  await logChange(tx, row, "cancelar", "hecho", { request: { appointment_id: id }, before: own, result: undone });
  await tx`update appointments set status = 'cancelado', cancelled_at = now() where id = ${row.id}`;
  throw new SlotUnavailable("Otro turno ocupó ese horario en Smile Connect. Se revirtió el alta de Turnia.");
}

/** Aviso al consultorio (si cargó celulares) cuando algo quedó para hacer a mano. */
async function noticeReview(tx: TransactionSql, row: Row, message: string) {
  const [p] = await tx<Array<{ full_name: string | null; phone: string | null }>>`select full_name, phone from patients where id = ${row.patient_id}`;
  // También a Axel (admin, 0022), con o sin celulares del consultorio: decisión del 10/12/2026.
  const [clinic] = await tx<Array<{ name: string }>>`select name from clinics where id = ${row.clinic_id}`;
  alertAdminLater(`smile-revisar:${row.id}:${createHash("sha256").update(message).digest("hex").slice(0, 16)}`, adminAlertText("Pedido de Smile Connect para revisar", [
    `Clínica: ${clinic?.name ?? row.clinic_id}`,
    `Turno: ${describe(row)}`,
    `Paciente: ${[p?.full_name ?? "sin nombre", p?.phone ? displayPhone(p.phone) : null].filter(Boolean).join(" · ")}`,
    `Qué pasó: ${message.slice(0, 400)}`,
  ]));
  const phones = await tx<Array<{ phone: string }>>`select phone from clinic_notice_phones where clinic_id = ${row.clinic_id}`;
  if (!phones.length) return;
  const body = [
    "⚠️ *Revisar en Smile Connect*",
    message,
    `Paciente: ${[p?.full_name ?? "sin nombre", p?.phone ? displayPhone(p.phone) : null].filter(Boolean).join(" · ")}`,
    "",
    "_Aviso automático de Turnia._",
  ].join("\n");
  await tx`insert into clinic_notices ${tx(phones.map((x) => ({ clinic_id: row.clinic_id, phone: x.phone, kind: "smile", appointment_id: row.id, body })))}`;
}

async function pendingRow(tx: TransactionSql, id: string, skipLocked = false, notesRefresh = false) {
  const [row] = await tx<Row[]>`
    select a.id, a.clinic_id, a.patient_id, a.appointment_type_id, a.coverage, a.professional_id, a.second_professional_id, a.starts_at, a.ends_at, a.status, a.source,
           a.notes, a.consultation_reason, a.consultation_categories, a.patient_first_visit,
           a.smile_booking_notes, a.smile_booking_notes_pending, a.smile_booking_notes_attempts,
           a.title, a.external_id, a.external_status, a.replaced_by, a.smile_attempts,
           a.smile_deferred, a.smile_reply_phone, a.smile_management, coalesce(a.title, t.name) as type_name, t.instructions,
           t.name as base_type_name, pt.coverage as patient_coverage, pt.coverage_plan, pt.member_number, a.smile_notes_refresh,
           p.smile_professional_id, p.smile_box_id, p.full_name as professional, c.timezone, c.agent_name, c.address,
           p2.smile_professional_id as smile_second_professional_id, p2.full_name as second_professional
    from appointments a
      join appointment_types t on t.id = a.appointment_type_id
      join professionals p on p.id = a.professional_id
      left join professionals p2 on p2.id = a.second_professional_id
      join clinics c on c.id = a.clinic_id
      left join patients pt on pt.id = a.patient_id
    where a.id = ${id} and ${notesRefresh ? tx`(a.smile_notes_refresh or a.smile_booking_notes_pending) and a.smile_sync = 'ok'` : tx`a.smile_sync in ('pendiente', 'error')`}
    for update of a ${skipLocked ? tx`skip locked` : tx``}`;
  return row;
}

/** Confirma una sola alta dentro de la transacción que reservó el horario en Turnia. */
export async function confirmNewSmileAppointment(tx: TransactionSql, clinicId: string, id: string): Promise<string | null> {
  await tx`select set_config('turnia.smile_quiet', 'on', true)`;
  const row = await pendingRow(tx, id);
  try {
    const conn = await getSmileApiConnection(clinicId, tx);
    if (!row || row.clinic_id !== clinicId || row.status !== "pendiente" || !conn?.api_key_encrypted
        || !writesEnabledOnServer() || !isLiveSmileMode(conn.api_mode) || conn.api_writes_paused) {
      throw new Review("La escritura en Smile Connect no está disponible.");
    }
    const [{ n }] = await tx<Array<{ n: number }>>`
      select count(*)::int as n from smile_connect_changes
      where clinic_id = ${clinicId} and status = 'hecho' and action not in ('confirmar', 'editar_paciente') and created_at > now() - interval '1 hour'`;
    if (n >= MAX_WRITES_PER_HOUR) {
      const reason = "Se frenó la escritura en Smile Connect por el límite de cambios por hora.";
      await tx`update smile_connect_connections set api_writes_paused = ${reason} where clinic_id = ${clinicId}`;
      throw new Review(reason);
    }
    const deadline = Date.now() + 8_000;
    const client: SmileClient = {
      request: (path, req) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Review("Venció el plazo para confirmar el turno en Smile Connect.");
        return clientFor(conn, Math.min(remaining, 3_000), tx, { forWrites: true }).request(path, req);
      },
    };
    const result = await processRow(tx, conn, client, row, true);
    if (result.status !== "ok") throw new Review("Smile Connect no confirmó el turno.");
    await tx`update appointments set status = 'confirmado', smile_sync = 'ok', smile_error = null where id = ${id}`;
    return null;
  } catch (e) {
    const message = smileErrorText(e).slice(0, 300);
    await tx`update appointments set smile_sync = 'revisar', smile_error = ${message} where id = ${id}`;
    if (row) {
      await logChange(tx, row, "crear", "revisar", { error: message });
      await noticeReview(tx, row, message);
    }
    return message;
  }
}

/**
 * Escribe en Smile Connect lo pendiente de una clínica (de a un turno, con su verificación).
 * Corre después de los cambios y con la automatización de cada 10 minutos.
 */
async function finishDeferredBooking(tx: TransactionSql, row: Row, resolution: "confirmed" | "occupied" | "review", reason?: string) {
  const when = humanSlot(new Date(row.starts_at), row.timezone);
  const confirmed = resolution === "confirmed";
  if (confirmed) {
    await tx`update appointments set status = 'confirmado', smile_sync = 'ok', smile_error = null, smile_retry_at = null where id = ${row.id}`;
    // Si se recuperó un pedido derivado, no mandar después un aviso viejo de que sigue pendiente.
    await tx`update clinic_notices set status = 'vencido'
      where appointment_id = ${row.id} and kind = 'smile_paciente' and status in ('pendiente', 'error')`;
    await tx`update tasks set status = 'resuelta', resolved_at = now()
      where clinic_id = ${row.clinic_id} and title = 'Revisar turno en Smile Connect'
        and status in ('abierta', 'en_curso') and details like ${`Pedido ${row.id} %`}`;
    await tx`
      update waitlist set status = 'resuelta' where patient_id = ${row.patient_id}
        and appointment_type_id = (select appointment_type_id from appointments where id = ${row.id})
        and appointment_id is null and status in ('activa', 'ofrecida')`;
  } else if (resolution === "occupied") {
    await tx`
      update appointments set status = 'cancelado', cancelled_at = coalesce(cancelled_at, now()), smile_sync = null, smile_error = null
      where id = ${row.id}`;
  } else {
    await tx`
      insert into tasks (clinic_id, patient_id, type, title, details)
      values (${row.clinic_id}, ${row.patient_id}, 'derivacion_humana', 'Revisar turno en Smile Connect',
        ${`Pedido ${row.id} para ${when} con ${row.professional}. ${reason ?? ""}`})`;
  }
  if (!row.smile_reply_phone) return;
  // Cada párrafo llega en su burbuja (ver clinic-notices.ts): la confirmación, la dirección, las indicaciones y el cierre.
  const body = confirmed
    ? confirmationBubbles({
        startsAt: new Date(row.starts_at), timeZone: row.timezone, professional: row.professional, typeName: row.type_name,
        address: row.address, instructions: row.instructions,
      }).join("\n\n")
    : resolution === "occupied"
      ? `El horario del ${when} con ${row.professional} ya no está disponible. Si querés, respondé este mensaje y te busco otro horario.`
      : `Tu pedido para ${when} con ${row.professional} sigue pendiente. Lo dejamos a recepción para que pueda revisarlo.`;
  await tx`
    insert into clinic_notices (clinic_id, phone, kind, appointment_id, body)
    values (${row.clinic_id}, ${row.smile_reply_phone}, ${confirmed ? "smile_confirmado" : "smile_paciente"}, ${row.id}, ${body})`;
}

async function deferredConfirmationEffects(row: Row) {
  const [appointment] = await sql<Appointment[]>`select * from appointments where id = ${row.id} and status = 'confirmado'`;
  if (!appointment) return;
  const [patient] = await sql<Patient[]>`select * from patients where id = ${row.patient_id}`;
  if (patient) await notifyN8n("turno.reservado", {
    clinic_id: row.clinic_id, appointment, patient, professional: row.professional, type: row.type_name,
  });
  if (row.smile_reply_phone) await queueAppointmentNotice(row.clinic_id, "nuevo", { ids: [row.id] });
}

async function finishManagementNotice(tx: TransactionSql, row: Row, request: SmileManagement, body: string,
  kind: "smile_paciente" | "smile_confirmado" | "smile_cancelado", appointmentId = row.id) {
  if (!request.replyPhone) return;
  await tx`
    insert into clinic_notices (clinic_id, phone, kind, appointment_id, body)
    values (${row.clinic_id}, ${request.replyPhone}, ${kind}, ${appointmentId}, ${body})`;
}

const cancelledInSmile = (a: ScAppointment) => a.cancelled || a.attendance === "Canceled with Notice";

async function processSmileManagement(tx: TransactionSql, client: SmileClient, row: Row, request: SmileManagement, twoPros = false): Promise<ManagedEffect> {
  const id = scIdOf(row.external_id);
  if (!id || !ACTIVE.includes(row.status) || Date.parse(row.ends_at) <= Date.now()) {
    throw new Review("El turno original ya no está vigente o perdió su vínculo con Smile Connect.");
  }
  if (row.second_professional_id && (!twoPros || !row.smile_second_professional_id)) {
    throw new Review("El turno tiene dos profesionales: recepción coordina el cambio en Smile Connect.");
  }
  const [before] = await tx<Appointment[]>`select * from appointments where id = ${row.id}`;
  const remote = await scAppointment(client, id);
  if (!(await belongsToPatient(tx, row, remote)) || !prosWritable(remote, row, twoPros)) {
    throw new Review("Smile Connect cambió el paciente o los profesionales del turno. Recepción debe revisarlo.");
  }
  const stillOriginal = sameProfessionals(remote.professional_ids, smilePros(row))
    && sameInstant(remote.start_date, row.starts_at) && sameInstant(remote.end_date, row.ends_at);

  if (request.operation === "cancelar") {
    // La baja de la API libera la agenda. Una marca de asistencia sola puede seguir ocupando el horario.
    if (!remote.cancelled) {
      if (!stillOriginal) throw new Review("Smile Connect muestra el turno en otro horario. Recepción debe revisarlo.");
      await scCancelAppointment(client, id);
      if (!(await scAppointment(client, id)).cancelled) throw new VerificationPending("Smile Connect todavía no muestra el turno cancelado.");
    }
    const notes = [row.notes, request.reason && `Cancelado: ${request.reason}`].filter(Boolean).join(" | ");
    const [after] = await tx<Appointment[]>`
      update appointments set status = 'cancelado', cancelled_at = now(), cancelled_via = ${request.via}, notes = ${notes || null},
        smile_management = null, smile_sync = 'ok', smile_error = null, external_status = 'Canceled with Notice'
      where id = ${row.id} returning *`;
    await tx`update waitlist set status = 'cancelada' where appointment_id = ${row.id} and status in ('activa', 'ofrecida')`;
    await logChange(tx, row, "cancelar", "hecho", { request: { appointment_id: id }, before: remote });
    await finishManagementNotice(tx, row, request,
      `Cancelación confirmada. El turno del ${describe(row)} quedó cancelado.`, "smile_cancelado");
    return { before, after, request };
  }

  if (cancelledInSmile(remote)) throw new Review("El turno original aparece cancelado en Smile Connect.");
  const [professional] = await tx<Array<{ full_name: string; smile_professional_id: number | null; smile_box_id: number | null }>>`
    select full_name, smile_professional_id, smile_box_id from professionals
    where id = ${request.professionalId} and clinic_id = ${row.clinic_id} and active`;
  if (!professional?.smile_professional_id || !professional.smile_box_id || Date.parse(request.startsAt) <= Date.now()) {
    throw new Review("El nuevo horario o su profesional ya no está disponible para reprogramar.");
  }
  // El segundo profesional sigue en el turno: también tiene que estar libre.
  const targetPros = [request.professionalId, ...(row.second_professional_id ? [row.second_professional_id] : [])];
  if (row.second_professional_id === request.professionalId) throw new Review("El segundo profesional del turno no puede ser también el que atiende.");
  for (const professionalId of [...new Set([row.professional_id, ...targetPros])].sort()) {
    await tx`select pg_advisory_xact_lock(hashtextextended(${professionalId}::text, 0))`;
  }
  const [overlap] = await tx`
    select 1 from appointments where clinic_id = ${row.clinic_id} and id <> ${row.id} and status = any(${ACTIVE}::text[])
      and starts_at < ${request.endsAt} and ends_at > ${request.startsAt}
      and (patient_id = ${row.patient_id} or professional_id = any(${targetPros}::uuid[]) or second_professional_id = any(${targetPros}::uuid[])) limit 1`;
  const target = { ...row, starts_at: request.startsAt, ends_at: request.endsAt, professional: professional.full_name,
    smile_professional_id: professional.smile_professional_id, smile_box_id: professional.smile_box_id,
  };
  if (overlap) {
    if (stillOriginal) throw new SlotUnavailable("Otro turno ocupó el horario pedido.");
    throw new Review("El horario pedido se superpone en Turnia y Smile Connect ya muestra un cambio. Recepción debe revisarlo.");
  }
  const payload = { ...scProfessionalFields(smilePros(target)), box_id: professional.smile_box_id, start_date: request.startsAt, end_date: request.endsAt };
  if (!matchesNewAppointment(remote, target, remote.patient_id)) {
    if (!stillOriginal) throw new Review("Smile Connect muestra un cambio distinto del pedido. Recepción debe revisarlo.");
    await assertFreeInSmile(client, target, remote);
    try {
      await scRescheduleAppointment(client, id, payload);
    } catch (e) {
      // Otro turno puede ocupar el hueco entre la lectura y la escritura. Solo se ofrece buscar
      // otra opción si una nueva lectura comprueba que el turno original sigue intacto.
      if (e instanceof SmileApiError && e.status === 409 && e.code === "slot_unavailable") {
        const latest = await scAppointment(client, id);
        if (!cancelledInSmile(latest) && latest.patient_id === remote.patient_id
          && latest.box_id === remote.box_id && sameProfessionals(latest.professional_ids, remote.professional_ids)
          && sameInstant(latest.start_date, remote.start_date) && sameInstant(latest.end_date, remote.end_date)) {
          throw new SlotUnavailable(smileErrorText(e));
        }
      }
      throw e;
    }
  }
  await verifyNewAppointment(tx, client, target, id, remote.patient_id, false);
  await tx`
    update appointments set status = 'reprogramado', cancelled_at = now(), cancelled_via = ${request.via},
      external_id = null, smile_management = null, smile_sync = 'ok', smile_error = null where id = ${row.id}`;
  const [after] = await tx<Appointment[]>`
    insert into appointments (clinic_id, patient_id, appointment_type_id, professional_id, second_professional_id, starts_at, ends_at, status,
      source, notes, title, coverage, external_id, external_status, smile_sync, smile_reply_phone,
      consultation_reason, consultation_categories, patient_first_visit, smile_booking_notes, smile_booking_notes_pending)
    values (${row.clinic_id}, ${row.patient_id}, ${row.appointment_type_id}, ${request.professionalId}, ${row.second_professional_id}, ${request.startsAt}, ${request.endsAt},
      'confirmado', ${request.replyPhone ? request.via : row.source}, ${row.notes}, ${row.title}, ${request.coverage},
      ${row.external_id}, ${row.external_status}, 'ok', ${request.replyPhone},
      ${row.consultation_reason}, ${row.consultation_categories}, ${row.patient_first_visit},
      ${row.smile_booking_notes}, ${row.smile_booking_notes_pending}) returning *`;
  await tx`update appointments set replaced_by = ${after.id} where id = ${row.id}`;
  await tx`update waitlist set appointment_id = ${after.id} where appointment_id = ${row.id} and status in ('activa', 'ofrecida')`;
  await logChange(tx, row, "mover", "hecho", { request: { appointment_id: id, ...payload }, before: remote });
  await finishManagementNotice(tx, row, request,
    `Reprogramación confirmada. Tu turno quedó para el ${describe(target)}.`, "smile_confirmado", after.id);
  return { before, after, request };
}

async function managedConfirmationEffects({ before, after, request }: ManagedEffect) {
  const [patient] = await sql<Patient[]>`select * from patients where id = ${before.patient_id}`;
  if (!patient) return;
  if (request.operation === "mover") {
    await notifyN8n("turno.reprogramado", { clinic_id: before.clinic_id, before, after, patient });
    if (request.replyPhone) await queueAppointmentNotice(before.clinic_id, "movido", { ids: [after.id], beforeId: before.id });
  } else {
    await notifyN8n("turno.cancelado", { clinic_id: before.clinic_id, appointment: before, patient, motivo: request.reason, cancelado_por: request.via === "panel" ? "clinica" : "paciente" });
    if (request.replyPhone) await queueAppointmentNotice(before.clinic_id, "cancelado", { ids: [before.id], reason: request.reason });
  }
  // Los pedidos de los pacientes ofrecen el horario liberado por el flujo habitual de lista de espera.
  if (request.via !== "panel") {
    const [{ offerFreedSlot }, { getClinic }] = await Promise.all([import("./agent/service"), import("./clinic")]);
    await offerFreedSlot(await getClinic(before.clinic_id), before);
  }
}

export async function pushPendingSmile(clinicId: string, appointmentId?: string): Promise<Record<string, number | string>> {
  const conn = await getSmileApiConnection(clinicId);
  if (!conn?.api_key_encrypted || !WRITE_MODES.includes(conn.api_mode)) return { omitido: "La escritura está apagada." };
  if (conn.api_retry_at && Date.parse(conn.api_retry_at) > Date.now()) {
    if (!appointmentId) await whilePaused(clinicId, conn.api_retry_at);
    return { reintentar_en: conn.api_retry_at };
  }
  const pending = await sql<Array<{ id: string }>>`
    select id from appointments
    where clinic_id = ${clinicId} and smile_sync in ('pendiente', 'error')
      and smile_attempts < case when smile_deferred or smile_management is not null then ${DEFERRED_ATTEMPTS}::int else ${MAX_ATTEMPTS}::int end
      and (smile_retry_at is null or smile_retry_at <= now())
      ${appointmentId ? sql`and id = ${appointmentId} and (smile_deferred or smile_management is not null)` : sql``}
      ${conn.api_writes_paused ? sql`and ((smile_deferred and status = 'pendiente') or smile_management is not null)` : sql``}
    order by ((smile_deferred and status = 'pendiente') or smile_management is not null) desc, created_at limit 20`;
  const result: { ok: number; sombra: number; revisar: number; error: number; frenado?: string; confirmaciones?: number; pacientes_actualizados?: number } = { ok: 0, sombra: 0, revisar: 0, error: 0 };
  let pauseReason = conn.api_writes_paused;
  for (const { id } of pending) {
    const outcome = await retryTransaction(() => sql.begin(async (tx): Promise<Outcome | RateLimited | null> => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
      const current = await getSmileApiConnection(clinicId, tx);
      if (current?.api_mode !== conn.api_mode || current.api_key_encrypted !== conn.api_key_encrypted) return null;
      if (current.api_retry_at && Date.parse(current.api_retry_at) > Date.now()) {
        return { status: "espera", retryAt: current.api_retry_at };
      }
      pauseReason = current.api_writes_paused;
      if (!pauseReason) {
        const [{ n }] = await tx<Array<{ n: number }>>`
          select count(*)::int as n from smile_connect_changes
          where clinic_id = ${clinicId} and status = 'hecho' and action not in ('confirmar', 'editar_paciente') and created_at > now() - interval '1 hour'`;
        if (n >= MAX_WRITES_PER_HOUR) {
          pauseReason = `Se frenó la escritura en Smile Connect: hubo ${n} cambios en la última hora. Revisá el registro y reanudala.`;
          await tx`update smile_connect_connections set api_writes_paused = ${pauseReason} where clinic_id = ${clinicId}`;
        }
      }
      await tx`select set_config('turnia.smile_quiet', 'on', true)`;
      const row = await pendingRow(tx, id, true);
      if (!row) return null;
      const [due] = await tx`select 1 from appointments where id = ${id} and (smile_retry_at is null or smile_retry_at <= now())`;
      if (!due) return null;
      const deferred = row.smile_deferred && row.status === "pendiente";
      const management = row.smile_management;
      if (pauseReason && !deferred && !management) return null;
      try {
        if (pauseReason) throw new Review(pauseReason);
        const client = clientFor(current, undefined, tx, { forWrites: true });
        if (management) {
          if (!writesEnabledOnServer() || current.api_mode !== "completa") throw new Review("La gestión en Smile Connect está deshabilitada.");
          return { status: "ok", managed: await processSmileManagement(tx, client, row, management, current.api_two_professionals) } as Outcome;
        }
        const out = await processRow(tx, current, client, row);
        if (deferred) {
          if (out.status !== "ok") throw new Review("El horario pedido ya pasó o Smile Connect no lo confirmó.");
          await finishDeferredBooking(tx, row, "confirmed");
          return { ...out, confirmed: row };
        }
        await tx`
          update appointments set smile_sync = ${out.status === "nada" ? null : "ok"}, smile_error = null
          where id = ${row.id}`;
        return out;
      } catch (e) {
        // Un error SQL deja la transacción abortada. Se revierte y se reintenta entera afuera.
        if (pgErrorCode(e)) throw e;
        // El proveedor pudo aplicar el cambio antes de limitar la lectura de verificación.
        // La espera es de la clínica y no consume un intento de la operación.
        if ((e instanceof SmileApiError && e.status === 429) || e instanceof SmileBudgetError) {
          const retryAt = new Date();
          if (e instanceof SmileBudgetError) {
            retryAt.setUTCHours(24, 0, 0, 0);
          } else {
            retryAt.setTime(smileRetryAt(e.retryAfter, SMILE_RATE_LIMIT_WAIT_SECONDS).getTime());
          }
          const until = retryAt.toISOString();
          await tx`update smile_connect_connections set api_retry_at = ${until} where clinic_id = ${clinicId}`;
          await tx`update appointments set smile_sync = 'pendiente', smile_error = ${smileErrorText(e)} where id = ${row.id}`;
          return { status: "espera", retryAt: until };
        }
        const review = e instanceof Review || (e instanceof SmileApiError && !e.transient)
          || ((deferred || management) && row.smile_attempts + 1 >= DEFERRED_ATTEMPTS);
        const message = (e instanceof Review ? e.message : smileErrorText(e)).slice(0, 300);
        const transient = e instanceof SmileApiError && e.transient;
        const retryAt = !review && transient
          ? new Date(Date.now() + [3, 15, 60, 120, 300, 600, 600][Math.min(row.smile_attempts, 6)] * 1000).toISOString()
          : null;
        await tx`
          update appointments set smile_sync = ${review ? "revisar" : "error"}, smile_error = ${message}, smile_attempts = smile_attempts + 1,
            smile_retry_at = ${retryAt}
          where id = ${row.id}`;
        if (transient && !review) await logChange(tx, row,
          management?.operation ?? (row.status === 'cancelado' ? 'cancelar' : row.external_id ? 'mover' : 'crear'), 'error',
          { error: message, request: e.operation, result: { retry_at: retryAt, attempt: row.smile_attempts + 1 } });
        if (transient && !review && row.smile_attempts === 2 && (deferred || management)) {
          await noticeReview(tx, row, `Smile Connect sigue sin confirmar el pedido del ${describe(row)}. Turnia continuará reintentando y verificará si ya existe antes de escribir. ${message}`);
        }
        if (review) {
          await logChange(tx, row, management?.operation ?? (row.status === "cancelado" ? "cancelar" : row.external_id ? "mover" : "crear"),
            "revisar", { error: message, ...(management && { request: management }) });
          if (management) {
            await tx`update appointments set smile_management = null where id = ${row.id}`;
            if (e instanceof SlotUnavailable) {
              await tx`update appointments set smile_sync = 'ok', smile_error = null where id = ${row.id}`;
              await retractEarlyNotices(tx, row.id, `El horario pedido ya estaba ocupado en Smile Connect: el turno sigue el ${describe(row)}.`);
              await finishManagementNotice(tx, row, management,
                "Ese horario ya no está disponible. El turno original sigue reservado. Respondé este mensaje si querés buscar otro horario.", "smile_paciente");
            } else {
              const detail = management.operation === "mover" ? `Horario solicitado: ${humanSlot(new Date(management.startsAt), row.timezone)}. ` : "";
              await tx`
                insert into tasks (clinic_id, patient_id, type, title, details)
                values (${row.clinic_id}, ${row.patient_id}, 'derivacion_humana', 'Revisar cambio de turno en Smile Connect',
                  ${`Pedido de ${management.operation} el turno ${row.id}. ${detail}${message}`})`;
              await finishManagementNotice(tx, row, management, "Recepción ya tiene tu pedido para revisarlo. Te avisarán cuando quede resuelto.", "smile_paciente");
              if (management.via !== "panel") await noticeReview(tx, row, message);
            }
          } else if (deferred) {
            await finishDeferredBooking(tx, row, e instanceof SlotUnavailable ? "occupied" : "review", message);
            if (e instanceof SlotUnavailable) await retractEarlyNotices(tx, row.id, `Ese horario ya estaba ocupado en Smile Connect: el turno del ${describe(row)} no se dio. ${row.smile_reply_phone ? "Al paciente se le avisa por WhatsApp." : "Hay que avisarle al paciente."}`);
            if (row.source !== "panel" && !(e instanceof SlotUnavailable)) await noticeReview(tx, row, message);
          } else await noticeReview(tx, row, message);
        }
        return { status: review ? "revisar" : "error", message, ...(retryAt && { retryAt }) } as Outcome;
      }
    }));
    if (!outcome) continue;
    if (outcome.status === "espera") {
      if (!appointmentId) await whilePaused(clinicId, outcome.retryAt);
      return { ...result, reintentar_en: outcome.retryAt };
    }
    if (outcome.confirmed) await deferredConfirmationEffects(outcome.confirmed).catch((e) =>
      console.error("Avisar sobre el turno confirmado en Smile Connect", e));
    if (outcome.managed) await managedConfirmationEffects(outcome.managed).catch((e) =>
      console.error("Avisar sobre el cambio confirmado en Smile Connect", e));
    if (outcome.status === "ok") result.ok++;
    if (outcome.status === "sombra") result.sombra++;
    if (outcome.status === "revisar") result.revisar++;
    if (outcome.status === "error") result.error++;
    if (appointmentId && outcome.retryAt) return { ...result, reintentar_en: outcome.retryAt };
  }
  if (pauseReason) result.frenado = pauseReason;
  else if (!appointmentId) {
    // La confirmación al paciente sale antes del trabajo opcional sobre notas.
    await sendPendingNotices(clinicId);
    await refreshBookingNotes(clinicId);
    // Colas aparte (diciembre de 2026): marcar las confirmaciones de los pacientes y pasar los datos que
    // cambiaron en Turnia. Si fallan, no frenan lo demás.
    try {
      const confirmaciones = await pushSmileConfirmations(clinicId);
      const pacientes = await pushSmilePatientUpdates(clinicId);
      if (confirmaciones.hechas || confirmaciones.prueba || confirmaciones.revisar) result.confirmaciones = confirmaciones.hechas + confirmaciones.prueba;
      if (pacientes.hechas || pacientes.prueba || pacientes.revisar) result.pacientes_actualizados = pacientes.hechas + pacientes.prueba;
    } catch (e) {
      console.error("Smile Connect: confirmaciones o datos de pacientes", e instanceof Error ? e.message : e);
    }
    const waiting = await refreshHealthNotes(clinicId, result);
    if (waiting) return { ...result, reintentar_en: waiting.retryAt };
  }
  return result;
}

/** Una pausa de Smile Connect más larga que esto le avisa al paciente que su pedido está demorado. */
const DELAY_NOTICE_AFTER_MS = 15 * 60_000;

/**
 * Smile Connect pidió esperar (429 o cupo diario agotado). Los mensajes ya listos salen igual (no usan
 * Smile Connect) y, si la espera es larga, cada paciente con un pedido pendiente recibe una respuesta:
 * que se recibió, que está demorado y que se le confirma por WhatsApp. Nunca queda sin contestar.
 */
async function whilePaused(clinicId: string, retryAt: string) {
  try {
    if (Date.parse(retryAt) - Date.now() > DELAY_NOTICE_AFTER_MS) await noticeDelayedRequests(clinicId);
    await sendPendingNotices(clinicId);
  } catch (e) {
    console.error("Smile Connect en pausa: avisar a los pacientes", e instanceof Error ? e.message : e);
  }
}

export async function noticeDelayedRequests(clinicId: string): Promise<number> {
  return sql.begin(async (tx) => {
    const rows = await tx<Array<{ id: string; patient_id: string; starts_at: string; smile_reply_phone: string | null;
      smile_deferred: boolean; smile_management: SmileManagement | null; professional: string; timezone: string }>>`
      select a.id, a.patient_id, a.starts_at, a.smile_reply_phone, a.smile_deferred, a.smile_management,
        p.full_name as professional, c.timezone
      from appointments a join professionals p on p.id = a.professional_id join clinics c on c.id = a.clinic_id
      where a.clinic_id = ${clinicId} and a.smile_sync in ('pendiente', 'error') and a.starts_at > now()
        and ((a.smile_deferred and a.status = 'pendiente') or a.smile_management is not null)
        and (a.smile_delay_notice_at is null or a.smile_delay_notice_at < now() - interval '12 hours')
      order by a.created_at limit 20
      for update of a skip locked`;
    let sent = 0;
    for (const row of rows) {
      const when = humanSlot(new Date(row.starts_at), row.timezone);
      const request = row.smile_management;
      const phone = request ? request.replyPhone : row.smile_reply_phone;
      const what = !request
        ? `Recibimos tu pedido de turno para el ${when} con ${row.professional}.`
        : request.operation === "cancelar"
          ? `Recibimos tu pedido para cancelar el turno del ${when} con ${row.professional}.`
          : `Recibimos tu pedido para pasar el turno del ${when} al ${humanSlot(new Date(request.startsAt), row.timezone)}.`;
      await tx`update appointments set smile_delay_notice_at = now() where id = ${row.id}`;
      if (!request) {
        // Se cierra sola si el turno se confirma (finishDeferredBooking).
        await tx`
          insert into tasks (clinic_id, patient_id, type, title, details)
          select ${clinicId}, ${row.patient_id}, 'derivacion_humana', 'Revisar turno en Smile Connect',
            ${`Pedido ${row.id} para ${when} con ${row.professional}. Smile Connect está demorado: Turnia lo sigue intentando y al paciente ya se le avisó.`}
          where not exists (select 1 from tasks where clinic_id = ${clinicId} and title = 'Revisar turno en Smile Connect'
            and status in ('abierta', 'en_curso') and details like ${`Pedido ${row.id} %`})`;
      }
      if (!phone) continue;
      await tx`
        insert into clinic_notices (clinic_id, phone, kind, appointment_id, body)
        values (${clinicId}, ${phone}, 'smile_paciente', ${row.id},
          ${`${what} La agenda del consultorio está demorada y todavía no lo pudimos confirmar. Recepción ya lo tiene y te confirmamos por este WhatsApp en cuanto quede.\n\nNo hace falta que vuelvas a escribir.`})`;
      sent++;
    }
    if (rows.length) {
      const [clinic] = await tx<Array<{ name: string }>>`select name from clinics where id = ${clinicId}`;
      const ids = rows.map((r) => r.id).sort().join(",");
      alertAdminLater(`smile-demora:${clinicId}:${createHash("sha256").update(ids).digest("hex").slice(0, 16)}`, adminAlertText("Smile Connect demorado: pedidos de pacientes esperando", [
        `Clínica: ${clinic?.name ?? clinicId}`,
        `Pedidos: ${rows.length}. Turnia los sigue intentando y a los pacientes ya se les avisó que están demorados.`,
        ...rows.slice(0, 5).map((r) => `- ${humanSlot(new Date(r.starts_at), r.timezone)} con ${r.professional}${r.smile_management ? ` (${r.smile_management.operation})` : ""}`),
      ]));
    }
    return sent;
  });
}

/**
 * Recupera notas omitidas por un alta básica. Cola propia: sus fallos no vuelven a reservar,
 * no cambian la confirmación y no generan alertas técnicas ni mensajes al paciente.
 */
async function refreshBookingNotes(clinicId: string) {
  const pending = await sql<Array<{ id: string }>>`
    select id from appointments where clinic_id = ${clinicId} and smile_booking_notes_pending
      and smile_booking_notes_attempts < ${MAX_ATTEMPTS} and smile_sync = 'ok' and smile_management is null
      and (smile_booking_notes_retry_at is null or smile_booking_notes_retry_at <= now())
      and source <> 'smile_connect' and external_id ~ '^sc:[0-9]+$' and status = 'confirmado' and starts_at > now()
    order by starts_at limit 3`;
  for (const { id } of pending) {
    await sql.begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
      const conn = await getSmileApiConnection(clinicId, tx);
      if (!conn?.api_key_encrypted || conn.api_mode !== 'completa' || !conn.api_supports_notes
        || conn.api_writes_paused || !writesEnabledOnServer()) return;
      if (conn.api_retry_at && Date.parse(conn.api_retry_at) > Date.now()) return;
      const row = await pendingRow(tx, id, true, true);
      if (!row || !row.smile_booking_notes_pending || row.status !== 'confirmado' || row.smile_management
        || row.smile_booking_notes_attempts >= MAX_ATTEMPTS) return;
      // El lock de clínica serializa trabajadores; revalidar también el plazo bajo ese lock.
      const [due] = await tx`select 1 from appointments where id = ${id}
        and (smile_booking_notes_retry_at is null or smile_booking_notes_retry_at <= now())`;
      if (!due) return;
      const done = () => tx`update appointments set smile_booking_notes_pending = false,
        smile_booking_notes_error = null, smile_booking_notes_retry_at = null where id = ${id}`;
      const scId = scIdOf(row.external_id);
      // Los turnos anteriores a guardar la nota (11/12/2026) la arman ahora, con los datos del turno.
      if (!row.smile_booking_notes || row.smile_booking_notes.length > SMILE_NOTES_MAX) {
        row.smile_booking_notes = (await bookingNote(tx, row)).trim() || null;
        await tx`update appointments set smile_booking_notes = ${row.smile_booking_notes} where id = ${id}`;
      }
      if (!scId || !row.smile_booking_notes) { await done(); return; }
      const client = clientFor(conn, undefined, tx, { forWrites: true });
      try {
        const sc = await scAppointment(client, scId);
        if (cancelledInSmile(sc)) { await done(); return; }
        if (!sameInstant(sc.start_date, row.starts_at) || !sameInstant(sc.end_date, row.ends_at)) {
          throw new Error('El turno cambió en Smile Connect. Se espera a la sincronización antes de completar la nota.');
        }
        if (!(await belongsToPatient(tx, row, sc)) || sc.professional_ids.length !== 1
          || sc.professional_ids[0] !== row.smile_professional_id || sc.box_id !== row.smile_box_id) {
          throw new Review('Los datos del turno cambiaron en Smile Connect. La nota no se tocó.');
        }
        // Ya la tiene, o recepción escribió su propio motivo: no hay nada que cargar.
        if (!lacksBookingNote(sc.notes, row.smile_booking_notes)) { await done(); return; }
        let notes: string;
        try { notes = withBookingNote(sc.notes ?? null, row.smile_booking_notes); }
        catch (e) { throw new Review(e instanceof Error ? e.message : 'La nota necesita revisión.'); }
        if (notes === (sc.notes ?? '')) { await done(); return; }
        const [{ n }] = await tx<Array<{ n: number }>>`select count(*)::int as n from smile_connect_changes
          where clinic_id = ${clinicId} and status = 'hecho' and action not in ('confirmar', 'editar_paciente') and created_at > now() - interval '1 hour'`;
        if (n >= MAX_WRITES_PER_HOUR) return;
        // La API exige los horarios incluso al editar una nota. No reenviar una foto vieja:
        // comprobar otra vez justo antes, y verificar la escritura después. No hay CAS en SC.
        const fresh = await scAppointment(client, scId);
        const snapshot = (a: ScAppointment) => JSON.stringify([a.patient_id, a.professional_ids, a.box_id,
          a.start_date, a.end_date, a.notes ?? '', a.service_id ?? null, cancelledInSmile(a)]);
        if (snapshot(fresh) !== snapshot(sc)) throw new Error('El turno cambió mientras se completaba la nota. Se reintentará con los datos actuales.');
        const body = { professional_id: sc.professional_ids[0], box_id: sc.box_id!,
          start_date: sc.start_date, end_date: sc.end_date, notes,
          ...(sc.service_id != null && { service_id: sc.service_id }) };
        const changed = await scRescheduleAppointment(client, scId, body);
        const verified = await scAppointment(client, scId);
        if (!matchesNewAppointment(verified, row, sc.patient_id) || cancelledInSmile(verified)
          || verified.notes !== notes) throw new Error('Smile Connect todavía no confirmó la nota con el mismo turno. Se verificará de nuevo.');
        await logChange(tx, row, 'notas', 'hecho', { request: { appointment_id: scId, ...body }, before: sc, result: changed });
        await done();
      } catch (e) {
        if (e instanceof SmileBudgetError || (e instanceof SmileApiError && e.status === 429)) {
          const retryAt = new Date();
          if (e instanceof SmileBudgetError) retryAt.setUTCHours(24, 0, 0, 0);
          else retryAt.setTime(smileRetryAt(e.retryAfter, SMILE_RATE_LIMIT_WAIT_SECONDS).getTime());
          await tx`update smile_connect_connections set api_retry_at = ${retryAt} where clinic_id = ${clinicId}`;
          return;
        }
        // 409: Smile Connect ya no acepta cambios en ese horario (por ejemplo, el consultorio bloqueó el día):
        // reintentar no sirve. Hay que revisar el turno y cargar la nota a mano.
        const noEdit = e instanceof SmileApiError && e.status === 409;
        const attempts = e instanceof Review || noEdit ? MAX_ATTEMPTS : row.smile_booking_notes_attempts + 1;
        const message = (e instanceof Review ? e.message
          : noEdit ? 'Smile Connect no acepta cambios en el horario de este turno (¿el día está bloqueado?). Revisá el turno y cargá la nota a mano.' : smileErrorText(e)).slice(0, 600);
        await tx`update appointments set smile_booking_notes_attempts = ${attempts}, smile_booking_notes_error = ${message},
          smile_booking_notes_retry_at = ${new Date(Date.now() + Math.min(60, 5 * 2 ** (attempts - 1)) * 60000)} where id = ${id}`;
        if (attempts >= MAX_ATTEMPTS) {
          await logChange(tx, row, 'notas', 'revisar', { error: message });
          await alertMissingNote(tx, row, scId, row.smile_booking_notes, message);
        }
      }
    });
  }
}

/** La línea de la ficha de salud que Turnia mandó por última vez en la nota de ese turno. */
async function lastSentHealthLine(tx: TransactionSql, appointmentId: string): Promise<string | null> {
  const sent = await tx<Array<{ notes: string | null }>>`
    select request->>'notes' as notes from smile_connect_changes
    where appointment_id = ${appointmentId} and action in ('crear', 'notas') and status = 'hecho' and request ? 'notes'
    order by created_at desc limit 5`;
  for (const { notes } of sent) {
    const line = healthLineOf(notes);
    if (line) return line;
  }
  return null;
}

/**
 * La ficha de salud se completa casi siempre después de dar el turno (Sofi la ofrece al confirmarlo).
 * En los próximos turnos que dio Turnia y ya están en Smile Connect, se suma esa línea a la nota:
 * de a uno, verificando antes que el turno siga igual, y sin borrar nada de lo que escribió recepción.
 */
async function refreshHealthNotes(
  clinicId: string,
  result: { ok: number; sombra: number; revisar: number; error: number },
): Promise<RateLimited | null> {
  const pending = await sql<Array<{ id: string }>>`
    select id from appointments
    where clinic_id = ${clinicId} and smile_notes_refresh and smile_sync = 'ok' and source <> 'smile_connect'
      and external_id ~ '^sc:[0-9]+$' and status in ('confirmado', 'pendiente') and starts_at > now()
    order by starts_at limit 10`;
  for (const { id } of pending) {
    const outcome = await sql.begin(async (tx): Promise<Outcome | RateLimited | null> => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
      const conn = await getSmileApiConnection(clinicId, tx);
      // Sumar a la nota es cambiar un turno: solo en el modo que mueve y cancela, y con notas en la API.
      if (!conn?.api_key_encrypted || conn.api_mode !== "completa" || !conn.api_supports_notes || conn.api_writes_paused) return null;
      if (conn.api_retry_at && Date.parse(conn.api_retry_at) > Date.now()) return { status: "espera", retryAt: conn.api_retry_at };
      const [{ n }] = await tx<Array<{ n: number }>>`
        select count(*)::int as n from smile_connect_changes
        where clinic_id = ${clinicId} and status = 'hecho' and action not in ('confirmar', 'editar_paciente') and created_at > now() - interval '1 hour'`;
      if (n >= MAX_WRITES_PER_HOUR) return null;
      await tx`select set_config('turnia.smile_quiet', 'on', true)`;
      const row = await pendingRow(tx, id, true, true);
      if (!row) return null;
      const done = () => tx`update appointments set smile_notes_refresh = false where id = ${row.id}`;
      const scId = scIdOf(row.external_id);
      const line = healthNoteLine(await latestHealth(tx, row.patient_id));
      if (!scId || !line) {
        await done();
        return { status: "nada" };
      }
      const client = clientFor(conn, undefined, tx, { forWrites: true });
      try {
        let sc: ScAppointment;
        try {
          sc = await scAppointment(client, scId);
        } catch (e) {
          if (e instanceof SmileApiError && e.status === 404) {
            await done();
            return { status: "nada" };
          }
          throw e;
        }
        if (cancelledInSmile(sc)) {
          await done();
          return { status: "nada" };
        }
        // Si recepción lo movió, se espera a que la sincronización lo traiga a Turnia.
        if (!sameInstant(sc.start_date, row.starts_at) || !sameInstant(sc.end_date, row.ends_at)) return null;
        if (!(await belongsToPatient(tx, row, sc))) throw new Review("En Smile Connect ese turno figura a nombre de otro paciente. No se tocó.");
        if (sc.professional_ids.length !== 1) throw new Review("En Smile Connect ese turno tiene dos profesionales: la nota no se tocó.");
        const boxId = sc.box_id ?? row.smile_box_id;
        if (!boxId) throw new Review("El turno no tiene consultorio en Smile Connect: la nota no se tocó.");
        if ((sc.notes ?? "").split("\n").some((l) => l.trim() === line)) {
          await done();
          return { status: "nada" };
        }
        const notes = withHealthLine(sc.notes ?? null, line, await lastSentHealthLine(tx, row.id));
        if (notes === null) throw new Review("La nota del turno en Smile Connect no tiene lugar para la ficha de salud.");
        const body = {
          professional_id: sc.professional_ids[0], box_id: boxId, start_date: sc.start_date, end_date: sc.end_date, notes,
          ...(sc.service_id != null && { service_id: sc.service_id }),
        };
        const request = { appointment_id: scId, ...body };
        if (!writesEnabledOnServer()) {
          await logChange(tx, row, "notas", "sombra", { request, before: sc });
          await done();
          return { status: "sombra" };
        }
        const changed = await scRescheduleAppointment(client, scId, body);
        await logChange(tx, row, "notas", "hecho", { request, before: sc, result: changed });
        await done();
        return { status: "ok" };
      } catch (e) {
        if ((e instanceof SmileApiError && e.status === 429) || e instanceof SmileBudgetError) {
          const retryAt = new Date();
          if (e instanceof SmileBudgetError) retryAt.setUTCHours(24, 0, 0, 0);
          else retryAt.setTime(smileRetryAt(e.retryAfter, SMILE_RATE_LIMIT_WAIT_SECONDS).getTime());
          const until = retryAt.toISOString();
          await tx`update smile_connect_connections set api_retry_at = ${until} where clinic_id = ${clinicId}`;
          return { status: "espera", retryAt: until };
        }
        // Una falla pasajera se reintenta en la próxima vuelta; lo demás queda para recepción.
        if (!(e instanceof Review) && !(e instanceof SmileApiError && !e.transient)) return { status: "error", message: smileErrorText(e) };
        const message = (e instanceof Review ? e.message : smileErrorText(e)).slice(0, 300);
        await logChange(tx, row, "notas", "revisar", { error: message });
        await done();
        await noticeReview(tx, row, `No se pudo sumar la ficha de salud al turno del ${describe(row)}. ${message}\nSumala a mano: ${line}`);
        return { status: "revisar", message };
      }
    });
    if (!outcome) continue;
    if (outcome.status === "espera") return outcome;
    if (outcome.status === "ok") result.ok++;
    if (outcome.status === "sombra") result.sombra++;
    if (outcome.status === "revisar") result.revisar++;
    if (outcome.status === "error") result.error++;
  }
  return null;
}

/** El pedido ya está en Postgres. Si la ejecución se corta, lo recoge el próximo cron. */
/** Escribe en Smile Connect un pedido recién hecho, con un reintento corto si el proveedor pide esperar. */
async function pushBooking(clinicId: string, appointmentId: string): Promise<Record<string, number | string>> {
  let outcome = await pushPendingSmile(clinicId, appointmentId);
  const retryIn = typeof outcome.reintentar_en === "string"
    ? Date.parse(outcome.reintentar_en) - Date.now()
    : outcome.error ? 3_000 : null;
  if (retryIn !== null && retryIn <= (outcome.error ? 5_000 : MAX_INLINE_RETRY_MS)) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, retryIn)));
    outcome = await pushPendingSmile(clinicId, appointmentId);
  }
  return outcome;
}

async function afterBooking(clinicId: string, outcome: Record<string, number | string>) {
  await Promise.allSettled([sendPendingNotices(clinicId), ...(outcome.ok ? [syncPendingCalendar(clinicId)] : [])]);
  await refreshBookingNotes(clinicId);
}

export function processSmileBookingLater(clinicId: string, appointmentId: string): void {
  try {
    after(async () => afterBooking(clinicId, await pushBooking(clinicId, appointmentId)));
  } catch {
    // Fuera de una petición, se procesa con la automatización de calendario.
  }
}

/** Reabre únicamente una reserva diferida para verificarla con las mismas claves idempotentes. */
export async function retrySmileBooking(clinicId: string, appointmentId: string): Promise<boolean> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
    const conn = await getSmileApiConnection(clinicId, tx);
    if (!conn || !writesEnabledOnServer() || !isLiveSmileMode(conn.api_mode) || conn.api_writes_paused) {
      throw new Error('La escritura de Smile Connect no está disponible. Revisá el estado de la conexión.');
    }
    const [row] = await tx`select status, smile_sync, smile_deferred, smile_management, starts_at from appointments
      where id = ${appointmentId} and clinic_id = ${clinicId} for update`;
    if (!row || row.status !== 'pendiente' || !row.smile_deferred || row.smile_management || Date.parse(row.starts_at) <= Date.now()) {
      throw new Error('Solo se puede reintentar una reserva pendiente, futura y sin otra gestión en curso.');
    }
    if (!['error', 'revisar'].includes(row.smile_sync)) return false;
    await tx`update appointments set smile_sync = 'pendiente', smile_attempts = 0, smile_retry_at = null
      where id = ${appointmentId} and clinic_id = ${clinicId}`;
    return true;
  });
}

/**
 * Por chat: escribe el pedido ya y espera hasta `waitMs` el resultado, para que Sofi lo conteste en el
 * mismo mensaje. Si no llega a tiempo, sigue solo. Los avisos salen después de responder, así Sofi
 * alcanza a marcar los que ya le dijo al paciente (`noticesToldInChat`). Devuelve si terminó a tiempo.
 */
export async function settleSmileBooking(clinicId: string, appointmentId: string, waitMs: number): Promise<boolean> {
  const work = pushBooking(clinicId, appointmentId).catch((e): Record<string, number | string> => {
    console.error("Smile Connect: no se pudo escribir el pedido", e instanceof Error ? e.message : e);
    return { error: 1 };
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inTime = await Promise.race([
    work.then(() => true),
    new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), waitMs); }),
  ]);
  clearTimeout(timer);
  try {
    after(async () => afterBooking(clinicId, await work));
  } catch {
    // Fuera de una petición, los avisos los manda la automatización de calendario.
  }
  return inTime;
}

/** Después de guardar la ficha de salud: la suma a las notas en Smile Connect sin esperar la automatización. */
export function processSmileNotesLater(clinicId: string): void {
  try {
    after(async () => {
      await pushPendingSmile(clinicId);
      await sendPendingNotices(clinicId);
    });
  } catch {
    // Fuera de una petición, lo hace la automatización de cada 10 minutos.
  }
}

/** Reanuda la escritura frenada (desde el panel, después de revisar el registro). */
export async function resumeSmileWrites(clinicId: string): Promise<void> {
  await sql`update smile_connect_connections set api_writes_paused = null where clinic_id = ${clinicId}`;
}

export type SmileChange = {
  id: string;
  appointment_id: string | null;
  action: string;
  status: string;
  request: unknown;
  before: unknown;
  result: unknown;
  error: string | null;
  created_at: string;
};

export async function recentSmileChanges(clinicId: string, limit = 15): Promise<SmileChange[]> {
  return [...(await sql<SmileChange[]>`
    select id, appointment_id, action, status, request, before, result, error, created_at
    from smile_connect_changes where clinic_id = ${clinicId} order by created_at desc limit ${limit}`)];
}

export async function smileReviewList(clinicId: string) {
  return [...(await sql<Array<{ id: string; starts_at: string; smile_error: string | null; patient: string | null; status: string }>>`
    select a.id, a.starts_at, a.smile_error, p.full_name as patient, a.status
    from appointments a join patients p on p.id = a.patient_id
    where a.clinic_id = ${clinicId} and a.smile_sync in ('revisar', 'error')
    order by a.starts_at limit 30`)];
}

/** Ya se resolvió a mano en Smile Connect: sale de la lista. */
export async function dismissSmileReview(clinicId: string, appointmentId: string): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`select set_config('turnia.smile_quiet', 'on', true)`;
    await tx`update appointments set smile_sync = null, smile_error = null where id = ${appointmentId}
      and clinic_id = ${clinicId} and status <> 'pendiente'`;
  });
}
