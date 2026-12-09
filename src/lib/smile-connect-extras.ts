import "server-only";
import { after } from "next/server";
import { json, pgErrorCode, sql, type TransactionSql } from "./db";
import { scAppointment, scConfirmAppointment, scPatient, scUpdatePatient, SmileApiError, smileErrorText, type ScPatient } from "./smile-connect-api";
import { clientFor, getSmileApiConnection, SmileBudgetError, WRITE_MODES, writesEnabledOnServer, type SmileApiConnection } from "./smile-connect-link";
import { smilePatientPatch, smileSeenOf, type SmileSeen, type TurniaPatientData } from "./smile-connect-patient-patch";

// Lo que sumó la API de Smile Connect en diciembre de 2026, a pedido de Turnia. Cada cosa se prende por
// separado en el panel (apagadas por defecto) y sigue el modo de la conexión: en «Escritura de prueba»,
// o sin SMILE_CONNECT_WRITES=on, solo se anota lo que se haría.
// - Confirmaciones: cuando el paciente le confirma a Sofi que va (confirmar_turno), se marca en el turno
//   de Smile Connect («Confirmado»), para que recepción lo vea en su agenda.
// - Datos del paciente: lo que cambia en Turnia de un paciente que ya está en Smile Connect se pasa allá
//   con las reglas de src/lib/smile-connect-patient-patch.ts (nunca pisa lo que corrigió recepción).
// Las dos son colas aparte de la de turnos: no usan la reserva de lecturas para confirmar turnos, no
// cuentan para el freno de escrituras por hora y un problema acá nunca avisa al paciente ni frena a Sofi.

const MAX_ATTEMPTS = 5;
const RATE_LIMIT_WAIT_SECONDS = 60;
/** Por hora y clínica. Los pacientes confirman en tanda después de los recordatorios: tope más alto que las altas. */
const MAX_CONFIRMATIONS_PER_HOUR = 60;
const MAX_PATIENT_UPDATES_PER_HOUR = 30;
const ACTIVE = ["confirmado", "pendiente"];

/** No se reintenta: queda anotado para revisar. */
class Final extends Error {}

const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);
const backoff = (attempts: number) => new Date(Date.now() + [1, 5, 15, 60, 120][Math.min(attempts, 4)] * 60_000).toISOString();

/** ¿Se escribe de verdad, se anota como prueba o no corre ahora? */
function extrasMode(conn: SmileApiConnection | null): "real" | "sombra" | null {
  if (!conn?.api_key_encrypted || !WRITE_MODES.includes(conn.api_mode) || conn.api_writes_paused) return null;
  if (conn.api_retry_at && Date.parse(conn.api_retry_at) > Date.now()) return null;
  return writesEnabledOnServer() && conn.api_mode !== "sombra" ? "real" : "sombra";
}

async function logExtra(
  tx: TransactionSql,
  clinicId: string,
  ids: { appointment_id?: string | null; patient_id?: string | null },
  action: "confirmar" | "editar_paciente",
  status: "hecho" | "sombra" | "revisar",
  data: { request?: unknown; before?: unknown; result?: unknown; error?: string },
) {
  await tx`
    insert into smile_connect_changes (clinic_id, appointment_id, patient_id, action, status, request, before, result, error)
    values (${clinicId}, ${ids.appointment_id ?? null}, ${ids.patient_id ?? null}, ${action}, ${status},
      ${data.request === undefined ? null : json(data.request)}, ${data.before === undefined ? null : json(data.before)},
      ${data.result === undefined ? null : json(data.result)}, ${data.error ?? null})`;
}

async function doneThisHour(tx: TransactionSql, clinicId: string, action: "confirmar" | "editar_paciente") {
  const [{ n }] = await tx<Array<{ n: number }>>`
    select count(*)::int as n from smile_connect_changes
    where clinic_id = ${clinicId} and action = ${action} and status = 'hecho' and created_at > now() - interval '1 hour'`;
  return n;
}

/**
 * Smile Connect pidió esperar (429): vale para toda la clave, como en la cola de turnos. Sin cupo de
 * lecturas para esto: se corta la vuelta sin frenar lo demás (la reserva queda para confirmar turnos).
 * true: cortar la vuelta.
 */
async function mustWait(tx: TransactionSql, clinicId: string, e: unknown): Promise<boolean> {
  if (e instanceof SmileBudgetError) return true;
  if (!(e instanceof SmileApiError) || e.status !== 429) return false;
  const until = new Date(Date.now() + Math.max(1, e.retryAfter ?? RATE_LIMIT_WAIT_SECONDS) * 1000).toISOString();
  await tx`update smile_connect_connections set api_retry_at = ${until} where clinic_id = ${clinicId}`;
  return true;
}

