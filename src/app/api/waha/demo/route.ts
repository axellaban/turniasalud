import { NextResponse } from "next/server";
import { demoWahaConnection, withDemoWaha } from "@/lib/waha-connections";
import { parseWahaEvent, verifyWahaHmac, wahaDownloadMedia, wahaPhoneForLid, wahaSendText, phoneFromJid, type WahaEvent } from "@/lib/waha";
import { normalizePhone } from "@/lib/phone";
import { claimEvent, releaseEvent, AUDIO_FAILED_REPLY } from "@/lib/channel";
import { transcribeAudio } from "@/lib/elevenlabs";
import { audioTooLong, LONG_AUDIO_REPLY } from "@/lib/chat-limits";
import { activeWhatsappDemo, handleOutreachWhatsappDemo } from "@/lib/demo/whatsapp";
import { sql } from "@/lib/db";
import { recordSessionStatus } from "@/lib/infra-radar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Solo demos a pedido, en su propia línea. Nunca cae en la clínica general. */
export async function POST(request: Request) {
  const connection = demoWahaConnection();
  if (!connection) return NextResponse.json({ error: "Demo no configurada" }, { status: 503 });
  const raw = await request.text();
  if (!verifyWahaHmac(raw, request.headers.get("x-webhook-hmac"), request.headers.get("x-webhook-hmac-algorithm"), connection.webhookHmac)) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  if (!connection.enabled) return NextResponse.json({ ignored: "demo pausada" });
  let event: WahaEvent;
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  if (event.session !== connection.session || (event.me?.id && normalizePhone(phoneFromJid(event.me.id)) !== normalizePhone(connection.phone))) {
    return NextResponse.json({ ignored: "otra línea o sesión" });
  }
  if (event.event === "session.status") {
    const status = (event.payload as { status?: unknown } | undefined)?.status;
    if (typeof status === "string") await recordSessionStatus({ line: connection.id, session: connection.session, status, phone: connection.phone, at: null }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  if (!event.me?.id) return NextResponse.json({ ignored: "sin número de la línea" });
  return withDemoWaha(connection, async () => {
    const parsed = parseWahaEvent(event, connection.session);
    if (parsed.kind === "ignore") return NextResponse.json({ ignored: parsed.reason });
    const phone = normalizePhone(parsed.phone ?? (parsed.chatId.endsWith("@lid") ? await wahaPhoneForLid(parsed.chatId) : null));
    if (!phone) return NextResponse.json({ ignored: "sin teléfono" });
    const key = `in:${connection.id}:${parsed.id}`;
    if (!await claimEvent(key)) return NextResponse.json({ duplicate: true });
    // Lease atómica, sin retener una conexión de Postgres durante las llamadas de red.
    // Dos mensajes simultáneos del mismo chat se reintentan en orden, sin mezclar activaciones.
    const lock = `demo-wa-lock:${phone}`;
    let lease: { lease: string } | undefined;
    try {
      [lease] = await sql<{ lease: string }[]>`insert into channel_events (key) values (${lock})
        on conflict (key) do update set created_at = now()
        where channel_events.created_at < now() - interval '6 minutes' returning created_at::text as lease`;
      if (!lease) {
        await releaseEvent(key);
        return NextResponse.json({ error: "Chat procesando otra entrada" }, { status: 503 });
      }
      let text = parsed.text;
      if (parsed.audio) {
        // Primero un código escrito. Los audios de antiguos chats no consumen transcripción ni IA.
        if (!await activeWhatsappDemo(phone)) {
          await handleOutreachWhatsappDemo({ messageId: parsed.id, chatId: parsed.chatId, phone, text: "" });
          return NextResponse.json({ ok: true, demo: "sin_codigo" });
        }
        const audio = await wahaDownloadMedia(parsed.audio.url);
        if (audio && audioTooLong(parsed.audio.seconds, new Uint8Array(await audio.arrayBuffer()))) {
          await wahaSendText(parsed.chatId, LONG_AUDIO_REPLY);
          return NextResponse.json({ ok: true, audio: "muy_largo" });
        }
        const heard = audio ? await transcribeAudio(audio, parsed.audio.mimetype).catch(() => "") : "";
        if (!heard) {
          await wahaSendText(parsed.chatId, AUDIO_FAILED_REPLY);
          return NextResponse.json({ ok: true, audio: "sin_transcripcion" });
        }
        text = `(audio) ${heard}`;
      }
      if (parsed.otherMedia && !text) {
        await wahaSendText(parsed.chatId, "Podés probar la demo con mensajes escritos o notas de voz.");
        return NextResponse.json({ ok: true, media: "sin_texto" });
      }
      const demo = await handleOutreachWhatsappDemo({ messageId: parsed.id, chatId: parsed.chatId, phone, text }, { audio: Boolean(parsed.audio) });
      return NextResponse.json({ ok: true, demo });
    } catch (e) {
      await releaseEvent(key);
      console.error("Demo de WhatsApp: no se pudo procesar la entrada", e instanceof Error ? e.message : "error");
      return NextResponse.json({ error: "No se pudo procesar el mensaje" }, { status: 502 });
    } finally {
      // El cliente serializa timestamptz a milisegundos: conservar los microsegundos de la lease.
      if (lease) await sql`delete from channel_events where key = ${lock} and created_at = (${lease.lease}::text)::timestamptz`;
    }
  });
}
