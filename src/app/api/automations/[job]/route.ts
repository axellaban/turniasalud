import { NextResponse } from "next/server";
import { hasValidSecret } from "@/lib/agent/auth";
import { runAutomation } from "@/lib/campaigns";
import { checkCalendarChanges, syncPendingCalendar } from "@/lib/calendar/sync";
import { sendPendingNotices } from "@/lib/clinic-notices";
import { runSmileConnect } from "@/lib/smile-connect-link";
import { sendOfferFollowups } from "@/lib/followups";
import { sendDueSummaries } from "@/lib/daily-summary";
import { completePendingSummaries } from "@/lib/conversations-backfill";
import { monitorClinicWhatsapps } from "@/lib/waha-health";
import { runInfraRadar } from "@/lib/infra-radar";
import { runSequences } from "@/lib/campaign-sequences";
import { runLab } from "@/lib/lab/tick";
import { syncAgentsIfStale } from "@/lib/agent/auto-publish";
import { rescueUnanswered } from "@/lib/channel";
import type { CampaignType } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Endpoints para que n8n (o cualquier cron) dispare las campañas automáticas. Cada una corre en las
// clínicas que la tienen prendida (todas apagadas por defecto) o, con { clinic_id }, solo en esa:
// POST /api/automations/recordatorios  (todos los días, ej. 10:00)
// POST /api/automations/recall         (una vez por semana)
// POST /api/automations/reactivacion   (una vez por mes)
// POST /api/automations/ausentes       (todos los días)
// POST /api/automations/encuestas      (todos los días, ej. 19:00)
// POST /api/automations/calendario     (cada 10 minutos: reintenta los eventos de Google Calendar,
//                                       avisa al equipo si un profesional movió o borró un turno en Google
//                                       escribe a quien no contestó los horarios que le ofreció el agente,
//                                       reintenta los avisos al consultorio por WhatsApp,
//                                       sincroniza Smile Connect por API, si alguna clínica lo prendió,
//                                       de lunes a viernes de 10 a 14, manda el resumen diario de Sofi al equipo
//                                       manda los seguimientos de campañas a quien no respondió
//                                       y corre el Laboratorio de Sofi: src/lib/lab/tick.ts)
// POST /api/automations/seguimientos   (solo esto último, si se prefiere un disparador aparte)
// POST /api/automations/resumen-sofi   (el resumen diario solo: lo dispara también la tarea diaria de Chapa Labs)
const JOBS: Record<string, CampaignType> = {
  recordatorios: "recordatorio",
  recall: "recall",
  reactivacion: "reactivacion",
  ausentes: "no_show",
  encuestas: "encuesta",
  "lista-espera": "lista_espera",
};

