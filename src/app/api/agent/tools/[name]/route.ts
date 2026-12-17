import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { syncCalendarLater } from "@/lib/calendar/sync";
import { readAppointmentAccess } from "@/lib/agent/appointment-access";
import { hasValidSecret } from "@/lib/agent/auth";
import { receptionPhone, technicalErrorMessage } from "@/lib/agent/tool-messages";
import { adminAlertText, alertAdminLater } from "@/lib/admin-alert";
import { contextSchema, currentToolName, getToolDefinition } from "@/lib/agent/tools";
import {
  bookAppointment,
  cancelAppointment,
  checkAvailability,
  confirmAppointment,
  createTask,
  requestTask,
  findPatientByDni,
  isTesterPhone,
  joinWaitlist,
  listPatientAppointments,
  appointmentManagementStatus,
  muteSender,
  registerPatient,
  rescheduleAppointment,
  saveHealthForm,
  updateTask,
  SmileHandoff,
  sourceFromChannel,
  ToolError,
  voidTask,
  type ToolContext,
} from "@/lib/agent/service";
import { agentActivityForStaff, appointmentDetailForStaff, blockAgenda, createPatientForStaff, listOpenTasks, pauseChatForStaff, reactivateChatForStaff, resolveTaskForStaff, searchPatients, viewAgenda, viewWaitlist } from "@/lib/agent/staff-tools";
import { isUuid } from "@/lib/clinic";
import { queueAppointmentNotice, sendNoticesLater, type NoticeKind } from "@/lib/clinic-notices";
import { sql } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { staffForPhone } from "@/lib/staff";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const HANDLERS: Record<string, (ctx: ToolContext, input: any) => Promise<unknown>> = {
  buscar_paciente: findPatientByDni,
  registrar_paciente: registerPatient,
  consultar_disponibilidad: checkAvailability,
  reservar_turno: bookAppointment,
  ver_turnos_paciente: listPatientAppointments,
  consultar_estado_turno: appointmentManagementStatus,
  confirmar_turno: confirmAppointment,
  cancelar_turno: cancelAppointment,
  reprogramar_turno: rescheduleAppointment,
  crear_tarea: requestTask,
  actualizar_tarea: updateTask,
  anular_tarea: voidTask,
  anotar_lista_espera: joinWaitlist,
  guardar_ficha_salud: saveHealthForm,
  silenciar_numero: muteSender,
  // Equipo del consultorio (acceso total por WhatsApp).
  ver_lista_espera: viewWaitlist,
  ver_agenda: viewAgenda,
  detalle_turno: appointmentDetailForStaff,
  turnos_de_sofi: agentActivityForStaff,
  equipo_buscar_pacientes: searchPatients,
  equipo_crear_paciente: createPatientForStaff,
  bloquear_agenda: blockAgenda,
  ver_tareas: listOpenTasks,
  resolver_tarea: resolveTaskForStaff,
  pausar_chat: pauseChatForStaff,
  reactivar_chat: reactivateChatForStaff,
};

const CHANGES_AGENDA = new Set(["reservar_turno", "confirmar_turno", "cancelar_turno", "reprogramar_turno"]);
/** Lo que Sofi cambia en la agenda a pedido de un paciente se le avisa al consultorio por WhatsApp. */
const NOTICE_OF: Record<string, NoticeKind> = { reservar_turno: "nuevo", reprogramar_turno: "movido", cancelar_turno: "cancelado" };
/**
 * Modo prueba (clinics.test_phones): con un tester, lo que cambia la agenda no se ejecuta. Sofi recibe una
 * respuesta simulada que lo dice, así la charla sigue igual que con un paciente, sin tocar la agenda, Smile
 * Connect ni avisar al consultorio.
 */
const SIMULATED_IN_TEST = new Set(["reservar_turno", "confirmar_turno", "cancelar_turno", "reprogramar_turno", "anotar_lista_espera"]);

