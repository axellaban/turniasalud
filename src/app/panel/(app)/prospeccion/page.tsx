import Link from "next/link";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { after } from "next/server";
import { requireAdmin } from "@/lib/panel-clinic";
import { ensureDemoPreviews } from "@/lib/sales/demo-preview";
import { Card, Empty, Notice, PageHeader, Stat, Tabs, buttonClass, ghostButtonClass, inputClass, secondaryButtonClass } from "@/components/ui";
import {
  PAGE_SIZE,
  listOutreach,
  outreachDemoUrl,
  outreachQueue,
  outreachSettings,
  outreachStats,
  outreachVerticalCounts,
  outreachZones,
  todayKey,
  type OutreachView,
} from "@/lib/sales/outreach";
import { VERTICALS, VERTICAL_LABEL, isVertical, type Vertical } from "@/lib/sales/outreach-messages";
import { CollapsibleSection } from "./collapsible-section";
import { FOLD_COOKIE, parseFolds } from "./folds";
import { demoWahaConnection } from "@/lib/waha-connections";
import { whatsappDemoLinks } from "@/lib/demo/whatsapp";
import { OutreachRow, awaitingPitch } from "./outreach-row";

export const metadata: Metadata = { title: "Prospección · Panel" };

const VIEWS: OutreachView[] = ["hoy", "seguimientos", "interesados", "todos"];

