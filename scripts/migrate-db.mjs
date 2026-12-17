// Aplica supabase/schema.sql en la base antes de cada build de producción en
// Vercel, así nadie tiene que pegarlo a mano en el SQL Editor después de un
// cambio. El esquema es idempotente: correrlo de nuevo no borra datos.
// Nunca corre seed.sql. Después del esquema aplica los datos de supabase/data/*.sql, en orden
// (cargas puntuales de producción, como una demo armada: cada una se guarda en data_migrations).
//
// - Solo en Vercel con VERCEL_ENV=production (los previews no tocan la base).
// - Localmente o en CI no hace nada, salvo `npm run db:migrate` (usa DATABASE_URL).
// - De a una tabla por vez y salteando lo que ya está (scripts/schema-units.mjs): cada tabla va en su
//   transacción corta, con sus propios reintentos si está ocupada. Antes iba todo en una sola transacción que
//   rehacía unas cuarenta reglas de las tablas más usadas en cada deploy, y con pacientes escribiendo a Sofi
//   se cortaba (17/12/2026). El esquema es aditivo: si una tabla no se pudo actualizar, lo anterior queda
//   aplicado y el próximo deploy sigue desde ahí.
// - Si falla, corta el build: el deploy anterior sigue publicado. Para publicar igual, cargar
//   SKIP_DB_MIGRATION=1 en Vercel.
import { readFileSync, readdirSync } from "node:fs";
import postgres from "postgres";
import { createHash } from "node:crypto";
import { onScratchTable, schemaUnits, SCRATCH_TABLE } from "./schema-units.mjs";

const forced = process.argv.includes("--force");
const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;

function skip(reason) {
  console.log(`[db] No se actualiza la base: ${reason}.`);
  process.exit(0);
}

if (process.env.SKIP_DB_MIGRATION === "1") skip("SKIP_DB_MIGRATION=1");
if (!forced && process.env.VERCEL !== "1") skip("no es un build de Vercel");
if (!forced && process.env.VERCEL_ENV !== "production") skip(`build de ${process.env.VERCEL_ENV || "desarrollo"}, no de producción`);
if (!url) {
  if (forced) {
    console.error("[db] Falta DATABASE_URL.");
    process.exit(1);
  }
  skip("falta DATABASE_URL");
}

const target = new URL(url);
// channel_binding es de libpq: si se manda como parámetro de inicio, Postgres lo rechaza.
target.searchParams.delete("channel_binding");
const sql = postgres(target.toString(), { max: 1, connect_timeout: 30, prepare: false, onnotice: () => {} });
const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const dataDir = new URL("../supabase/data/", import.meta.url);
const dataFiles = readdirSync(dataDir).filter((f) => f.endsWith(".sql")).sort();
const dataScripts = dataFiles.map(file => ({ file, content: readFileSync(new URL(file, dataDir), "utf8") }));
const hash = createHash("sha256").update(schema);
for (const { file, content } of dataScripts) hash.update("\0" + file + "\0" + content);
const digest = hash.digest("hex");

// Lo que se aplica, en orden: el esquema por tabla y después cada archivo de datos entero.
const units = [
  ...schemaUnits(schema),
  ...dataScripts.map(({ file, content }) => ({ table: null, file, items: [{ table: null, text: content, check: null }] })),
];

// Una tabla ocupada (lock_timeout) o un deadlock suelen durar segundos: se reintenta esa tabla sola, esperando
// cada vez un poco más por el bloqueo (2 s, 3 s… hasta 10 s, mientras tanto esa tabla frena) y con una pausa
// entre intentos. Todo el deploy tiene un tope de tiempo. Las pruebas acortan las esperas.
const RETRYABLE = new Set(["55P03", "40P01"]);
const ATTEMPTS = Number(process.env.MIGRATE_ATTEMPTS) || 12;
const RETRY_MS = Number(process.env.MIGRATE_RETRY_MS) || 1_000;
const LOCK_MS = Number(process.env.MIGRATE_LOCK_MS) || 1_000;
const BUDGET_MS = Number(process.env.MIGRATE_BUDGET_MS) || 10 * 60_000;
const lockTimeout = (attempt) => Math.min(attempt + 1, 10) * LOCK_MS;
const pause = (attempt) => Math.min(attempt, 5) * RETRY_MS;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const label = (unit) => (unit.file ? `data/${unit.file}` : unit.table ? `tabla ${unit.table}` : "esquema");

/** El check o trigger del par tal como lo guarda el catálogo (el trigger, sin el nombre de la tabla). */
async function catalogDef(tx, check, relation) {
  const rows = check.kind === "constraint"
    ? await tx`select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = to_regclass(${relation}) and conname = ${check.name}`
    : await tx`select regexp_replace(pg_get_triggerdef(oid), ${" ON \\S+ "}, ' ON _ ') || ' ' || tgenabled::text as def
        from pg_trigger where tgrelid = to_regclass(${relation}) and tgname = ${check.name} and not tgisinternal`;
  return rows[0]?.def ?? null;
}