const isFinal = (e: unknown) => e instanceof Final || (e instanceof SmileApiError && !e.transient);

// ── Confirmaciones ───────────────────────────────────────────────────────────

/**
 * El paciente confirmó el turno con Sofi: si la clínica lo pasa a Smile Connect, queda en la cola y se
 * manda enseguida (después de contestar). Solo turnos que ya están en Smile Connect.
 */
export async function queueSmileConfirmation(clinicId: string, appointmentId: string): Promise<boolean> {
  const [marked] = await sql`
    update appointments a set smile_confirm = 'pendiente', smile_confirm_attempts = 0, smile_confirm_retry_at = null, smile_confirm_error = null
    where a.id = ${appointmentId} and a.clinic_id = ${clinicId} and a.external_id ~ '^sc:[0-9]+$'
      and a.smile_confirm is distinct from 'hecho' and a.smile_confirm is distinct from 'pendiente'
      and exists (
        select 1 from smile_connect_connections c
        where c.clinic_id = a.clinic_id and c.api_key_encrypted is not null and c.api_confirmations
          and c.api_mode in ('sombra', 'crear', 'completa'))
    returning a.id`;
  if (!marked) return false;
  after(() => pushSmileConfirmations(clinicId).catch((e) => console.error("Smile Connect: no se pudo marcar la confirmación", e)));
  return true;
}

export async function pushSmileConfirmations(clinicId: string): Promise<{ hechas: number; prueba: number; revisar: number }> {
  const out = { hechas: 0, prueba: 0, revisar: 0 };
  const pending = await sql<Array<{ id: string }>>`
    select id from appointments
    where clinic_id = ${clinicId} and smile_confirm = 'pendiente' and smile_confirm_attempts < ${MAX_ATTEMPTS}
      and (smile_confirm_retry_at is null or smile_confirm_retry_at <= now())
    order by starts_at limit 10`;
  for (const { id } of pending) {
    const stop = await sql.begin(async (tx): Promise<boolean> => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
      const conn = await getSmileApiConnection(clinicId, tx);
      const mode = conn?.api_confirmations ? extrasMode(conn) : null;
      if (!conn || !mode) return true;
      if (mode === "real" && (await doneThisHour(tx, clinicId, "confirmar")) >= MAX_CONFIRMATIONS_PER_HOUR) return true;
      await tx`select set_config('turnia.smile_quiet', 'on', true)`;
      const [row] = await tx<Array<{ id: string; patient_id: string; starts_at: string; ends_at: string; status: string; external_id: string | null;
        smile_confirm_attempts: number; smile_sync: string | null; smile_management: unknown }>>`
        select id, patient_id, starts_at, ends_at, status, external_id, smile_confirm_attempts, smile_sync, smile_management
        from appointments where id = ${id} and smile_confirm = 'pendiente' for update skip locked`;
      if (!row) return false;
      const settle = (state: "hecho" | "sombra" | "revisar" | null, error: string | null = null) =>
        tx`update appointments set smile_confirm = ${state}, smile_confirm_error = ${error}, smile_confirm_retry_at = null where id = ${id}`;
      const scId = /^sc:(\d+)$/.exec(row.external_id ?? "");
      if (!scId || !ACTIVE.includes(row.status) || Date.parse(row.starts_at) <= Date.now()) {
        await settle(null);
        return false;
      }
      // Un cambio del mismo turno que todavía se está escribiendo: la confirmación espera a que termine.
      if (row.smile_management || row.smile_sync === "pendiente" || row.smile_sync === "error") {
        await tx`update appointments set smile_confirm_retry_at = ${backoff(1)} where id = ${id}`;
        return false;
      }
      const client = clientFor(conn, undefined, tx);
      try {
        const sc = await scAppointment(client, Number(scId[1]));
        const [own] = await tx`
          select 1 from patient_external_ids where clinic_id = ${clinicId} and patient_id = ${row.patient_id} and external_id = ${`sc:${sc.patient_id}`}`;
        if (!own) throw new Final("En Smile Connect ese turno figura a nombre de otro paciente: no se marcó la confirmación.");
        if (sc.cancelled || sc.attendance === "Canceled with Notice") {
          await settle(null);
          return false;
        }
        if (!sameInstant(sc.start_date, row.starts_at) || !sameInstant(sc.end_date, row.ends_at)) {
          throw new Final("En Smile Connect el turno está en otro horario: no se marcó la confirmación.");
        }
        // Ya figura confirmado (Smile Connect devuelve «Notified») o ya pasó por el consultorio.
        if (["Notified", "Confirmed", "Attended", "Did not attend"].includes(sc.attendance ?? "")) {
          await settle("hecho");
          return false;
        }
        const request = { appointment_id: sc.appointment_id, attendance: "Confirmed", expected_start_date: sc.start_date, expected_end_date: sc.end_date };
        if (mode === "sombra") {
          await logExtra(tx, clinicId, { appointment_id: id, patient_id: row.patient_id }, "confirmar", "sombra", { request, before: { attendance: sc.attendance } });
          await settle("sombra");
          out.prueba++;
          return false;
        }
        const result = await scConfirmAppointment(client, sc.appointment_id, sc);
        await logExtra(tx, clinicId, { appointment_id: id, patient_id: row.patient_id }, "confirmar", "hecho", { request, before: { attendance: sc.attendance }, result });
        await settle("hecho");
        out.hechas++;
      } catch (e) {
        if (pgErrorCode(e)) throw e;
        if (await mustWait(tx, clinicId, e)) return true;
        const message = (e instanceof Final ? e.message : smileErrorText(e)).slice(0, 300);
        if (isFinal(e) || row.smile_confirm_attempts + 1 >= MAX_ATTEMPTS) {
          await settle("revisar", message);
          await logExtra(tx, clinicId, { appointment_id: id, patient_id: row.patient_id }, "confirmar", "revisar", { error: message });
          out.revisar++;
        } else {
          await tx`update appointments set smile_confirm_attempts = smile_confirm_attempts + 1, smile_confirm_error = ${message},
            smile_confirm_retry_at = ${backoff(row.smile_confirm_attempts)} where id = ${id}`;
        }
      }
      return false;
    });
    if (stop) break;
  }
  return out;
}