/** Qué se le dice a cada rubro arriba de la página y cuando no hay nadie. */
const VERTICAL_COPY: Record<Vertical, { description: string; empty: string; who: string }> = {
  odontologia: {
    description: "Odontólogos de Mar del Plata y Miramar, cada uno con su demo armada. Le escribís a la recepción del consultorio, de a uno, desde tu WhatsApp.",
    empty: "Importá la lista de odontólogos (CSV o celdas de Excel). Cada persona queda con su link de demo, su mensaje armado y el seguimiento programado.",
    who: "odontólogos",
  },
  estetica: {
    description: "Clínicas estéticas que pagan anuncios. La demo va a pedido: cuando dicen que sí, cargás sus tratamientos y precios en «Datos para la demo» y recién ahí mandás el link.",
    empty: "Importá la lista de clínicas estéticas eligiendo el rubro «Clínicas estéticas» (o con la columna «rubro»). Cada clínica queda con su link de demo y su mensaje armado.",
    who: "clínicas",
  },
};
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)} %` : "—");
const safeDecode = (v: string | undefined) => {
  try {
    return v === undefined ? v : decodeURIComponent(v);
  } catch {
    return v;
  }
};

export default async function ProspeccionPage({ searchParams }: PageProps<"/panel/prospeccion">) {
  await requireAdmin();
  // Las vistas previas de WhatsApp que falten (los recién sumados, o todas si cambió el dibujo).
  after(() => ensureDemoPreviews());
  const params = await searchParams;
  const view = (VIEWS as string[]).includes(one(params.vista) ?? "") ? (one(params.vista) as OutreachView) : "hoy";
  const rubro = one(params.rubro);
  const vertical: Vertical = isVertical(rubro) ? rubro : "odontologia";
  const copy = VERTICAL_COPY[vertical];
  const filter = { vertical, zone: one(params.zona) ?? null, q: one(params.q) ?? null, channel: one(params.canal) ?? null, status: one(params.estado) ?? null };
  const page = Math.max(1, Number(one(params.p)) || 1);
  const more = Number(one(params.mas)) || 0;
  const today = todayKey();

  const [settings, stats, zones, counts, cookieStore] = await Promise.all([
    outreachSettings(vertical),
    outreachStats(vertical),
    outreachZones(vertical),
    outreachVerticalCounts(),
    cookies(),
  ]);
  const folds = parseFolds(safeDecode(cookieStore.get(FOLD_COOKIE)?.value));
  const remaining = Math.max(0, settings.daily_goal - stats.today_new) + more;
  const queue = view === "hoy" ? await outreachQueue(filter, remaining) : null;
  const list = view === "hoy" ? null : await listOutreach({ view, ...filter, page });
  const query = (extra: Record<string, string | number | null | undefined>) => {
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries({ rubro: vertical === "odontologia" ? null : vertical, vista: view === "hoy" ? null : view, zona: filter.zone, q: filter.q, canal: filter.channel, estado: filter.status, ...extra })) {
      if (v !== null && v !== undefined && v !== "") out.set(k, String(v));
    }
    const s = out.toString();
    return `/panel/prospeccion${s ? `?${s}` : ""}`;
  };
  // «Para hoy» en dos bloques: los saludados que esperan la demo y los seguimientos que tocan hoy.
  const awaiting = queue ? queue.followups.filter(awaitingPitch) : [];
  const due = queue ? queue.followups.filter((p) => !awaitingPitch(p)) : [];
  const engaged = due.filter((p) => p.opened_at || p.demo_at).length;
  const whatsappDemoEnabled = Boolean(demoWahaConnection()?.enabled);
  // En estética, el {link} de sus mensajes es el WhatsApp de la demo con su palabra clave (si ya la tiene).
  const shown = [...(queue ? [...queue.followups, ...queue.fresh] : []), ...(list?.rows ?? [])];
  const waLinks = vertical === "estetica" ? await whatsappDemoLinks(shown.map((p) => p.id)) : new Map<string, string>();
  const row = (p: Parameters<typeof OutreachRow>[0]["p"]) => (
    <OutreachRow key={p.id} p={p} templates={settings.templates} link={waLinks.get(p.id) ?? outreachDemoUrl(p.code)} today={today} whatsappDemoEnabled={whatsappDemoEnabled} />
  );
  const rubroHref = (v: Vertical) => (v === "odontologia" ? "/panel/prospeccion" : `/panel/prospeccion?rubro=${v}`);
  const withRubro = (path: string) => (vertical === "odontologia" ? path : `${path}?rubro=${vertical}`);

  return (
    <>
      <PageHeader
        title="Prospección"
        description={copy.description}
        actions={
          <>
            {/* Follow-up y los audios son de los odontólogos: sus textos le hablan a la recepción del consultorio. */}
            {vertical === "odontologia" && (
              <>
                <Link href="/panel/follow-up" className={secondaryButtonClass}>
                  Follow-up
                </Link>
                <Link href="/panel/prospeccion/audio" className={secondaryButtonClass}>
                  Mandar audio
                </Link>
              </>
            )}
            <Link href={withRubro("/panel/prospeccion/mensajes")} className={secondaryButtonClass}>
              Mensajes y metas
            </Link>
            <Link href={withRubro("/panel/prospeccion/importar")} className={secondaryButtonClass}>
              Importar lista
            </Link>
            <Link href="/panel/prospeccion/planilla" className={secondaryButtonClass}>
              Google Sheets
            </Link>
          </>
        }
      />

      {/* El rubro va primero: cada uno tiene su cola, sus números, sus metas y sus mensajes. */}
      <nav aria-label="Rubro" className="mb-5 flex flex-wrap gap-2" data-testid="prospeccion-rubros">
        {VERTICALS.map((v) => (
          <Link
            key={v}
            href={rubroHref(v)}
            aria-current={v === vertical ? "page" : undefined}
            data-rubro={v}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
              v === vertical ? "border-brand-900 bg-brand-900 text-white" : "border-brand-900/15 bg-white text-brand-950 hover:border-brand-900/40"
            }`}
          >
            {VERTICAL_LABEL[v]} <span className={v === vertical ? "text-white/70" : "text-brand-900/55"}>({counts[v]})</span>
          </Link>
        ))}
      </nav>

      {stats.total === 0 ? (
        <Card>
          <h2 className="font-display text-xl text-brand-950">Todavía no hay a quién escribirle</h2>
          <p className="mt-2 max-w-2xl text-sm text-brand-900/75">{copy.empty}</p>
          <Link href={withRubro("/panel/prospeccion/importar")} className={`${buttonClass} mt-4`}>
            Importar la lista
          </Link>
        </Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Hoy" value={`${stats.today_new} / ${settings.daily_goal}`} hint={`nuevos · ${stats.today_followups} seguimientos`} />
            <Stat label="Esta semana" value={`${stats.week_new} / ${settings.weekly_goal}`} hint="primeros contactos desde el lunes" />
            <Stat label="Respondieron" value={stats.replied} hint={`${pct(stats.replied, stats.contacted)} de ${stats.contacted} contactados`} />
            <Stat label="Abrieron su demo" value={stats.opened} hint={`${stats.talked} hablaron con Sofi · ${stats.meetings} reuniones`} />
          </div>

          <Tabs
            current={query({ p: null, mas: null })}
            items={[
              { href: query({ vista: null, p: null }), label: "Para hoy", count: stats.due_followups + Math.min(remaining, stats.pending) },
              { href: query({ vista: "seguimientos", p: null }), label: "Esperando respuesta" },
              { href: query({ vista: "interesados", p: null }), label: "Interesados", count: stats.interested },
              { href: query({ vista: "todos", p: null }), label: "Todos", count: stats.total },
            ]}
          />

          <form className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end" action="/panel/prospeccion">
            {view !== "hoy" && <input type="hidden" name="vista" value={view} />}
            {vertical !== "odontologia" && <input type="hidden" name="rubro" value={vertical} />}
            <label className="text-sm">
              <span className="sr-only">Zona</span>
              <select name="zona" defaultValue={filter.zone ?? ""} className={`${inputClass} sm:w-auto`}>
                <option value="">Todas las zonas</option>
                {zones.map((z) => (
                  <option key={z.zone} value={z.zone}>
                    {z.zone} ({z.count})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="sr-only">Canal</span>
              <select name="canal" defaultValue={filter.channel ?? ""} className={`${inputClass} sm:w-auto`}>
                <option value="">Cualquier canal</option>
                <option value="celular">Celular</option>
                <option value="consultorio">Celular del consultorio</option>
                <option value="fijo">Teléfono fijo (no se cuentan)</option>
                <option value="instagram">Instagram</option>
                <option value="sin">Sin contacto</option>
              </select>
            </label>
            {view === "todos" && (
              <label className="col-span-2 text-sm">
                <span className="sr-only">Estado</span>
                <select name="estado" defaultValue={filter.status ?? ""} className={`${inputClass} sm:w-auto`}>
                  <option value="">Cualquier estado</option>
                  <option value="por_contactar">Por contactar</option>
                  <option value="contactado">Contactado</option>
                  <option value="respondio">Respondió</option>
                  <option value="reunion">Reunión</option>
                  <option value="cliente">Cliente</option>
                  <option value="no_interesa">No le interesa</option>
                  <option value="sin_canal">Sin WhatsApp</option>
                  <option value="baja">Pidió no recibir más</option>
                </select>
              </label>
            )}
            <div className="col-span-2 flex min-w-[12rem] flex-1 gap-2">
              <label className="min-w-0 flex-1 text-sm">
                <span className="sr-only">Buscar</span>
                <input type="search" name="q" defaultValue={filter.q ?? ""} placeholder="Nombre, consultorio, calle o especialidad" className={inputClass} />
              </label>
              <button className={secondaryButtonClass}>Filtrar</button>
              {(filter.zone || filter.q || filter.channel || filter.status) && (
                <Link href={query({ zona: null, q: null, canal: null, estado: null, p: null })} className={ghostButtonClass}>
                  Limpiar
                </Link>
              )}
            </div>
          </form>

          {queue && (
            <div className="space-y-6">
              {/* Los saludados esperan su demo y suelen ser muchos: van plegados para que los nuevos queden a la vista. */}
              {awaiting.length > 0 && (
                <CollapsibleSection
                  id="esperan"
                  title="Esperan el Paso 2 o la demo"
                  count={awaiting.length}
                  summary="Los saludaste: el Paso 2 cuando respondan; la demo después"
                  defaultOpen={folds.esperan ?? false}
                >
                  <p className="text-sm text-brand-900/70">
                    Cuando alguien te contesta el saludo, tocá «Paso 2: pedir permiso». Si responde el Paso 2, «Paso 3: mandar la demo»; si en 24 horas no contestó, el Seguimiento 1. Si no contesta el saludo, sigue acá hasta que le escribas o lo marques.
                  </p>
                  <ul className="mt-2 divide-y divide-brand-900/5">{awaiting.map(row)}</ul>
                </CollapsibleSection>
              )}
              {due.length > 0 && (
                <CollapsibleSection
                  id="seguimientos"
                  title="Seguimientos de hoy"
                  count={due.length}
                  summary={engaged > 0 ? `${engaged} ${engaged === 1 ? "abrió o probó" : "abrieron o probaron"} su demo` : "Les escribiste hace unos días y no respondieron"}
                  defaultOpen={folds.seguimientos ?? true}
                >
                  <p className="text-sm text-brand-900/70">
                    A quienes les mandaste la demo hace unos días y no respondieron. Primero, quienes la abrieron o la probaron.
                  </p>
                  <ul className="mt-2 divide-y divide-brand-900/5">{due.map(row)}</ul>
                </CollapsibleSection>
              )}
              <Card>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl text-brand-950">Nuevos para hoy</h2>
                  <p className="text-sm text-brand-900/70">
                    {stats.today_new} de {settings.daily_goal} · quedan {stats.pending} por contactar
                  </p>
                </div>
                <p className="mt-1 text-sm text-brand-900/70">
                  De a uno, con un minuto entre mensajes. Solo números con WhatsApp: primero los celulares propios y los que muestran que invierten en su consultorio.
                  Los fijos no entran ni cuentan.
                </p>
                {queue.fresh.length > 0 ? (
                  <ul className="mt-2 divide-y divide-brand-900/5">{queue.fresh.map(row)}</ul>
                ) : stats.pending === 0 ? (
                  <Empty>No queda nadie con celular por contactar con este filtro. Importá más {copy.who} o cargale un celular a alguien desde «Todos».</Empty>
                ) : (
                  <div className="mt-4 rounded-xl bg-brand-50/70 p-4 text-sm text-brand-950">
                    <p className="font-semibold">Meta de hoy cumplida.</p>
                    <p className="mt-1 text-brand-900/75">Si querés seguir, sumá más. Mañana la cola arranca de nuevo.</p>
                    <Link href={query({ mas: more + 10 })} className={`${secondaryButtonClass} mt-3`}>
                      Diez más
                    </Link>
                  </div>
                )}
              </Card>
              {stats.due_followups === 0 && queue.followups.length === 0 && stats.contacted > 0 && (
                <Notice>No hay seguimientos para hoy. Los que esperan respuesta están en «Esperando respuesta».</Notice>
              )}
            </div>
          )}

          {list && (
            <Card className="p-0">
              {list.rows.length === 0 ? (
                <div className="p-5">
                  <Empty>{view === "interesados" ? "Todavía nadie respondió ni abrió su demo." : view === "seguimientos" ? "Nadie esperando respuesta." : "No hay nadie con este filtro."}</Empty>
                </div>
              ) : (
                <ul className="divide-y divide-brand-900/5 px-5">{list.rows.map(row)}</ul>
              )}
              {list.total > PAGE_SIZE && (
                <div className="flex items-center justify-between border-t border-brand-900/5 px-5 py-3 text-sm">
                  <span className="text-brand-900/65">
                    {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, list.total)} de {list.total}
                  </span>
                  <span className="flex gap-2">
                    {page > 1 && (
                      <Link href={query({ p: page - 1 })} className={ghostButtonClass}>
                        Anteriores
                      </Link>
                    )}
                    {page * PAGE_SIZE < list.total && (
                      <Link href={query({ p: page + 1 })} className={ghostButtonClass}>
                        Siguientes
                      </Link>
                    )}
                  </span>
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