/**
 * ¿La sentencia ya está hecha? Las consultas miran el catálogo. Un check o trigger se arma en una tabla temporal
 * copiada de la real (que la toma solo para leer) y se compara con el que ya tiene: si es igual, no se toca la
 * tabla real. Ante cualquier duda, se aplica.
 */
async function alreadyApplied(tx, check) {
  if (!check) return false;
  if (check.kind === "query") return (await tx.unsafe(check.sql)).length > 0;
  try {
    return await tx.savepoint(async (sp) => {
      const current = await catalogDef(sp, check, `public.${check.table}`);
      if (current == null) return false;
      await sp.unsafe(`create temp table ${SCRATCH_TABLE} (like public.${check.table}) on commit drop`);
      await sp.unsafe(onScratchTable(check));
      const wanted = await catalogDef(sp, check, `pg_temp.${SCRATCH_TABLE}`);
      await sp.unsafe(`drop table pg_temp.${SCRATCH_TABLE}`);
      return wanted != null && wanted === current;
    });
  } catch (e) {
    if (RETRYABLE.has(e?.code)) throw e;
    return false;
  }
}

/** Aplica una unidad en su transacción. Devuelve cuántas sentencias corrió y cuántas ya estaban. */
async function applyUnit(unit, attempt, progress) {
  return sql.begin(async (tx) => {
    // Un deploy no puede esperar indefinidamente con bloqueos que frenan a producción.
    await tx`select set_config('lock_timeout', ${`${lockTimeout(attempt)}ms`}, true)`;
    await tx`select set_config('statement_timeout', '60s', true)`;
    await tx`select set_config('idle_in_transaction_session_timeout', '60s', true)`;
    let ran = 0;
    let skipped = 0;
    for (const item of unit.items) {
      progress.statement = item.text;
      if (await alreadyApplied(tx, item.check)) {
        skipped++;
        continue;
      }
      await tx.unsafe(item.text);
      ran++;
    }
    return { ran, skipped };
  });
}

/** Quién tiene tomada la tabla (o, sin tabla, las transacciones largas), para el log y el aviso. */
async function holders(table) {
  const rows = table
    ? await sql`
        select a.pid, a.state as estado, a.application_name as app, a.usename as usuario,
          round(extract(epoch from now() - coalesce(a.xact_start, a.query_start)))::int as segundos,
          a.wait_event_type as espera, string_agg(distinct l.mode, ', ') as modos,
          left(regexp_replace(a.query, ${"\\s+"}, ' ', 'g'), 160) as consulta
        from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where l.granted and l.relation = to_regclass(${`public.${table}`}) and a.pid <> pg_backend_pid()
        group by a.pid, a.state, a.application_name, a.usename, a.xact_start, a.query_start, a.wait_event_type, a.query
        order by segundos desc nulls last limit 5`
    : await sql`
        select a.pid, a.state as estado, a.application_name as app, a.usename as usuario,
          round(extract(epoch from now() - a.xact_start))::int as segundos, a.wait_event_type as espera, null as modos,
          left(regexp_replace(a.query, ${"\\s+"}, ' ', 'g'), 160) as consulta
        from pg_stat_activity a
        where a.xact_start < now() - interval '2 seconds' and a.pid <> pg_backend_pid() and a.datname = current_database()
        order by a.xact_start limit 5`;
  return rows;
}

/** Texto corto de lo que pasó, para el log y el aviso. */
function diagnosis(e, unit, statement, who) {
  const lines = [`Error: ${e?.code ? `[${e.code}] ` : ""}${e instanceof Error ? e.message : e}`];
  for (const key of ["detail", "hint", "where", "table_name", "constraint_name"]) if (e?.[key]) lines.push(`${key}: ${String(e[key]).slice(0, 300)}`);
  if (unit) lines.push(`Paso: ${label(unit)} · ${String(statement ?? "").replace(/\s+/g, " ").slice(0, 160)}`);
  if (unit?.table && RETRYABLE.has(e?.code)) lines.push(`Esperaba: ${unit.table}`);
  for (const b of who ?? []) lines.push(`Lo tenía: pid ${b.pid} · ${b.estado ?? "?"} · ${b.app || "sin app"} · ${b.usuario ?? "?"} · ${b.segundos ?? "?"} s · ${b.modos ?? b.espera ?? ""} · ${b.consulta ?? ""}`);
  return lines.join("\n");
}