// ── Datos del paciente ───────────────────────────────────────────────────────

/** De lo que se manda a Smile Connect, a qué dato de la foto (smile_data) corresponde. */
const SEEN_KEY: Record<string, keyof SmileSeen> = {
  name: "name", surname: "surname", id_number: "id_number", email: "email", phone_country_code: "phone", phone_number: "phone",
  birth_day: "birth_day", sex: "sex", address: "address", medical_insurance_name: "medical_insurance_name",
  medical_insurance_plan: "medical_insurance_plan", medical_insurance_number: "medical_insurance_number",
};

/** ¿Smile Connect quedó con lo que se mandó? */
function applied(body: Record<string, unknown>, after: ScPatient): boolean {
  const fold = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().toLowerCase() : "");
  return Object.entries(body).every(([k, v]) => {
    const now = (after as Record<string, unknown>)[k];
    if (k === "phone_number") return String(now ?? "").replace(/\D/g, "").endsWith(String(v));
    if (k === "phone_country_code") return String(now ?? "").replace(/\D/g, "") === String(v).replace(/\D/g, "");
    return v === null ? !fold(now) : fold(now) === fold(v);
  });
}

export async function pushSmilePatientUpdates(clinicId: string): Promise<{ hechas: number; prueba: number; revisar: number }> {
  const out = { hechas: 0, prueba: 0, revisar: 0 };
  const pending = await sql<Array<{ id: string }>>`
    select id from patients
    where clinic_id = ${clinicId} and smile_push_fields <> '{}' and smile_push_attempts < ${MAX_ATTEMPTS}
      and (smile_push_retry_at is null or smile_push_retry_at <= now())
    order by smile_push_retry_at nulls first, id limit 5`;
  for (const { id } of pending) {
    const stop = await sql.begin(async (tx): Promise<boolean> => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`smile-connect:${clinicId}`}, 0))`;
      const conn = await getSmileApiConnection(clinicId, tx);
      const mode = conn?.api_patient_updates ? extrasMode(conn) : null;
      if (!conn || !mode) return true;
      if (mode === "real" && (await doneThisHour(tx, clinicId, "editar_paciente")) >= MAX_PATIENT_UPDATES_PER_HOUR) return true;
      await tx`select set_config('turnia.smile_quiet', 'on', true)`;
      const [p] = await tx<Array<TurniaPatientData & { id: string; smile_push_fields: string[]; smile_push_attempts: number }>>`
        select id, full_name, dni, email, phone, birth_date::text as birth_date, sex, address, coverage, coverage_plan, member_number,
               smile_push_fields, smile_push_attempts
        from patients where id = ${id} and clinic_id = ${clinicId} and smile_push_fields <> '{}' for update skip locked`;
      if (!p) return false;
      const settle = (error: string | null = null) => tx`
        update patients set smile_push_fields = '{}', smile_push_attempts = 0, smile_push_retry_at = null, smile_push_error = ${error} where id = ${id}`;
      const links = await tx<Array<{ external_id: string; smile_data: SmileSeen | null }>>`
        select external_id, smile_data from patient_external_ids
        where clinic_id = ${clinicId} and patient_id = ${id} and external_id ~ '^sc:[0-9]+$'`;
      if (!links.length) {
        await settle();
        return false;
      }
      const ids = { patient_id: id };
      if (links.length > 1) {
        const message = "La ficha de Turnia está unida a más de un paciente de Smile Connect: no se tocó ninguno.";
        await settle(message);
        await logExtra(tx, clinicId, ids, "editar_paciente", "revisar", { error: message });
        out.revisar++;
        return false;
      }
      const [link] = links;
      const scId = Number(link.external_id.slice(3));
      const client = clientFor(conn, undefined, tx);
      try {
        let current: ScPatient;
        try {
          current = await scPatient(client, scId);
        } catch (e) {
          if (e instanceof SmileApiError && e.status === 404) throw new Final("Ese paciente ya no está en Smile Connect.");
          throw e;
        }
        const patch = smilePatientPatch(p, p.smile_push_fields, current, link.smile_data);
        const skipped = patch.skipped.length ? patch.skipped.map((x) => `${x.campo}: ${x.motivo}`).join(" ") : null;
        const request = { patient_id: scId, ...patch.body };
        if (!Object.keys(patch.body).length) {
          // Nada para mandar: ya estaba igual, o es algo que corrige recepción.
          if (skipped) {
            await logExtra(tx, clinicId, ids, "editar_paciente", "revisar", { request: { patient_id: scId }, error: skipped.slice(0, 600) });
            out.revisar++;
          }
          await settle(skipped?.slice(0, 600) ?? null);
          return false;
        }
        if (mode === "sombra") {
          await logExtra(tx, clinicId, ids, "editar_paciente", "sombra", { request, before: patch.before, ...(skipped && { error: skipped.slice(0, 600) }) });
          await settle(skipped?.slice(0, 600) ?? null);
          out.prueba++;
          return false;
        }
        const result = await scUpdatePatient(client, scId, patch.body);
        const updated = await scPatient(client, scId);
        if (!applied(patch.body, updated)) throw new Error("Smile Connect todavía no muestra los datos que se mandaron. Se vuelve a comprobar.");
        // La foto de lo que se vio allá se actualiza solo en lo que se mandó: si recepción cambió otra cosa,
        // la sincronización la tiene que seguir viendo como un cambio para traerla a Turnia.
        if (link.smile_data) {
          const seen = smileSeenOf(updated);
          const keys = [...new Set(Object.keys(patch.body).map((k) => SEEN_KEY[k]).filter(Boolean))];
          const merged = { ...link.smile_data, ...Object.fromEntries(keys.map((k) => [k, seen[k] ?? null])) };
          await tx`update patient_external_ids set smile_data = ${json(merged)} where clinic_id = ${clinicId} and external_id = ${link.external_id}`;
        }
        await logExtra(tx, clinicId, ids, "editar_paciente", "hecho", { request, before: patch.before, result, ...(skipped && { error: skipped.slice(0, 600) }) });
        await settle(skipped?.slice(0, 600) ?? null);
        out.hechas++;
      } catch (e) {
        if (pgErrorCode(e)) throw e;
        if (await mustWait(tx, clinicId, e)) return true;
        const message = (e instanceof Final ? e.message : smileErrorText(e)).slice(0, 300);
        if (isFinal(e) || p.smile_push_attempts + 1 >= MAX_ATTEMPTS) {
          await settle(message);
          await logExtra(tx, clinicId, ids, "editar_paciente", "revisar", { error: message });
          out.revisar++;
        } else {
          await tx`update patients set smile_push_attempts = smile_push_attempts + 1, smile_push_error = ${message},
            smile_push_retry_at = ${backoff(p.smile_push_attempts)} where id = ${id}`;
        }
      }
      return false;
    });
    if (stop) break;
  }
  return out;
}
