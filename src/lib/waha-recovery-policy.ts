/** Política determinista: nunca adivina la causa de un Connection Failure genérico. */
export type RecoveryCause = {
  kind: "healthy" | "network" | "restart_required" | "authentication" | "restriction" | "conflict" | "identity" | "connecting" | "stopped" | "unreachable" | "unknown";
  label: string;
  certainty: "observed" | "unknown";
  restartable: boolean;
};
export type RecoveryLog = { text: string; observedAt?: string | null; live?: boolean; at?: string | null };
export type RecoverySnapshot = {
  engine?: string | null; wahaVersion?: string | null; image?: string | null;
  configuredWhatsappVersion?: string | null; publishedWhatsappVersion?: string | null;
  startedAt?: string | null; memoryMb?: number | null; memoryLimitMb?: number | null;
};
export type RecoveryState = {
  connectionId: string; revision: number; phone: string; status: string; checkedAt: string;
  firstBadAt: string | null; observations: number; cause: RecoveryCause;
  attempts: string[]; attemptedIncidentAt?: string | null; leaseUntil?: string | null;
  outcome: "healthy" | "observing" | "manual" | "restarting" | "cooldown";
  reason: string; snapshot?: RecoverySnapshot; evidence: RecoveryLog[];
};

export const RECOVERY_CONFIRM_MS = 25_000;
export const STARTING_GRACE_MS = 120_000;
export const RECOVERY_MAX_PER_HOUR = 2;

export function diagnoseWaha(input: {
  status: string; identityMatches: boolean; restriction: boolean; restrictionKnown: boolean;
  httpStatus?: number; logs: RecoveryLog[]; now: number; since: number;
}): RecoveryCause {
  const cause = (kind: RecoveryCause["kind"], label: string, restartable = false, certainty: RecoveryCause["certainty"] = "observed"): RecoveryCause => ({ kind, label, restartable, certainty });
  if (input.httpStatus === 401 || input.httpStatus === 403) return cause("authentication", "La API rechazó la credencial; requiere revisión");
  if (/QR|PASSKEY/.test(input.status)) return cause("authentication", "Hace falta completar la vinculación desde el teléfono");
  if (input.status === "STOPPED") return cause("stopped", "La sesión está detenida; no se inicia automáticamente");
  if (input.status === "UNREACHABLE") return cause("unreachable", "No se pudo consultar WAHA; no demuestra por sí solo una caída");
  if (!input.identityMatches) return cause("identity", "No se pudo verificar que la sesión sea del número configurado");
  if (input.restriction) return cause("restriction", "whatsapp informa una restricción; no se reinicia");
  if (input.status === "WORKING") return cause("healthy", "Sesión conectada");
  // Solo evidencia reciente capturada en vivo, nunca el historial que vuelve por el websocket.
  const text = input.logs.filter(l => {
    const at = Date.parse(l.observedAt ?? "");
    return l.live === true && Number.isFinite(at) && at >= Math.max(input.since - 60_000, input.now - 180_000) && at <= input.now + 5_000;
  }).map(l => l.text).join("\n");
  if (/logged.?out|logging.?out|signed.?out|unauthorized|forbidden|bad.?session|device.?removed|\b(?:401|403)\b/i.test(text)) return cause("authentication", "Hay evidencia de pérdida de autenticación; requiere revisión");
  if (/banned|suspend|capped|reachout.?timelock|\b(?:463|475)\b/i.test(text)) return cause("restriction", "Hay evidencia de restricción de la cuenta; no se reinicia");
  if (/stream errored[^\n]{0,80}conflict|session[^\n]{0,30}(?:conflict|replaced)|connection replaced|\b440\b/i.test(text)) return cause("conflict", "Hay un conflicto de sesión; no se reinicia");
  if (!input.restrictionKnown) return cause("unknown", "No se pudieron descartar restricciones de la cuenta", false, "unknown");
  if (/restart required|stream errored[^\n]{0,100}\b515\b/i.test(text)) return cause("restart_required", "El motor pidió reiniciar la conexión", true);
  if (/\b(?:ECONNRESET|ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN)\b|connection (?:lost|terminated)|socket hang up/i.test(text)) return cause("network", "Error transitorio de conexión registrado en vivo", true);
  return cause(input.status === "STARTING" ? "connecting" : "unknown", input.status === "STARTING" ? "Reconectando; todavía sin causa confirmada" : "Causa no determinada: el estado o error genérico no alcanzan", false, "unknown");
}