export async function POST(request: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!hasValidSecret(request)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { job } = await params;
  if (job === "resumen-sofi") {
    try {
      return NextResponse.json({ ok: true, job, resumenes: await sendDueSummaries() });
    } catch (e) {
      return NextResponse.json({ ok: false, job, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  if (job === "calendario" || job === "seguimientos") {
    try {
      // Ya se dispara cada 10 minutos: el seguimiento de turnos ofrecidos va en la misma corrida,
      // sin pedir otro disparador en n8n. Si falla uno, el otro corre igual.
      const smileRun = job === "calendario" ? runSmileConnect() : Promise.resolve(null);
      const [calendar, followups, changes, notices, smile, summaries, talks, whatsapp, sequences, radar, lab, sofi, rescue] = await Promise.allSettled([
        job === "calendario" ? syncPendingCalendar() : Promise.resolve(null),
        sendOfferFollowups(),
        job === "calendario" ? checkCalendarChanges() : Promise.resolve(null),
        // Incluye las confirmaciones de Smile Connect que se creen en esta corrida.
        job === "calendario" ? smileRun.then(() => sendPendingNotices(), () => sendPendingNotices()) : Promise.resolve(null),
        smileRun,
        job === "calendario" ? sendDueSummaries() : Promise.resolve(null),
        // Las charlas que quedaron sin resumen (si el webhook post-call de ElevenLabs no llegó).
        job === "calendario" ? completePendingSummaries() : Promise.resolve(null),
        job === "calendario" ? monitorClinicWhatsapps() : Promise.resolve(null),
        // Seguimientos de campañas a quien no respondió (solo clínicas con las secuencias prendidas).
        job === "calendario" ? runSequences() : Promise.resolve(null),
        // Radar de las WAHA y del VPS (Easypanel): estado, reinicios, RAM y disco. Solo lee.
        job === "calendario" ? runInfraRadar() : Promise.resolve(null),
        // Laboratorio de Sofi: batería nocturna, puntaje de corridas y charlas, propuestas y resumen.
        job === "calendario" ? runLab() : Promise.resolve(null),
        // Sofi publicada con el código de ahora: si el deploy no la pudo publicar al arrancar, va acá.
        job === "calendario" ? syncAgentsIfStale("cron") : Promise.resolve(null),
        // Respaldo del rescate que corre a los 90 segundos de cada mensaje: un paciente sin respuesta de Sofi.
        job === "calendario" ? rescueUnanswered() : Promise.resolve(null),
      ]);
      if (rescue.status === "rejected") console.error("Rescate de mensajes sin respuesta falló", rescue.reason);
      if (sofi.status === "rejected") console.error("Publicar a Sofi falló", sofi.reason);
      if (lab.status === "rejected") console.error("Laboratorio de Sofi falló", lab.reason);
      if (radar.status === "rejected") console.error("Radar de WhatsApp y VPS falló", radar.reason);
      if (sequences.status === "rejected") console.error("Secuencias de campañas fallaron", sequences.reason);
      if (whatsapp.status === "rejected") console.error("Control de WhatsApp falló", whatsapp.reason);
      if (talks.status === "rejected") console.error("Completar resúmenes de conversaciones falló", talks.reason);
      if (summaries.status === "rejected") console.error("Resumen diario de Sofi falló", summaries.reason);
      if (followups.status === "rejected") console.error("Seguimiento de turnos ofrecidos falló", followups.reason);
      if (changes.status === "rejected") console.error("Revisión de cambios en Google Calendar falló", changes.reason);
      if (notices.status === "rejected") console.error("Avisos al consultorio fallaron", notices.reason);
      if (smile.status === "rejected") console.error("Smile Connect por API falló", smile.reason);
      if (calendar.status === "rejected") throw calendar.reason;
      return NextResponse.json({
        ok: true,
        job,
        ...(whatsapp.status === "fulfilled" && whatsapp.value && { whatsapp: whatsapp.value }),
        ...(radar.status === "fulfilled" && radar.value && { radar: radar.value }),
        ...(calendar.value && { sincronizados: calendar.value.ok, errores: calendar.value.error }),
        seguimientos: followups.status === "fulfilled" ? followups.value : { error: String(followups.reason) },
        ...(changes.status === "fulfilled" && changes.value && { cambios_en_google: changes.value }),
        ...(notices.status === "fulfilled" && notices.value && { avisos_al_consultorio: notices.value }),
        ...(smile.status === "fulfilled" && smile.value && Object.keys(smile.value).length > 0 && { smile_connect: smile.value }),
        ...(summaries.status === "fulfilled" && summaries.value?.length && { resumenes: summaries.value }),
        ...(talks.status === "fulfilled" && talks.value?.revisadas && { conversaciones_sin_resumen: talks.value }),
        ...(sequences.status === "fulfilled" && sequences.value?.length && { secuencias: sequences.value }),
        ...(lab.status === "fulfilled" && lab.value && Object.keys(lab.value).length > 0 && { laboratorio: lab.value }),
        ...(sofi.status === "fulfilled" && sofi.value?.length && { sofi_publicada: sofi.value }),
        ...(rescue.status === "fulfilled" && rescue.value && (rescue.value.reintentados || rescue.value.avisados) && { sin_respuesta: rescue.value }),
      });
    } catch (e) {
      return NextResponse.json({ ok: false, job, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  const type = JOBS[job];
  if (!type) return NextResponse.json({ error: `Automatización desconocida. Opciones: ${[...Object.keys(JOBS), "calendario", "seguimientos", "resumen-sofi"].join(", ")}` }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { clinic_id?: string };
  try {
    // Corre en cada clínica que la tiene prendida (Panel → Campañas → Automáticas, solo el administrador).
    const clinicas = await runAutomation(type, body.clinic_id);
    const errors = clinicas.filter((r) => "error" in r);
    return NextResponse.json({ ok: errors.length === 0, job, clinicas }, { status: errors.length ? 500 : 200 });
  } catch (e) {
    return NextResponse.json({ ok: false, job, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
