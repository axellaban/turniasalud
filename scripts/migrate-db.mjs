// Aplica supabase/schema.sql en la base antes de cada build de producción en
// Vercel, así nadie tiene que pegarlo a mano en el SQL Editor de Neon después
// de un cambio. El esquema es idempotente: correrlo de nuevo no borra datos.
// Nunca corre seed.sql. Después del esquema aplica los datos de supabase/data/*.sql, en orden
// (cargas puntuales de producción, como una demo armada: cada una se guarda en data_migrations).
//
// - Solo en Vercel con VERCEL_ENV=production (los previews no tocan la base).
// - Localmente o en CI no hace nada, salvo `npm run db:migrate` (usa DATABASE_URL).
// - Si falla, corta el build: el deploy anterior sigue publicado y la base no
//   queda a medias (todo va en una transacción). Para publicar igual, cargar
//   SKIP_DB_MIGRATION=1 en Vercel.
import { readFileSync, readdirSync } from "node:fs";
import postgres from "postgres";
import { createHash } from "node:crypto";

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

// Un bloqueo de producción (lock_timeout) o un deadlock suelen durar segundos: se reintenta antes de cortar
// el build (17/12/2026: la publicación del #372 se cortó y la anterior siguió en línea).
// Con cinco intentos en un minuto no alcanzó (dos publicaciones seguidas del 17/12): ahora son doce, en unos
// tres minutos, y si igual se corta queda dicho qué tabla esperaba y qué consulta la tenía tomada.
const RETRYABLE = new Set(["55P03", "40P01"]);
const ATTEMPTS = Number(process.env.MIGRATE_ATTEMPTS) || 12;
// Espera entre intentos (crece con cada intento, hasta 20 veces la base). Las pruebas la acortan.
const RETRY_MS = Number(process.env.MIGRATE_RETRY_MS) || 1_000;
const pause = (attempt) => Math.min(attempt * 5, 20) * RETRY_MS;

// Mientras se aplica el esquema, otra conexión mira si la del deploy espera un bloqueo y quién lo tiene.
let blocked = null;
async function watchLocks(pid, stop) {
  const watcher = postgres(target.toString(), { max: 1, connect_timeout: 10, prepare: false, onnotice: () => {} });
  try {
    while (!stop.done) {
      const [row] = await watcher`
        select coalesce(l.relation::regclass::text, l.locktype) as tabla, l.mode as modo,
          (select json_agg(json_build_object(
             'pid', b.pid, 'estado', b.state, 'app', b.application_name, 'usuario', b.usename,
             'segundos', round(extract(epoch from now() - coalesce(b.xact_start, b.query_start)))::int,
             'espera', b.wait_event_type, 'consulta', left(regexp_replace(b.query, '\s+', ' ', 'g'), 160)))
           from pg_stat_activity b where b.pid = any(pg_blocking_pids(${pid}))) as bloquean
        from pg_locks l where l.pid = ${pid} and not l.granted limit 1`.catch(() => []);
      if (row) blocked = row;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  } finally {
    await watcher.end({ timeout: 2 }).catch(() => {});
  }
}

/** Texto corto de lo que bloqueó (o del error), para el log y el aviso. */
function diagnosis(e) {
  const lines = [`Error: ${e?.code ? `[${e.code}] ` : ""}${e instanceof Error ? e.message : e}`];
  for (const key of ["detail", "hint", "where", "table_name", "constraint_name"]) if (e?.[key]) lines.push(`${key}: ${String(e[key]).slice(0, 300)}`);
  if (blocked) {
    lines.push(`Esperaba: ${blocked.tabla} (${blocked.modo})`);
    for (const b of blocked.bloquean ?? []) lines.push(`Lo tenía: pid ${b.pid} · ${b.estado ?? "?"} · ${b.app || "sin app"} · ${b.usuario ?? "?"} · ${b.segundos ?? "?"} s · ${b.espera ?? ""} · ${b.consulta ?? ""}`);
  }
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

async function apply() {
  return sql.begin(async (tx) => {
    // Un deploy no puede esperar indefinidamente con bloqueos que frenan a producción.
    await tx`set local lock_timeout = '2s'`;
    await tx`set local statement_timeout = '90s'`;
    await tx`set local idle_in_transaction_session_timeout = '30s'`;
    // Dos deploys a la vez no aplican el esquema al mismo tiempo.
    await tx`select pg_advisory_xact_lock(hashtextextended('turnia:schema', 0))`;
    await tx`create table if not exists turnia_deploy_schema (name text primary key, digest text not null, applied_at timestamptz not null default now())`;
    const [last] = await tx`select digest from turnia_deploy_schema where name = 'main'`;
    if (!forced && last?.digest === digest) return false;
    const [{ pid }] = await tx`select pg_backend_pid() as pid`;
    const stop = { done: false };
    const watching = watchLocks(pid, stop);
    try {
      await tx.unsafe(schema);
      for (const { content } of dataScripts) await tx.unsafe(content);
    } finally {
      stop.done = true;
      await watching;
    }
    await tx`insert into turnia_deploy_schema (name, digest) values ('main', ${digest}) on conflict (name) do update set digest = excluded.digest, applied_at = now()`;
    return true;
  });
}

try {
  const started = Date.now();
  let applied;
  for (let attempt = 1; ; attempt++) {
    blocked = null;
    try {
      applied = await apply();
      break;
    } catch (e) {
      const code = e && typeof e === "object" && "code" in e ? e.code : null;
      if (!RETRYABLE.has(code) || attempt >= ATTEMPTS) throw e;
      console.warn(`[db] Intento ${attempt} de ${ATTEMPTS}, reintento en ${pause(attempt) / 1000} s.\n${diagnosis(e)}`);
      await new Promise((resolve) => setTimeout(resolve, pause(attempt)));
    }
  }
  if (!applied) console.log("[db] Sin cambios en el esquema o los datos: no se reaplica DDL.");
  else console.log(`[db] Base actualizada con supabase/schema.sql y ${dataFiles.length} archivo(s) de datos en ${Date.now() - started} ms (${target.hostname}).`);
} catch (e) {
  const code = e && typeof e === "object" && "code" in e ? ` [${e.code}]` : "";
  console.error(`[db] No se pudo actualizar la base (${target.hostname})${code}: ${e instanceof Error ? e.message : e}`);
  console.error(`[db] Diagnóstico:\n${diagnosis(e)}`);
  await alertAxel(`⚠️ *Deploy de Turnia cortado: no se pudo actualizar la base*\nCommit: ${(process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7)}\n${diagnosis(e)}\n\nSigue publicada la versión anterior.`);
  console.error("[db] El build se corta para no publicar código con la base vieja. Si necesitás publicar igual, cargá SKIP_DB_MIGRATION=1 en Vercel.");
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
