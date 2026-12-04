import "server-only";
import { sql } from "../db";
import { DIMENSIONS, INTENTS, SITUATIONS, VALID_CELLS, isValidCell, type Dimension } from "./cases";
import type { LabFinding } from "./judge";
import type { LabProposal } from "./proposals";
import { allCases, type LabResult, type LabRun } from "./runs";
import { SCORE_RULE, aggregateReviews, type Dims, type RunAggregate, type Verdict } from "./score";

// Lo que muestran las pantallas del Laboratorio de Sofi (Panel → Turnia → Laboratorio de Sofi).

export const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

export const INTENT_LABEL: Record<string, string> = {
  agendar: "Turno nuevo",
  reprogramar: "Reprogramar",
  cancelar: "Cancelar",
  confirmar: "Confirmar o consultar su turno",
  consulta_informativa: "Precio, cobertura o información",
  consulta_clinica: "Consulta clínica",
  urgencia: "Dolor o urgencia",
  receta: "Receta",
  resultados: "Resultados",
  orden_medica: "Orden médica",
  facturacion: "Facturación",
  encuesta: "Encuesta",
  otro: "Otro",
};

export const SITUATION_LABEL: Record<string, string> = {
  con_lugar: "Con lugar",
  agenda_llena: "Agenda llena",
  pide_profesional: "Pide profesional",
  pide_franja: "Pide franja horaria",
  dia_sin_atencion: "Día sin atención",
  para_otra_persona: "Para otra persona",
  mensajes_seguidos: "Mensajes seguidos",
  falla_agenda: "Falla la agenda",
  sin_agenda: "Sin agenda",
};

type ReviewRow = { score: string | null; critical: boolean; dims: Dims | null; findings: LabFinding[] | null; is_test: boolean; score_rule: number | null };

export type Overview = {
  latest: LabRun | null;
  previous: LabRun | null;
  running: LabRun | null;
  history: Array<Pick<LabRun, "id" | "score" | "spread" | "prompt_hash" | "finished_at" | "critical_count">>;
  /** oldRule: cuántas de esas charlas se puntuaron con una regla anterior (no se comparan con la batería). */
  real: RunAggregate & { count: number; oldRule: number };
  tests: RunAggregate & { count: number; oldRule: number };
  pending: number;
  experimentsReady: number;
  failing: Array<{ text: string; dim: Dimension; count: number; cases: string[] }>;
  realProblems: Array<{ text: string; dim: string; count: number; example: string }>;
};

const asAggregate = (rows: ReviewRow[]) => ({
  ...aggregateReviews(rows.map((r) => ({ score: num(r.score), critical: r.critical, dims: r.dims }))),
  count: rows.length,
  oldRule: rows.filter((r) => (r.score_rule ?? 1) < SCORE_RULE).length,
});

export async function labOverview(clinicId: string): Promise<Overview> {
  const [batteries, [running], reviews, [counts]] = await Promise.all([
    sql<LabRun[]>`
      select * from lab_runs where clinic_id = ${clinicId} and kind = 'bateria' and status = 'terminada' and score is not null
      order by finished_at desc limit 8`,
    sql<LabRun[]>`select * from lab_runs where clinic_id = ${clinicId} and status in ('preparando', 'corriendo', 'puntuando') order by created_at desc limit 1`,
    sql<ReviewRow[]>`
      select score, critical, dims, findings, is_test, score_rule from lab_reviews
      where clinic_id = ${clinicId} and error is null and reviewed_at > now() - interval '7 days'`,
    sql<Array<{ pending: number; ready: number }>>`
      select count(*) filter (where status = 'pendiente')::int as pending,
        count(*) filter (where status = 'pendiente' and experiment_run_id is not null)::int as ready
      from lab_proposals where clinic_id = ${clinicId}`,
  ]);
  const latest = batteries[0] ?? null;
  // Solo se comparan baterías del mismo modelo (Haiku en el laboratorio; la primera fue con Opus).
  const sameModel = batteries.filter((b) => (b.agent_llm ?? null) === (latest?.agent_llm ?? null) && b.engine === latest?.engine);
  const failing = new Map<string, { text: string; dim: Dimension; count: number; cases: Set<string> }>();
  if (latest) {
    const results = await sql<Array<Pick<LabResult, "case_id" | "conditions" | "checks">>>`
      select case_id, conditions, checks from lab_results where run_id = ${latest.id} and judged`;
    for (const r of results) {
      for (const v of [...(r.conditions ?? []), ...(r.checks ?? [])]) {
        if (v.pass) continue;
        const item = failing.get(v.text) ?? { text: v.text, dim: v.dim, count: 0, cases: new Set<string>() };
        item.count++;
        item.cases.add(latest.cases.find((c) => c.id === r.case_id)?.titulo ?? r.case_id);
        failing.set(v.text, item);
      }
    }
  }
  const problems = new Map<string, { text: string; dim: string; count: number; example: string }>();
  for (const r of reviews.filter((x) => !x.is_test)) {
    for (const f of r.findings ?? []) {
      const key = f.problema.trim().toLowerCase();
      const item = problems.get(key) ?? { text: f.problema, dim: f.dimension, count: 0, example: f.cita };
      item.count++;
      problems.set(key, item);
    }
  }
  return {
    latest,
    previous: sameModel[1] ?? null,
    running: running ?? null,
    history: sameModel.slice().reverse(),
    real: asAggregate(reviews.filter((r) => !r.is_test)),
    tests: asAggregate(reviews.filter((r) => r.is_test)),
    pending: counts?.pending ?? 0,
    experimentsReady: counts?.ready ?? 0,
    failing: [...failing.values()].map((f) => ({ ...f, cases: [...f.cases] })).sort((a, b) => b.count - a.count).slice(0, 8),
    realProblems: [...problems.values()].sort((a, b) => b.count - a.count).slice(0, 6),
  };
}