function simulatedResult(name: string, input: Record<string, unknown>) {
  const done: Record<string, string> = {
    reservar_turno: "reservado",
    confirmar_turno: "confirmado",
    cancelar_turno: "cancelado",
    reprogramar_turno: "movido",
    anotar_lista_espera: "anotado en la lista de espera",
  };
  return {
    ok: true,
    modo_prueba: true,
    turno_id: typeof input.turno_id === "string" ? input.turno_id : `prueba-${Date.now()}`,
    mensaje: `MODO PRUEBA: el turno se da por ${done[name]}, pero la agenda real no se tocó y no se avisó al consultorio. Respondé como lo harías con un paciente real.`,
  };
}

const TEMPORARY_TOOLS = new Set(["ver_turnos_paciente", "consultar_estado_turno", "confirmar_turno", "cancelar_turno", "reprogramar_turno"]);

/**
 * ¿Le escribe alguien del equipo del consultorio? Solo por WhatsApp, donde el número lo garantiza
 * WhatsApp. Alcanza con una de dos señales: el canal que informa ElevenLabs (variable de sistema,
 * que no se puede cambiar desde afuera) o que la conversación la abrió nuestra línea (webhook firmado
 * de WAHA) para ese mismo número. Por teléfono el número de quien llama se puede falsear, y la web
 * no tiene número: ahí nunca hay acceso del equipo.
 */
async function staffOf(clinicId: string, phone: string, channel: string | undefined, conversationId: string | undefined) {
  const normalized = normalizePhone(phone);
  if (!/^\d{8,15}$/.test(normalized)) return null;
  const viaWhatsapp = Boolean(channel?.trim()) && sourceFromChannel(channel, normalized) === "whatsapp";
  if (!viaWhatsapp) {
    if (!conversationId) return null;
    const [chat] = await sql`
      select 1 from channel_conversations
      where clinic_id = ${clinicId} and elevenlabs_conversation_id = ${conversationId} and phone = ${normalized}
        and chat_id ~ '@(c[.]us|lid|s[.]whatsapp[.]net)$'
      limit 1`;
    if (!chat) return null;
  }
  return staffForPhone(clinicId, normalized);
}

