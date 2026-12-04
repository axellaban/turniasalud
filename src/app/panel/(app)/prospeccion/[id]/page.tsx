import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/panel-clinic";
import { Badge, Card, Notice, PageHeader, ghostButtonClass, secondaryButtonClass, smallButtonClass } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { getOutreach, outreachDemoUrl, outreachEvents, outreachSettings, todayKey, type OutreachEvent } from "@/lib/sales/outreach";
import { CHANNEL_LABEL, STATUS_LABEL, STATUS_TONE, VERTICAL_LABEL, displayOutreachPhone, googleSearchUrl, renderTemplate, type OutreachChannel, type OutreachStatus } from "@/lib/sales/outreach-messages";
import { ActionButton, CallButton, CopyButton, InstagramButton, WhatsAppButton } from "../contact-buttons";
import { contactPlan, landlineOnly } from "../outreach-row";
import { demoWhatsappAccess } from "@/lib/demo/whatsapp";
import { EditOutreachForm, NoteForm } from "./forms";

export const metadata: Metadata = { title: "Prospección · Panel" };

const EVENT_LABEL: Record<string, string> = {
  mensaje: "Mensaje",
  llamada: "Llamada",
  visita: "Visita",
  estado: "Estado",
  nota: "Nota",
  abrio: "Abrió su demo",
  demo: "Probó la demo",
  pidio_hablar: "Tocó «Escribirle a Axel»",
};

/** «Mensaje · WhatsApp · seguimiento», «Estado · Respondió», «Nota · …». */
function eventText(e: OutreachEvent): string {
  const [status, ...rest] = e.detail.split(": ");
  const detail = e.kind === "estado" ? [STATUS_LABEL[status as OutreachStatus] ?? status, ...rest].join(": ") : e.detail;
  return [EVENT_LABEL[e.kind] ?? e.kind, e.channel ? (CHANNEL_LABEL[e.channel as OutreachChannel] ?? e.channel) : null, detail || null].filter(Boolean).join(" · ");
}

const STATUS_ACTIONS: OutreachStatus[] = ["respondio", "reunion", "cliente", "no_interesa", "sin_canal", "baja", "contactado", "por_contactar"];