/** La charla que más baja una celda en la última batería, con el motivo, para ir directo a arreglarla. */
export type CellWorst = { run_id: string; case_id: string; title: string; score: number; critical: boolean; reason: string | null };
export type CoverageCell = { intent: string; situation: string; cases: number; score: number | null; real: number; worst?: CellWorst };

type WorstRow = { case_id: string; score: string; critical: boolean; conditions: Verdict[] | null; checks: Verdict[] | null; findings: LabFinding[] | null };

/** Por qué bajó una charla: la condición crítica que no cumplió, si no la primera que no cumplió, si no el primer hallazgo. Puro. */
export function worstReason(r: Pick<WorstRow, "conditions" | "checks" | "findings">): string | null {
  const failed = [...(r.conditions ?? []), ...(r.checks ?? [])].filter((v) => !v.pass);
  const pick = failed.find((v) => v.critical) ?? failed[0];
  if (pick) return pick.reason ? `${pick.text} → ${pick.reason}` : pick.text;
  return r.findings?.[0]?.problema ?? null;
}

export async function labCoverage(clinicId: string): Promise<{
  cells: CoverageCell[];
  intents: string[];
  situations: string[];
  coverage: number | null;
  reviewed: number;
  testedCells: number;
  validCells: number;
  missingValid: number;
  uncoveredWithReal: CoverageCell[];
  latestRunId: string | null;
}> {
  const cases = await allCases(clinicId);
  const [latest] = await sql<Array<{ id: string }>>`
    select id from lab_runs where clinic_id = ${clinicId} and kind = 'bateria' and status = 'terminada' order by finished_at desc limit 1`;
  const scores = latest
    ? await sql<Array<{ case_id: string; score: string | null }>>`
        select case_id, avg(score) as score from lab_results where run_id = ${latest.id} and score is not null group by case_id`
    : [];
  const real = await sql<Array<{ intent: string; situation: string; n: number }>>`
    select intent, situation, count(*)::int as n from lab_reviews
    where clinic_id = ${clinicId} and not is_test and error is null and intent is not null and situation is not null
      and reviewed_at > now() - interval '30 days'
    group by 1, 2`;
  const key = (i: string, s: string) => `${i}|${s}`;
  const cells = new Map<string, CoverageCell>();
  const cell = (i: string, s: string) => {
    const k = key(i, s);
    if (!cells.has(k)) cells.set(k, { intent: i, situation: s, cases: 0, score: null, real: 0 });
    return cells.get(k) as CoverageCell;
  };
  const caseScores = new Map(scores.map((s) => [s.case_id, num(s.score)]));
  const sums = new Map<string, number[]>();
  for (const c of cases) {
    const x = cell(c.intent, c.situation);
    x.cases++;
    const s = caseScores.get(c.id);
    if (s !== null && s !== undefined) sums.set(key(c.intent, c.situation), [...(sums.get(key(c.intent, c.situation)) ?? []), s]);
  }
  for (const [k, values] of sums) {
    const x = cells.get(k);
    if (x) x.score = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  }
  // La peor charla de cada celda que no llega a 85: qué caso es y por qué bajó.
  const worstRows = latest
    ? await sql<WorstRow[]>`
        select case_id, score, critical, conditions, checks, findings from lab_results
        where run_id = ${latest.id} and score is not null and score < 85 order by score`
    : [];
  for (const r of worstRows) {
    const c = cases.find((x) => x.id === r.case_id);
    if (!c) continue;
    const x = cells.get(key(c.intent, c.situation));
    if (!x || x.worst) continue;
    x.worst = { run_id: latest?.id ?? "", case_id: r.case_id, title: c.titulo, score: Math.round(Number(r.score)), critical: r.critical, reason: worstReason(r) };
  }
  for (const r of real) cell(r.intent, r.situation).real += r.n;
  const reviewed = real.reduce((a, r) => a + r.n, 0);
  const covered = real.filter((r) => (cells.get(key(r.intent, r.situation))?.cases ?? 0) > 0).reduce((a, r) => a + r.n, 0);
  const all = [...cells.values()];
  for (const [i, s] of VALID_CELLS) cell(i, s);
  const usedIntents = INTENTS.filter((i) => all.concat([...cells.values()]).some((c) => c.intent === i));
  const usedSituations = SITUATIONS.filter((s) => [...cells.values()].some((c) => c.situation === s));
  const valid = [...cells.values()].filter((c) => isValidCell(c.intent, c.situation));
  return {
    intents: usedIntents,
    situations: usedSituations,
    coverage: reviewed ? Math.round((covered / reviewed) * 100) : null,
    reviewed,
    cells: [...cells.values()],
    testedCells: valid.filter((c) => c.cases > 0).length,
    validCells: VALID_CELLS.length,
    missingValid: valid.filter((c) => !c.cases).length,
    uncoveredWithReal: [...cells.values()].filter((c) => !c.cases && c.real > 0).sort((a, b) => b.real - a.real),
    latestRunId: latest?.id ?? null,
  };
}