export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  if (!hasValidSecret(request)) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }
  // Un agente que todavía no se actualizó llama a las herramientas renombradas con su nombre anterior.
  const name = currentToolName((await params).name);
  const def = getToolDefinition(name);
  const handler = HANDLERS[name];
  if (!def || !handler) return NextResponse.json({ ok: false, error: `Herramienta desconocida: ${name}` }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "El cuerpo debe ser JSON." }, { status: 400 });
  }

  const ctx = contextSchema.safeParse(body);
  if (!ctx.success) {
    return NextResponse.json({ ok: false, error: "Faltan clinic_id o patient_phone (variables dinámicas)." }, { status: 400 });
  }
  // ElevenLabs puede mandar strings vacíos en parámetros opcionales: los limpiamos.
  const cleaned = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== "" && v !== null));
  const input = def.schema.safeParse(cleaned);
  if (!input.success) {
    return NextResponse.json({
      ok: false,
      error: `Parámetros inválidos: ${input.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
    });
  }

  // Una línea JSON por llamada: en Vercel → Logs se puede filtrar por herramienta y resultado.
  const started = Date.now();
  const log = (resultado: string, extra: Record<string, unknown> = {}) =>
    console.log(JSON.stringify({ evento: "herramienta", herramienta: name, resultado, ms: Date.now() - started, conversacion: ctx.data.conversation_id, canal: ctx.data.canal, ...extra }));
  try {
    const staff = await staffOf(ctx.data.clinic_id, ctx.data.patient_phone, ctx.data.canal, ctx.data.conversation_id);
    // El equipo puede pedir por otro paciente (paciente_id); un paciente, no.
    const { paciente_id: patientId, ...toolInput } = input.data as { paciente_id?: string };
    if (patientId) {
      if (!staff) throw new ToolError("Pedir por otro paciente es solo para el equipo del consultorio. Seguí con la ficha de este número.");
      const [patient] = isUuid(patientId) ? await sql`select id from patients where id = ${patientId} and clinic_id = ${ctx.data.clinic_id}` : [];
      if (!patient) throw new ToolError("No encontré ese paciente. Buscalo con la herramienta del equipo para buscar pacientes.");
    }
    const context: ToolContext = {
      clinicId: ctx.data.clinic_id,
      patientPhone: ctx.data.patient_phone,
      conversationId: ctx.data.conversation_id,
      channel: ctx.data.canal,
      staff: staff ? { name: staff.name } : null,
      ...(patientId && { patientId }),
    };
    // El equipo actúa como el consultorio: no depende de una verificación temporal de paciente.
    if (name !== "buscar_paciente" && !staff) {
      const access = await readAppointmentAccess(context);
      // Un pedido a recepción, o sumarle datos a uno de esta misma charla.
      const receptionTask = (name === "crear_tarea" && ["derivacion_humana", "urgencia"].includes(String(input.data.tipo))) || name === "actualizar_tarea";
      if (access && !access.active && !receptionTask) {
        throw new ToolError("La verificación temporal venció. Volvé a verificar la identidad para gestionar el turno.");
      }
      if (access?.active) {
        const searchingMove = name === "consultar_disponibilidad" && Boolean(input.data.turno_id);
        const waitingMove = name === "anotar_lista_espera" && Boolean(input.data.turno_id);
        if (!TEMPORARY_TOOLS.has(name) && !searchingMove && !waitingMove && !receptionTask) {
          throw new ToolError("Esta verificación solo permite gestionar turnos existentes. Para otros trámites, ofrecé que recepción lo revise.");
        }
        context.appointmentPatientId = access.patient_id;
      }
    }
    if (!staff && await isTesterPhone(ctx.data.clinic_id, ctx.data.patient_phone)) {
      context.testMode = true;
      if (SIMULATED_IN_TEST.has(name)) {
        log("prueba");
        return NextResponse.json(simulatedResult(name, toolInput as Record<string, unknown>));
      }
    }
    let result: unknown;
    try {
      result = await handler(context, toolInput);
    } catch (e) {
      if (!(e instanceof SmileHandoff)) throw e;
      // Cada turno que pasa a recepción es un pedido aparte (la misma charla puede tener varios); un reintento
      // de la misma llamada devuelve el mismo.
      const task = await createTask(context, {
        tipo: "derivacion_humana",
        titulo: "Revisar turno en Smile Connect",
        detalle: e.detail,
      }, { requestKey: `smile:${name}:${createHash("sha256").update(e.detail).digest("hex").slice(0, 24)}` });
      log("pendiente");
      // A Axel por WhatsApp (decisión del 10/12/2026): la tarea sola quedaba sin que nadie la viera.
      const clinic = await clinicContact(ctx.data.clinic_id);
      if (!context.testMode && task.estado === "creada") {
        alertAdminLater(`smile:${task.tarea_id}`, adminAlertText("Pedido de Smile Connect para revisar", [
          `Clínica: ${clinic?.name ?? ctx.data.clinic_id}`,
          `Paciente: +${normalizePhone(ctx.data.patient_phone)} (${ctx.data.canal})`,
          `Qué pasó: ${e.message}`,
          `Detalle: ${e.detail}`,
        ]));
      }
      const phone = clinic ? receptionPhone(clinic) : null;
      return NextResponse.json({
        ok: false,
        pendiente_recepcion: true,
        tarea_id: task.tarea_id,
        error: e.message,
        mensaje: phone
          ? `El pedido quedó pendiente y el equipo ya lo tiene. Explicale al paciente qué quedó pendiente y que, si lo necesita resolver antes, se comunique con recepción al ${phone}.`
          : "Recepción ya tiene el pedido. Explicale al paciente qué quedó pendiente.",
      });
    }
    if (CHANGES_AGENDA.has(name) && (result as { ok?: boolean }).ok === false) {
      log("pendiente");
      // Smile Connect todavía no lo confirmó: a quienes piden los turnos de las próximas horas, el aviso sale ya.
      const pending = result as { pendiente_confirmacion?: boolean; turno_id?: string; segundo_turno_id?: string };
      const early = NOTICE_OF[name];
      if (pending.pendiente_confirmacion && pending.turno_id && !staff && (early === "nuevo" || early === "movido")) {
        try {
          const queued = await queueAppointmentNotice(ctx.data.clinic_id, early, {
            ids: [pending.turno_id, pending.segundo_turno_id ?? ""], awaitingSmile: true,
          });
          if (queued) sendNoticesLater(ctx.data.clinic_id);
        } catch (e) {
          console.error("Aviso al consultorio: no se pudo dejar en la cola", e instanceof Error ? e.message : e);
        }
      }
      return NextResponse.json(result);
    }
    log("ok");
    // Los turnos nuevos o cambiados se escriben en Google Calendar sin demorar la respuesta.
    if (CHANGES_AGENDA.has(name)) syncCalendarLater(ctx.data.clinic_id);
    // Aviso al consultorio (si cargó celulares). Lo que hace el propio equipo por WhatsApp, no.
    const kind = NOTICE_OF[name];
    if (kind && !staff) {
      try {
        const r = result as { turno_id?: string; segundo_turno_id?: string };
        const own = toolInput as { turno_id?: string; motivo?: string };
        const queued = await queueAppointmentNotice(ctx.data.clinic_id, kind, {
          ids: kind === "cancelado" ? [own.turno_id ?? ""] : [r.turno_id ?? "", r.segundo_turno_id ?? ""],
          beforeId: kind === "movido" ? own.turno_id : null,
          reason: kind === "cancelado" ? own.motivo : null,
        });
        if (queued) sendNoticesLater(ctx.data.clinic_id);
      } catch (e) {
        // El turno ya quedó hecho: un aviso que no se pudo armar no cambia la respuesta.
        console.error("Aviso al consultorio: no se pudo dejar en la cola", e instanceof Error ? e.message : e);
      }
    }
    if (staff) log("equipo", { equipo: staff.name });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof ToolError) {
      log("rechazo", { motivo: e.message });
      return NextResponse.json({ ok: false, error: e.message });
    }
    log("error");
    console.error(`Error en herramienta ${name}`, e);
    // Problema técnico: a Axel por WhatsApp (uno por charla y herramienta) y al paciente, el teléfono del consultorio.
    // Sin teléfono cargado, lo de antes (mejora del laboratorio 3a2a9a9d): ofrecer el pedido a recepción.
    const clinic = await clinicContact(ctx.data.clinic_id).catch(() => null);
    if (!(await isTesterPhone(ctx.data.clinic_id, ctx.data.patient_phone).catch(() => false))) {
      alertAdminLater(`tecnico:${ctx.data.clinic_id}:${ctx.data.conversation_id ?? normalizePhone(ctx.data.patient_phone)}:${name}`, adminAlertText("Sofi: problema técnico", [
        `Clínica: ${clinic?.name ?? ctx.data.clinic_id}`,
        `Herramienta: ${name}`,
        `Paciente: +${normalizePhone(ctx.data.patient_phone)} (${ctx.data.canal})`,
        `Error: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`,
        ctx.data.conversation_id && `Conversación: ${ctx.data.conversation_id}`,
      ]));
    }
    return NextResponse.json({ ok: false, error: technicalErrorMessage(clinic ? receptionPhone(clinic) : null) }, { status: 500 });
  }
}

/** Nombre y teléfonos de la clínica, para el aviso a Axel y el teléfono que se le pasa al paciente. */
async function clinicContact(clinicId: string) {
  const [row] = await sql<Array<{ name: string; phone: string | null; handoff_phone: string | null }>>`
    select name, phone, handoff_phone from clinics where id = ${clinicId}`;
  return row ?? null;
}
