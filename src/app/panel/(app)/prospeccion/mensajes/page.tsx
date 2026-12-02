import Link from "next/link";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/panel-clinic";
import { Card, PageHeader, ghostButtonClass } from "@/components/ui";
import { outreachSettings } from "@/lib/sales/outreach";
import { TEMPLATE_KEYS, TEMPLATE_LABEL, TEMPLATE_VARIABLES, VERTICALS, VERTICAL_LABEL, defaultTemplates, isVertical, type Vertical } from "@/lib/sales/outreach-messages";
import { TemplatesForm } from "./templates-form";

export const metadata: Metadata = { title: "Mensajes · Prospección" };

const DESCRIPTION: Record<Vertical, string> = {
  odontologia:
    "La secuencia de WhatsApp, siempre a la recepción del consultorio: el saludo, el permiso para pasar el link, la demo y el seguimiento. Sin precios ni promesas: el objetivo es que la prueben y se la pasen a los doctores.",
  estetica:
    "La secuencia para clínicas estéticas: el saludo, el ofrecimiento de armarles la demo con sus tratamientos (a pedido), la entrega cuando ya la cargaste y el seguimiento. El ángulo: pagan cada consulta del anuncio y se enfría si nadie contesta en minutos.",
};

export default async function MensajesProspeccionPage({ searchParams }: PageProps<"/panel/prospeccion/mensajes">) {
  await requireAdmin();
  const rubro = (await searchParams).rubro;
  const vertical: Vertical = isVertical(rubro) ? rubro : "odontologia";
  const settings = await outreachSettings(vertical);
  const back = vertical === "odontologia" ? "/panel/prospeccion" : `/panel/prospeccion?rubro=${vertical}`;
  return (
    <>
      <Link href={back} className={`${ghostButtonClass} -ml-3 mb-2`}>
        ← Prospección
      </Link>
      <PageHeader title={`Mensajes y metas · ${VERTICAL_LABEL[vertical]}`} description={DESCRIPTION[vertical]} />
      <nav aria-label="Rubro" className="mb-4 flex flex-wrap gap-2">
        {VERTICALS.map((v) => (
          <Link
            key={v}
            href={v === "odontologia" ? "/panel/prospeccion/mensajes" : `/panel/prospeccion/mensajes?rubro=${v}`}
            aria-current={v === vertical ? "page" : undefined}
            className={`rounded-full border px-4 py-2 text-sm font-semibold ${v === vertical ? "border-brand-900 bg-brand-900 text-white" : "border-brand-900/15 bg-white text-brand-950"}`}
          >
            {VERTICAL_LABEL[v]}
          </Link>
        ))}
      </nav>
      <Card>
        <p className="text-sm text-brand-900/75">
          Variables:{" "}
          {TEMPLATE_VARIABLES.map(([v, d], i) => (
            <span key={v}>
              <code className="rounded bg-brand-50 px-1 text-brand-800">{v}</code> {d}
              {i < TEMPLATE_VARIABLES.length - 1 ? " · " : ""}
            </span>
          ))}
        </p>
        <TemplatesForm
          key={vertical}
          vertical={vertical}
          templates={settings.templates}
          defaults={defaultTemplates(vertical)}
          keys={[...TEMPLATE_KEYS]}
          labels={TEMPLATE_LABEL}
          dailyGoal={settings.daily_goal}
          weeklyGoal={settings.weekly_goal}
        />
      </Card>
    </>
  );
}
