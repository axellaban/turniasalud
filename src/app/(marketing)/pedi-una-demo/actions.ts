"use server";

import { after } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db";
import { isConfigured } from "@/lib/env";
import { syncLeadsToSheet } from "@/lib/leads-sheet";
import { BROWSER_FIELD, BROWSER_VALUE, hasBrokenText, looksLikeSpamLead } from "@/lib/leads-spam";
import { notifyN8n } from "@/lib/n8n";
import { queueTurniaSheetSync } from "@/lib/sheets/turnia-sheet";

export type EstadoLead = { ok?: boolean; error?: string };

const Lead = z.object({
  nombre: z.string().trim().min(2, "Contanos tu nombre.").max(120),
  email: z.email("Revisá el email.").max(160),
  telefono: z.string().trim().max(40).optional(),
  organizacion: z.string().trim().max(160).optional(),
  rol: z.string().trim().max(80).optional(),
  especialidad: z.string().trim().max(80).optional(),
  tamano: z.string().trim().max(40).optional(),
  mensaje: z.string().trim().max(2000).optional(),
  origen: z.string().trim().max(200).optional(),
});

const campo = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** Guarda un pedido de demo, avisa a n8n (evento `lead.nuevo`) y lo copia en la planilla de Google, si hay una conectada. */
export async function pedirDemo(_prev: EstadoLead | undefined, form: FormData): Promise<EstadoLead> {
  // Campo trampa para bots: los humanos no lo ven.
  if (campo(form, "empresa_web")) return { ok: true };
  // Los bots mandan el formulario directo, sin abrir la página. Se avisa el error (y no un «listo»
  // falso) por si alguna vez le pasa a una persona.
  if (campo(form, BROWSER_FIELD) !== BROWSER_VALUE || hasBrokenText([...form.values()].map((v) => (typeof v === "string" ? v : null)))) {
    console.warn("Pedido de demo rechazado: no salió del formulario de la web");
    return { error: "No pudimos verificar el envío. Recargá la página y probá de nuevo." };
  }
  const parsed = Lead.safeParse({
    nombre: campo(form, "nombre"),
    email: campo(form, "email"),
    telefono: campo(form, "telefono"),
    organizacion: campo(form, "organizacion"),
    rol: campo(form, "rol"),
    especialidad: campo(form, "especialidad"),
    tamano: campo(form, "tamano"),
    mensaje: campo(form, "mensaje"),
    origen: campo(form, "origen"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisá los datos." };
  const l = parsed.data;
  // Avisos falsos de dominios, SEO y similares: no se guardan ni avisan (el bot ve «listo»).
  if (looksLikeSpamLead(l)) {
    console.warn("Pedido de demo descartado por spam");
    return { ok: true };
  }
  if (!isConfigured().database) return { error: "El formulario todavía no está conectado. Probá de nuevo más tarde." };
  try {
    const [row] = await sql<{ id: string }[]>`
      insert into leads (name, email, phone, organization, role, specialty, size, message, source)
      values (${l.nombre}, ${l.email}, ${l.telefono ?? null}, ${l.organizacion ?? null}, ${l.rol ?? null},
              ${l.especialidad ?? null}, ${l.tamano ?? null}, ${l.mensaje ?? null}, ${l.origen ?? null})
      returning id`;
    await notifyN8n("lead.nuevo", { lead: { id: row.id, ...l } });
    after(() => syncLeadsToSheet([row.id]));
    queueTurniaSheetSync();
    return { ok: true };
  } catch (e) {
    console.error("No se pudo guardar el pedido de demo", e);
    return { error: "No pudimos guardar tu pedido. Probá de nuevo en un rato." };
  }
}
