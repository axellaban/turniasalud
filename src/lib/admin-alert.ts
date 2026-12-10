import "server-only";
import { after } from "next/server";
import { notifyAxel } from "./chat-guard";
import { sql } from "./db";

/**
 * Avisos a Axel (admin, la línea 0022) de lo que no puede quedar esperando en una tarea del panel: problemas
 * técnicos de Sofi y pedidos de Smile Connect que hay que revisar. Decisión de Axel (10/12/2026).
 *
 * Uno por `key` (lo reclama `channel_events`): un error que se repite en la misma charla avisa una sola vez.
 * Se manda después de responder, para no demorar a Sofi; si no hay pedido en curso, en el momento.
 */
export function alertAdminLater(key: string, text: string): void {
  const send = () => alertAdmin(key, text).catch((e) => console.error("Aviso a Axel", e instanceof Error ? e.message : e));
  try {
    after(send);
  } catch {
    void send();
  }
}

/** Reclama la clave y, si es nueva, le escribe a Axel. true si salió (o lo aceptó el respaldo por email). */
export async function alertAdmin(key: string, text: string): Promise<boolean> {
  const [claimed] = await sql`insert into channel_events (key) values (${`admin:${key}`}) on conflict do nothing returning key`;
  if (!claimed) return false;
  return notifyAxel(text);
}

/** El texto del aviso: título, clínica y los datos que sirvan para ubicar el caso. Puro. */
export function adminAlertText(title: string, lines: Array<string | null | undefined | false>): string {
  return [`⚠️ *${title}*`, ...lines.filter(Boolean), "", "_Aviso automático de Turnia._"].join("\n");
}