export type RunProgress = {
  result_count: number;
  evaluated_count: number;
  skipped_count: number;
  pending_simulations: number;
  pending_evaluations: number;
};

export async function labRuns(clinicId: string, kind?: string): Promise<Array<LabRun & RunProgress>> {
  return sql<Array<LabRun & RunProgress>>`
    select l.*, p.* from (
      select * from lab_runs where clinic_id = ${clinicId} ${kind ? sql`and kind = ${kind}` : sql``}
      order by created_at desc limit 60
    ) l cross join lateral (
      select count(*)::int as result_count,
        count(*) filter (where judged and score is not null)::int as evaluated_count,
        count(*) filter (where judged and score is null)::int as skipped_count,
        count(*) filter (where not judged and el_status in ('pendiente', 'simulando'))::int as pending_simulations,
        count(*) filter (where not judged and coalesce(el_status, '') not in ('pendiente', 'simulando')
          and exists (select 1 from jsonb_array_elements(coalesce(transcript, '[]'::jsonb)) line
            where line->>'role' = 'sofi' and coalesce(line->>'text', '') <> ''))::int as pending_evaluations
      from lab_results where run_id = l.id
    ) p order by l.created_at desc`;
}

export async function labProposals(clinicId: string): Promise<LabProposal[]> {
  return sql<LabProposal[]>`
    select * from lab_proposals where clinic_id = ${clinicId} or clinic_id is null
    order by case status when 'pendiente' then 0 when 'probando' then 1 when 'aprobada' then 2 else 3 end, created_at desc
    limit 80`;
}

export type ReviewListItem = {
  conversation_id: string;
  is_test: boolean;
  score: string | null;
  critical: boolean;
  dims: Dims | null;
  intent: string | null;
  situation: string | null;
  summary: string | null;
  findings: LabFinding[] | null;
  error: string | null;
  reviewed_at: string;
  started_at: string;
  channel: string;
  prompt_hash: string | null;
};

export async function labReviews(clinicId: string, filter: "todas" | "pruebas" | "reales" | "bajas"): Promise<ReviewListItem[]> {
  return sql<ReviewListItem[]>`
    select r.*, c.started_at, c.channel from lab_reviews r join conversations c on c.id = r.conversation_id
    where r.clinic_id = ${clinicId}
      ${filter === "pruebas" ? sql`and r.is_test` : filter === "reales" ? sql`and not r.is_test` : filter === "bajas" ? sql`and r.score < 70` : sql``}
    order by c.started_at desc limit 80`;
}

export async function labCriteria(clinicId: string): Promise<Array<{ id: string; clinic_id: string | null; text: string; created_by: string | null; created_at: string }>> {
  return sql`select id, clinic_id, text, created_by, created_at from lab_criteria where clinic_id is null or clinic_id = ${clinicId} order by created_at desc`;
}

export async function labSavedCases(clinicId: string): Promise<Array<{ id: string; title: string; intent: string; situation: string; source: string; active: boolean; created_at: string }>> {
  return sql`select id, title, intent, situation, source, active, created_at from lab_cases where clinic_id is null or clinic_id = ${clinicId} order by created_at desc`;
}

export const DIMS: Dimension[] = DIMENSIONS;

export type EvidenceLink = { kind: "laboratorio"; run_id: string; case_id: string } | { kind: "real"; conversation_id: string };

/** Busca la charla de donde salió una cita (laboratorio o real, últimos 14 días). */
export async function findEvidence(clinicId: string, cita: string): Promise<EvidenceLink | null> {
  // El tramo más largo sin comillas: en el JSON guardado las comillas aparecen escapadas.
  const piece = cita.split(/[«»"“”]/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0]?.slice(0, 60) ?? "";
  if (piece.length < 12) return null;
  const like = `%${piece.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const [lab] = await sql<Array<{ run_id: string; case_id: string }>>`
    select r.run_id, r.case_id from lab_results r join lab_runs l on l.id = r.run_id
    where l.clinic_id = ${clinicId} and l.created_at > now() - interval '14 days' and r.transcript::text ilike ${like}
    order by l.created_at desc limit 1`;
  if (lab) return { kind: "laboratorio", ...lab };
  const [real] = await sql<Array<{ id: string }>>`
    select id from conversations where clinic_id = ${clinicId} and started_at > now() - interval '14 days' and transcript::text ilike ${like}
    order by started_at desc limit 1`;
  return real ? { kind: "real", conversation_id: real.id } : null;
}