/** Aviso a Axel por la línea general de WhatsApp (la misma de los avisos técnicos), solo en producción. */
async function alertAxel(text) {
  const url = process.env.WAHA_URL?.replace(/\/$/, "");
  if (!url || !process.env.WAHA_API_KEY || process.env.MIGRATE_ALERT === "0" || process.env.VERCEL_ENV !== "production") return;
  try {
    const res = await fetch(`${url}/api/sendText`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Api-Key": process.env.WAHA_API_KEY },
      body: JSON.stringify({ session: process.env.WAHA_SESSION || "default", chatId: "5491164090022@c.us", text }),
      signal: AbortSignal.timeout(10_000),
    });
    console.log(`[db] Aviso a Axel por WhatsApp: HTTP ${res.status}.`);
  } catch (err) {
    console.error(`[db] No se pudo avisar a Axel: ${err instanceof Error ? err.message : err}`);
  }
}

// Dos deploys a la vez no aplican el esquema al mismo tiempo. Con el pooler de Supabase (modo transacción) no
// sirve un bloqueo de sesión, así que se usa una fila: vence sola a los 15 minutos si un build se cayó.
const lease = `${(process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7)}:${process.pid}:${Date.now()}`;
async function takeLease(deadline) {
  for (;;) {
    const rows = await sql`
      insert into turnia_deploy_schema (name, digest) values ('lock', ${lease})
      on conflict (name) do update set digest = excluded.digest, applied_at = now()
        where turnia_deploy_schema.applied_at < now() - interval '15 minutes'
      returning digest`;
    if (rows.length) return;
    if (Date.now() > deadline) throw new Error("Otro deploy está actualizando la base y no terminó a tiempo.");
    console.log("[db] Otro deploy está actualizando la base: espero que termine.");
    await sleep(Math.min(5_000, 5 * RETRY_MS));
  }
}

const started = Date.now();
const deadline = started + BUDGET_MS;
let leased = false;
let failedUnit = null;
let failedStatement = null;
try {
  await sql`create table if not exists turnia_deploy_schema (name text primary key, digest text not null, applied_at timestamptz not null default now())`;
  const lastDigest = async () => (await sql`select digest from turnia_deploy_schema where name = 'main'`)[0]?.digest;
  if (!forced && (await lastDigest()) === digest) {
    console.log("[db] Sin cambios en el esquema o los datos: no se reaplica DDL.");
  } else {
    await takeLease(deadline);
    leased = true;
    if (!forced && (await lastDigest()) === digest) {
      console.log("[db] Otro deploy ya aplicó este esquema: no se reaplica DDL.");
    } else {
      let ran = 0;
      let skipped = 0;
      let touched = 0;
      for (const unit of units) {
        const progress = { statement: unit.items[0]?.text };
        for (let attempt = 1; ; attempt++) {
          try {
            const result = await applyUnit(unit, attempt, progress);
            ran += result.ran;
            skipped += result.skipped;
            if (result.ran) touched++;
            break;
          } catch (e) {
            if (!RETRYABLE.has(e?.code) || attempt >= ATTEMPTS || Date.now() + pause(attempt) > deadline) {
              failedUnit = unit;
              failedStatement = progress.statement;
              throw e;
            }
            const who = await holders(unit.table).catch(() => []);
            console.warn(`[db] Intento ${attempt} de ${ATTEMPTS} (${label(unit)}), reintento en ${pause(attempt) / 1000} s.\n${diagnosis(e, unit, progress.statement, who)}`);
            await sleep(pause(attempt));
          }
        }
      }
      await sql`insert into turnia_deploy_schema (name, digest) values ('main', ${digest}) on conflict (name) do update set digest = excluded.digest, applied_at = now()`;
      console.log(`[db] Base actualizada con supabase/schema.sql y ${dataFiles.length} archivo(s) de datos en ${Date.now() - started} ms (${target.hostname}): ${ran} sentencia(s) aplicada(s) en ${touched} paso(s), ${skipped} ya estaban.`);
    }
  }
} catch (e) {
  const code = e && typeof e === "object" && "code" in e ? ` [${e.code}]` : "";
  const who = RETRYABLE.has(e?.code) ? await holders(failedUnit?.table).catch(() => []) : [];
  const text = diagnosis(e, failedUnit, failedStatement, who);
  console.error(`[db] No se pudo actualizar la base (${target.hostname})${code}: ${e instanceof Error ? e.message : e}`);
  console.error(`[db] Diagnóstico:\n${text}`);
  await alertAxel(`⚠️ *Deploy de Turnia cortado: no se pudo actualizar la base*\nCommit: ${(process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7)}\n${text}\n\nSigue publicada la versión anterior. Lo que ya se aplicó queda; el próximo deploy sigue desde ahí.`);
  console.error("[db] El build se corta para no publicar código con la base vieja. Si necesitás publicar igual, cargá SKIP_DB_MIGRATION=1 en Vercel.");
  process.exitCode = 1;
} finally {
  if (leased) await sql`delete from turnia_deploy_schema where name = 'lock' and digest = ${lease}`.catch(() => {});
  await sql.end({ timeout: 5 });
}
