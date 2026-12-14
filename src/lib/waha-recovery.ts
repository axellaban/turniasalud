import "server-only";
import { sql, json } from "./db";
import { demoWahaConnection, wahaConnections, type WahaConnection, type DemoWahaConnection } from "./waha-connections";
import { AXEL_WHATSAPP } from "./sales/contacto-axel";
import { easypanelConfig, recordSessionStatus, restrictionOf } from "./infra-radar";
import { diagnoseWaha, RECOVERY_CONFIRM_MS, RECOVERY_MAX_PER_HOUR, STARTING_GRACE_MS, type RecoveryLog, type RecoverySnapshot, type RecoveryState } from "./waha-recovery-policy";

type Connection = WahaConnection | DemoWahaConnection;
type Session = { status?: string; me?: { id?: string; reachoutTimelock?: { isActive?: boolean }; messageCapping?: { cappingStatus?: string } }; engine?: { engine?: string } };
type Service = { projectName: string; name: string; type: string; source?: { image?: string }; resources?: { memoryLimit?: number } };
type Target = { id: string; url: string; session: string; service: string; phone: string };
const stateKey = (id: string) => "waha-recovery:" + id;

/** Solo líneas propias habilitadas y la demo. Nunca el WAHA general ni el personal 0022. */
function connections(): Connection[] {
  return [...wahaConnections(), ...[demoWahaConnection()].filter((c): c is DemoWahaConnection => c !== null)].filter(c => c.enabled && c.phone !== AXEL_WHATSAPP);
}
async function panel<T>(path: string, query?: Record<string, string>): Promise<T> {
  const c = easypanelConfig();
  if (!c) throw new Error("Radar sin configurar");
  const r = await fetch(c.url + "/" + path + (query ? "?" + new URLSearchParams(query) : ""), { headers: { Authorization: "Bearer " + c.token }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!r.ok) throw new Error("No se pudo consultar Easypanel");
  const body = await r.json();
  return body?.json ?? body;
}
async function services() { return (await panel<{ services: Service[] }>("listProjectsAndServices")).services; }
function serviceFor(c: Connection, rows: Service[]) {
  const host = easypanelConfig()?.host;
  return rows.find(s => s.type === "app" && new URL(c.url).host === `${s.projectName}-${s.name}.${host}`);
}
export async function wahaHealthTargets(): Promise<Target[]> {
  const own = connections();
  if (!own.length) return [];
  const rows = await services();
  return own.flatMap(c => {
    const s = serviceFor(c, rows);
    return s ? [{ id: c.id, url: c.url, session: c.session, service: s.projectName + "/" + s.name, phone: c.phone.slice(-4) }] : [];
  });
}
async function session(c: Connection) {
  try {
    const r = await fetch(c.url.replace(/\/$/, "") + "/api/sessions/" + encodeURIComponent(c.session), { headers: { "X-Api-Key": c.apiKey }, signal: AbortSignal.timeout(6000), cache: "no-store" });
    return { httpStatus: r.status, data: r.ok ? await r.json() as Session : null };
  } catch { return { httpStatus: 0, data: null }; }
}
function facts(c: Connection, result: Awaited<ReturnType<typeof session>>) {
  const s = result.data;
  const phone = s?.me?.id?.split("@")[0].split(":")[0];
  return {
    status: s?.status ?? "UNREACHABLE", httpStatus: result.httpStatus,
    identityMatches: phone === c.phone,
    restriction: Boolean(restrictionOf(s?.me ?? null)),
    restrictionKnown: s?.me?.messageCapping?.cappingStatus === "NONE" && s.me.reachoutTimelock?.isActive !== true,
  };
}
async function snapshot(c: Connection, s: Session | null): Promise<RecoverySnapshot> {
  const result: RecoverySnapshot = { engine: s?.engine?.engine ?? null };
  await Promise.allSettled([
    (async () => {
      const rows = await services(), own = serviceFor(c, rows);
      if (!own) return;
      result.image = own.source?.image ?? null;
      result.memoryLimitMb = own.resources?.memoryLimit ?? null;
      const [d, monitor] = await Promise.all([
        panel<{ env?: string }>("inspectAppService", { projectName: own.projectName, serviceName: own.name }),
        panel<Array<{ projectName: string; serviceName: string; stats?: { memory?: { usage?: number } } }>>("getMonitorTableData").catch(() => []),
      ]);
      const usage = monitor.find(m => m.projectName === own.projectName && m.serviceName === own.name)?.stats?.memory?.usage;
      result.memoryMb = typeof usage === "number" ? Math.round(usage / 1048576) : null;
      const configured = /^WAHA_NOWEB_WA_VERSION=(.*)$/m.exec(d.env ?? "")?.[1]?.trim().replace(/^['"]|['"]$/g, "");
      result.configuredWhatsappVersion = configured && /^(?:\d+\.\d+\.\d+|auto-web|auto-baileys)$/.test(configured) ? configured : null;
    })(),
    (async () => {
      const r = await fetch(c.url.replace(/\/$/, "") + "/api/server/version", { headers: { "X-Api-Key": c.apiKey }, signal: AbortSignal.timeout(4000) });
      if (r.ok) result.wahaVersion = String((await r.json()).version ?? "").slice(0, 40);
    })(),
    (async () => {
      const r = await fetch(c.url.replace(/\/$/, "") + "/api/server/status", { headers: { "X-Api-Key": c.apiKey }, signal: AbortSignal.timeout(4000) });
      if (r.ok) { const at = (await r.json()).startTimestamp; if (typeof at === "number" && Number.isFinite(at)) result.startedAt = new Date(at).toISOString(); }
    })(),
    (async () => {
      const r = await fetch("https://web.whatsapp.com/sw.js", { headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Sec-Fetch-Site": "none" }, signal: AbortSignal.timeout(4000) });
      if (r.ok) { const m = /\\?"client_revision\\?":\s*(\d+)/.exec(await r.text()); result.publishedWhatsappVersion = m ? "2.3000." + m[1] : null; }
    })(),
  ]);
  return result;
}

/** El VPS consulta WAHA cada 30 s. Solo llama acá ante cambios o fallas: no mantiene Neon activo por cada chequeo. */
export async function inspectWahaHealth(connectionId: string, mode: "observe" | "recover" = "observe") {
  const c = connections().find(x => x.id === connectionId);
  if (!c) return { outcome: "inactive", retryAfterSeconds: 300 };
  const key = stateKey(c.id), now = Date.now(), iso = new Date(now).toISOString();
  const result = await session(c), f = facts(c, result);
  const rows = await sql<{ value: RecoveryState }[]>`select value from infra_radar_state where key = ${key}`;
  const before = rows[0]?.value;
  const since = before?.firstBadAt ? Date.parse(before.firstBadAt) : now;
  const activeTargets = await wahaHealthTargets().catch(() => []);
  const target = activeTargets.find(t => t.id === c.id);
  const logs = target ? await sql<{ detail: RecoveryLog }[]>`select detail from infra_radar_events where kind = 'log' and subject = ${target.service} and created_at >= now() - interval '4 minutes' order by created_at desc limit 30` : [];
  const diagnosticLogs = logs.map(x => x.detail).filter(l => l.live && l.observedAt && Date.parse(l.observedAt) >= now - 180_000);
  const evidence = diagnosticLogs.slice(0, 8);
  const cause = diagnoseWaha({ ...f, logs: diagnosticLogs, now, since });
  const healthy = f.status === "WORKING" && f.identityMatches && !f.restriction;
  const details = !healthy && (!before?.firstBadAt || !before.snapshot) ? await snapshot(c, result.data) : before?.snapshot;
  await recordSessionStatus({ line: c.id, session: c.session, status: f.status === "WORKING" && !f.identityMatches ? "IDENTITY_MISMATCH" : f.status, phone: c.phone, at: iso });
  const decision = await sql.begin(async tx => {
    await tx`insert into infra_radar_state (key, value) values (${key}, '{}'::jsonb) on conflict do nothing`;
    const [row] = await tx<{ value: Partial<RecoveryState> }[]>`select value from infra_radar_state where key = ${key} for update`;
    const old = row.value;
    if ((old.revision ?? 0) > c.revision) return { state: null, restart: false };
    const attempts = (old.attempts ?? []).filter(at => Date.parse(at) > now - 3600_000);
    const firstBadAt = healthy ? null : old.firstBadAt ?? iso;
    const state: RecoveryState = {
      connectionId: c.id, revision: c.revision, phone: c.phone.slice(-4), status: f.status, checkedAt: iso,
      firstBadAt, observations: healthy ? 0 : (old.observations ?? 0) + 1,
      cause, attempts, attemptedIncidentAt: old.attemptedIncidentAt, leaseUntil: old.leaseUntil,
      outcome: healthy ? "healthy" : "manual", reason: healthy ? "Conexión verificada" : cause.label,
      snapshot: details, evidence: evidence.length ? evidence : old.evidence ?? [],
    };
    let restart = false;
    if (healthy) { state.leaseUntil = null; state.attemptedIncidentAt = null; }
    else if (old.leaseUntil && Date.parse(old.leaseUntil) > now) { state.outcome = "restarting"; state.reason = "Esperando la verificación del intento en curso"; }
    else if (old.attemptedIncidentAt === firstBadAt) { state.reason = "El intento automático no recuperó la conexión; requiere revisión"; }
    else if (cause.restartable && target && (f.status === "FAILED" || f.status === "STARTING")) {
      const age = now - Date.parse(firstBadAt!);
      const grace = f.status === "STARTING" ? STARTING_GRACE_MS : RECOVERY_CONFIRM_MS;
      if (state.observations < 2 || age < grace) { state.outcome = "observing"; state.reason = "Confirmando la falla antes de intervenir"; }
      else if (mode !== "recover" || process.env.WAHA_RECOVERY_DISABLED === "true") { state.outcome = "observing"; state.reason = "Recuperación automática en modo observación"; }
      else if (attempts.length >= RECOVERY_MAX_PER_HOUR) { state.outcome = "cooldown"; state.reason = "Se alcanzó el límite de dos intentos por hora"; }
      else {
        state.attempts = [...attempts, iso]; state.attemptedIncidentAt = firstBadAt; state.leaseUntil = new Date(now + 90_000).toISOString();
        state.outcome = "restarting"; state.reason = "Reiniciando solo esta sesión, conservando la vinculación"; restart = true;
      }
    }
    await tx`update infra_radar_state set value = ${json(state)}, updated_at = now() where key = ${key}`;
    if (old.status !== state.status || old.cause?.kind !== cause.kind || restart || old.outcome !== state.outcome) await tx`insert into infra_radar_events (kind, subject, detail) values (${restart ? "recovery_attempt" : healthy && old.firstBadAt ? "recovery_verified" : "diagnosis"}, ${c.id}, ${json({ status: state.status, cause: state.cause, outcome: state.outcome, reason: state.reason, snapshot: state.snapshot })})`;
    return { state, restart };
  });
  if (!decision.state) return { outcome: "inactive", retryAfterSeconds: 300 };
  if (decision.restart) {
    // Revalidación justo antes de la única mutación: jamás reiniciar una sesión que ya volvió o cambió de cuenta.
    const latest = facts(c, await session(c));
    if (!latest.identityMatches || latest.restriction || !latest.restrictionKnown || !["FAILED", "STARTING"].includes(latest.status)) return { outcome: "recheck", retryAfterSeconds: 30 };
    try {
      const r = await fetch(c.url.replace(/\/$/, "") + "/api/sessions/" + encodeURIComponent(c.session) + "/restart", { method: "POST", headers: { "X-Api-Key": c.apiKey, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error("Reinicio no aceptado");
    } catch {
      await sql`insert into infra_radar_events (kind, subject, detail) values ('recovery_failed', ${c.id}, ${json({ reason: "El intento no pudo completarse; no se repite automáticamente" })})`;
    }
  }
  return { outcome: decision.state.outcome, status: f.status, cause: cause.kind, retryAfterSeconds: mode === "recover" && process.env.WAHA_RECOVERY_DISABLED !== "true" && ["observing", "restarting"].includes(decision.state.outcome) ? 30 : 300 };
}
