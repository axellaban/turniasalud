import { NextResponse } from "next/server";
import { z } from "zod";
import { easypanelConfig, verifyRadarSecret } from "@/lib/infra-radar";
import { inspectWahaHealth, wahaHealthTargets } from "@/lib/waha-recovery";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const input = z.object({ connectionId: z.string().regex(/^[a-z0-9-]{1,60}$/), mode: z.enum(["observe", "recover"]).default("observe") }).strict();
function authorized(request: Request) { return easypanelConfig() && verifyRadarSecret(request.headers.get("authorization")); }
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try { return NextResponse.json({ targets: await wahaHealthTargets() }); }
  catch { return NextResponse.json({ error: "No se pudieron leer las conexiones" }, { status: 503 }); }
}
export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  try { return NextResponse.json(await inspectWahaHealth(body.data.connectionId, body.data.mode)); }
  catch { return NextResponse.json({ error: "No se pudo completar la revisión; no se reintentó la sesión" }, { status: 503 }); }
}