export default async function OutreachDetailPage({ params }: PageProps<"/panel/prospeccion/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const p = await getOutreach(id);
  if (!p) notFound();
  const [settings, events, waDemo] = await Promise.all([outreachSettings(p.vertical), outreachEvents(id), demoWhatsappAccess(p)]);
  const link = outreachDemoUrl(p.code);
  const today = todayKey();
  // En estética, con la línea de demos prendida, {link} es el WhatsApp de la demo con su palabra clave
  // (también en el último mensaje, el que se reenvía): la demo que se prueba es la del 5483, no la página.
  const messageLink = p.vertical === "estetica" && waDemo?.enabled && waDemo.link ? waDemo.link : link;
  const plan = contactPlan(p, settings.templates, messageLink, today, waDemo?.enabled ? waDemo.share : null);
  const waClass = "inline-flex items-center justify-center gap-1 rounded-full bg-[#15803d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#166534]";

  return (
    <>
      <Link href={p.vertical === "odontologia" ? "/panel/prospeccion" : `/panel/prospeccion?rubro=${p.vertical}`} className={`${ghostButtonClass} -ml-3 mb-2`}>
        ← Prospección · {VERTICAL_LABEL[p.vertical]}
      </Link>
      <PageHeader
        title={`${p.title ? `${p.title} ` : ""}${p.name}`}
        description={[p.business_name, p.address, p.zone].filter(Boolean).join(" · ")}
        actions={<Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <h2 className="font-display text-xl text-brand-950">Contactar</h2>
            {p.suppressed && <p className="mt-2 text-sm font-medium text-red-700">Pidió no recibir más mensajes: no se le escribe ni lo llama Sofi.</p>}
            {p.phone && p.shared.length > 0 && (
              <p className="mt-2 text-sm text-brand-900/75">
                {`Mismo teléfono que ${p.shared.map((s) => `${s.name}${s.touched ? " (ya contactado)" : ""}`).join(", ")}.`}
              </p>
            )}
            {/* La demo de estética va a pedido: el link sale cuando ya están sus tratamientos y precios. */}
            {p.vertical === "estetica" && !p.demo_info.trim() && plan.whatsapp && ["whatsapp_entrega", "whatsapp_entrega_profesional", "whatsapp_hablaste_doctor", "whatsapp_sin_respuesta"].includes(plan.whatsapp.key) && (
              <Notice tone="warning">
                Antes de mandar el link, cargá sus tratamientos y precios en «Datos para la demo» (abajo, en la ficha): sacalos de su web o su Instagram. Sin eso, Sofi no sabe responder lo que más preguntan las pacientes.
              </Notice>
            )}
            {plan.whatsapp ? (
              <div className="mt-4">
                <p className="text-sm font-medium text-brand-900">WhatsApp · {displayOutreachPhone(p.phone)}</p>
                {plan.early && (
                  <p className="mt-1 text-sm text-brand-900/75">
                    {plan.whatsapp.key === "whatsapp_sin_respuesta"
                      ? "El Seguimiento 1 toca 24 horas después del Paso 2. Si te respondió, marcalo abajo y aparece el Paso 3; si querés, podés adelantarlo."
                      : `El seguimiento toca el ${p.next_action_on!.split("-").reverse().slice(0, 2).join("/")}. Si te respondió, marcalo abajo; si querés, podés adelantarlo.`}
                  </p>
                )}
                {plan.whatsapp.parts.map((part, i) => (
                  <div key={i} className="mt-2">
                    <p className="whitespace-pre-line rounded-2xl rounded-tl-md bg-[#dcf8c6] px-3.5 py-2.5 text-[15px] leading-snug text-brand-950">{part}</p>
                    {i > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <CopyButton text={part} className={smallButtonClass}>
                          Copiar el mensaje {i + 1}
                        </CopyButton>
                        <span className="text-xs text-brand-900/60">Mandalo aparte, después del primero: así lo pueden reenviar solo.</span>
                      </div>
                    )}
                  </div>
                ))}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <WhatsAppButton id={p.id} web={plan.whatsapp.web} app={plan.whatsapp.app} className={plan.early ? secondaryButtonClass : waClass}>
                    {plan.early ? "Adelantar el seguimiento" : "Abrir el chat con este mensaje"}
                  </WhatsAppButton>
                  <CopyButton text={plan.whatsapp.parts[0] ?? plan.whatsapp.text} className={smallButtonClass}>
                    {plan.whatsapp.parts.length > 1 ? "Copiar el mensaje 1" : "Copiar el mensaje"}
                  </CopyButton>
                </div>
                <p className="mt-2 text-xs text-brand-900/60">
                  {plan.whatsapp.key === "whatsapp_abridor"
                    ? "Primero el saludo a la recepción, sin link: así WhatsApp no bloquea tu número. Al abrirlo queda registrado y, cuando te responda, acá aparece el Paso 2."
                    : plan.whatsapp.key === "whatsapp_permiso"
                      ? "Sin link: le pide permiso para pasárselo. Al abrirlo queda registrado; si responde, acá aparece el Paso 3 con su demo, y si no, el Seguimiento 1 a las 24 horas."
                      : "Lo mandás vos desde tu WhatsApp. Al abrirlo queda registrado y el seguimiento se programa solo (el Seguimiento 2 al día hábil siguiente; el 3, dos días hábiles después)."}
                </p>
              </div>
            ) : landlineOnly(p) ? (
              <p className="mt-3 text-sm text-brand-900/70">
                Es un teléfono fijo: no tiene WhatsApp, así que no entra en la cola ni cuenta en los números. Si conseguís su celular, cargalo en «Datos» y vuelve a la lista.
              </p>
            ) : (
              !plan.closed && p.phone && <p className="mt-3 text-sm text-brand-900/70">Ya le escribiste tres veces por WhatsApp. Mejor esperar a que responda.</p>
            )}
            {plan.instagram && (
              <div className="mt-5">
                <p className="text-sm font-medium text-brand-900">Instagram · @{plan.instagram.handle}</p>
                <p className="mt-2 whitespace-pre-line rounded-2xl bg-brand-50 px-3.5 py-2.5 text-[15px] leading-snug text-brand-950">{plan.instagram.text}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <InstagramButton id={p.id} handle={plan.instagram.handle} message={plan.instagram.text} className={secondaryButtonClass} />
                </div>
              </div>
            )}
            {!plan.closed && p.phone && (
              <details className="mt-5">
                <summary className="cursor-pointer text-sm font-medium text-brand-700">Llamar · guion</summary>
                <p className="mt-2 rounded-xl bg-neutral-50 px-3.5 py-2.5 text-sm leading-relaxed text-brand-950">
                  {renderTemplate(settings.templates.llamada, p, link)}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <CallButton id={p.id} phone={p.phone} className={secondaryButtonClass}>
                    Llamar al {displayOutreachPhone(p.phone)}
                  </CallButton>
                  <ActionButton id={p.id} kind="touch" value="persona" className={smallButtonClass}>
                    Lo visité
                  </ActionButton>
                </div>
              </details>
            )}
            <div className="mt-6 border-t border-brand-900/5 pt-4">
              <p className="text-sm font-medium text-brand-900">Estado</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {STATUS_ACTIONS.filter((s) => s !== p.status).map((s) => (
                  <ActionButton key={s} id={p.id} kind="status" value={s} className={smallButtonClass}>
                    {STATUS_LABEL[s]}
                  </ActionButton>
                ))}
              </div>
              {events.some((e) => e.kind === "mensaje" || e.kind === "llamada" || e.kind === "visita") && (
                <div className="mt-3">
                  <ActionButton id={p.id} kind="undo" value="" className={smallButtonClass}>
                    Deshacer el último contacto
                  </ActionButton>
                </div>
              )}
              <p className="mt-2 text-xs text-brand-900/60">
                «Deshacer» borra el último mensaje, llamada o visita registrados (si fue una prueba o no lo mandaste). «Pidió no recibir más» lo saca de
                la lista para siempre, también de las llamadas de Sofi.
              </p>
            </div>
          </Card>

          <Card>
            <h2 className="font-display text-xl text-brand-950">Datos</h2>
            <p className="mt-1 text-sm text-brand-900/70">El saludo y el consultorio se usan en el mensaje y en su demo.</p>
            <EditOutreachForm p={p} />
          </Card>
        </div>

        <aside className="min-w-0 space-y-6">
          {waDemo && <Card id="demo-whatsapp">
            <h2 className="font-semibold text-brand-950">Demo en WhatsApp</h2>
            <p className="mt-2 text-sm text-brand-900/75">La misma ficha de esta clínica, por chat y audios. Cada persona tiene su propia agenda de prueba.</p>
            <p className="mt-3 text-sm">Palabra clave: <strong className="font-mono">{waDemo.keyword}</strong></p>
            {waDemo.enabled && waDemo.share && waDemo.link ? <>
              <p className="mt-2 text-sm">Sofi: +{waDemo.phone}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={waDemo.share} className={smallButtonClass}>Copiar invitación de WhatsApp</CopyButton>
                <a href={waDemo.link} target="_blank" rel="noreferrer" className={smallButtonClass}>Abrir demo en WhatsApp</a>
              </div>
            </> : <p className="mt-2 text-sm text-brand-900/70">La línea de demos todavía no está habilitada.</p>}
            {/* Se arma sola cuando responde con interés; el botón la rehace (por ejemplo, si cambió su web). */}
            <div className="mt-4 border-t border-brand-900/5 pt-3 text-sm" data-testid="demo-research">
              <p className="font-medium text-brand-950">Datos de la demo</p>
              <p className="mt-1 text-brand-900/75">
                {p.demo_research_status === "investigando"
                  ? "Investigando su web y su agenda online… Tarda alrededor de un minuto: recargá la ficha."
                  : p.demo_research_status && p.demo_research_note
                  ? `${p.demo_research_status === "lista" ? "Lista" : p.demo_research_status === "sin_datos" ? "Sin datos" : "No se pudo"}: ${p.demo_research_note}`
                  : p.demo_info.trim()
                  ? "Cargados a mano en «Datos para la demo»."
                  : "Se investiga y se arma sola cuando responde con interés (al pasar a «Respondió»)."}
              </p>
              <div className="mt-2">
                <ActionButton id={p.id} kind="research" value="" className={smallButtonClass}>
                  {p.demo_info.trim() ? "Volver a investigar" : "Investigar y armar la demo"}
                </ActionButton>
              </div>
            </div>
          </Card>}
          <Card>
            <h2 className="font-semibold text-brand-950">Su demo</h2>
            <p className="mt-1 break-all text-sm text-brand-700">{link}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton text={link} className={smallButtonClass}>
                Copiar link
              </CopyButton>
              <a href={`/p/${p.code}?vista=panel`} target="_blank" rel="noreferrer" className={smallButtonClass}>
                Ver lo que recibe
              </a>
            </div>
            <ul className="mt-3 space-y-1 text-sm text-brand-900/75">
              <li>{p.opened_at ? `La abrió ${p.opens === 1 ? "una vez" : `${p.opens} veces`}; la primera, el ${formatDateTime(p.opened_at)}.` : "Todavía no la abrió."}</li>
              {p.demo_at && <li>La probó el {formatDateTime(p.demo_at)}.{p.lead_id ? " Está en Pedidos de demo." : ""}</li>}
            </ul>
          </Card>

          <Card>
            <h2 className="font-semibold text-brand-950">Buscar más datos</h2>
            <p className="mt-1 text-sm text-brand-900/70">Su Instagram personal o su web: lo lee la persona que decide, no la recepción.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={googleSearchUrl(p, true)} target="_blank" rel="noreferrer" className={smallButtonClass}>
                Buscar su Instagram
              </a>
              <a href={googleSearchUrl(p)} target="_blank" rel="noreferrer" className={smallButtonClass}>
                Buscar en Google
              </a>
            </div>
            {p.signals && <p className="mt-3 text-xs text-brand-900/65">{p.signals}</p>}
            {p.source && <p className="mt-1 text-xs text-brand-900/65">Fuente: {p.source}</p>}
          </Card>

          <Card>
            <h2 className="font-semibold text-brand-950">Historia</h2>
            <NoteForm id={p.id} />
            {events.length === 0 ? (
              <p className="mt-3 text-sm text-brand-900/60">Sin contactos todavía.</p>
            ) : (
              <ol className="mt-3 space-y-2 text-sm">
                {events.map((e) => (
                  <li key={e.id} className="border-l-2 border-brand-100 pl-3">
                    <p className="text-xs text-brand-900/65">{formatDateTime(e.created_at)}</p>
                    <p className="text-brand-950">{eventText(e)}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
