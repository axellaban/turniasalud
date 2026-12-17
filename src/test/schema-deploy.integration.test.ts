import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schemaItems } from "../../scripts/schema-units.mjs";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";
const base = testDatabaseUrl();
describe.runIf(base)("publicaciones de esquema sin esperas indefinidas", () => {
  let url: string, db: postgres.Sql;
  const env = (extra: Record<string, string> = {}) => ({
    ...process.env, DATABASE_URL: url, VERCEL: "1", VERCEL_ENV: "production", SKIP_DB_MIGRATION: "",
    MIGRATE_RETRY_MS: "20", MIGRATE_LOCK_MS: "100", MIGRATE_ATTEMPTS: "4", MIGRATE_ALERT: "0", ...extra,
  });
  const run = (force = false, extra: Record<string, string> = {}) => spawnSync(process.execPath, ["scripts/migrate-db.mjs", ...(force ? ["--force"] : [])], {
    env: env(extra), encoding: "utf8", timeout: 30000,
  });
  const tables = async () => (await db<Array<{ t: string }>>`select quote_ident(tablename) as t from pg_tables where schemaname = 'public' and tablename <> 'turnia_deploy_schema'`).map((r) => r.t).join(", ");
  const hasConstraint = async (name: string) => (await db`select 1 from pg_constraint where conname = ${name}`).length > 0;
  beforeAll(async () => { url = await scratchDatabase(base!, "turnia_schema_deploy_test"); await resetTestDatabase(url); db = postgres(url, { max: 1, onnotice() {} }); });
  afterAll(async () => { await db?.end(); });

  it("aplica una vez y los builds sin cambios conservan la misma marca", async () => {
    const first = run(); expect(first.status, first.stderr).toBe(0);
    const [before] = await db`select digest, applied_at::text from turnia_deploy_schema where name = 'main'`;
    const second = run(); expect(second.status, second.stderr).toBe(0); expect(second.stdout).toContain("no se reaplica DDL");
    const [after] = await db`select digest, applied_at::text from turnia_deploy_schema where name = 'main'`;
    expect(after).toEqual(before);
  });

  it("con todas las tablas en uso (pacientes escribiéndole a Sofi), publica sin tocar lo que ya está", async () => {
    // Así se cortaban los deploys del 17/12/2026: cada uno volvía a borrar y crear los checks y triggers de
    // clinics, appointments, patients o clinic_notices, y necesitaba esas tablas en exclusiva.
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    const list = await tables();
    await db.begin(async (tx) => {
      await tx.unsafe(`lock table ${list} in row exclusive mode`);
      const result = run(); expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Base actualizada");
      expect(result.stdout).toMatch(/[1-9]\d* ya estaban/);
      expect(result.stderr).not.toContain("Intento");
    });
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).not.toBe("version-anterior");
  }, 60000);

  it("si hay que cambiar una tabla ocupada, reintenta esa sola, dice quién la tenía y deja aplicado lo anterior", async () => {
    // Un índice de una tabla que va antes que el check de clinics en el esquema: se aplica aunque después se corte.
    const items: Array<{ table: string | null; text: string }> = schemaItems(readFileSync("supabase/schema.sql", "utf8"));
    const tone = items.findIndex((i) => i.text.includes("clinics_tone_check"));
    const earlier = items.slice(0, tone).map((i) => /^create index if not exists (\w+) on (\w+)/i.exec(i.text)).find((m) => m && m[2] !== "clinics")!;
    await db.unsafe(`drop index ${earlier[1]}`);
    await db`alter table clinics drop constraint clinics_tone_check`;
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    await db.begin(async tx => {
      await tx`lock table clinics in access share mode`;
      const result = run(); expect(result.status, result.stderr).toBe(1); expect(result.stderr).toContain("lock timeout");
      // Reintentó esa tabla antes de cortar.
      expect(result.stderr).toContain("Intento 3 de 4 (tabla clinics)");
      // Dice qué tabla esperaba, en qué paso y quién la tenía tomada.
      expect(result.stderr).toContain("Esperaba: clinics");
      expect(result.stderr).toContain("clinics_tone_check");
      expect(result.stderr).toMatch(/Lo tenía: pid \d+ · idle in transaction · .*AccessShareLock/);
      expect((await tx`select count(*)::int as n from clinics`)[0].n).toBeGreaterThan(0);
    });
    expect((await db`select to_regclass(${earlier[1]}) is not null as ok`)[0].ok).toBe(true);
    expect(await hasConstraint("clinics_tone_check")).toBe(false);
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).toBe("version-anterior");
    const retry = run(); expect(retry.status, retry.stderr).toBe(0); expect(retry.stdout).toContain("Base actualizada");
    expect(await hasConstraint("clinics_tone_check")).toBe(true);
  }, 60000);

  it("si el bloqueo se libera en unos segundos, reintenta y publica", async () => {
    await db`alter table clinics drop constraint clinics_tone_check`;
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    const lock = postgres(url, { max: 1, onnotice() {} });
    let release!: () => void;
    const held = lock.begin(async (tx) => {
      await tx`lock table clinics in access share mode`;
      await new Promise<void>((resolve) => { release = resolve; });
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const child = spawn(process.execPath, ["scripts/migrate-db.mjs"], { env: env({ MIGRATE_RETRY_MS: "200", MIGRATE_LOCK_MS: "200", MIGRATE_ATTEMPTS: "10" }) });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const done = new Promise<number | null>((resolve) => child.on("close", resolve));
    // Libera el bloqueo después del primer intento.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    release();
    await held;
    await lock.end();
    expect(await done, stderr).toBe(0);
    expect(stderr).toContain("Intento 1 de 10 (tabla clinics)");
    expect(stderr).toContain("[55P03]");
    expect(stdout).toContain("Base actualizada");
    expect(await hasConstraint("clinics_tone_check")).toBe(true);
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).not.toBe("version-anterior");
  }, 60000);

  it("un check que cambió en el esquema se vuelve a crear; uno igual no se toca", async () => {
    // Un check viejo (más corto) con el mismo nombre: el deploy lo reemplaza por el del esquema.
    await db`alter table clinics drop constraint clinics_tone_check`;
    await db`alter table clinics add constraint clinics_tone_check check (tone in ('vos', 'usted', 'espejo', 'otro'))`;
    const [{ oid: before }] = await db`select oid::int from pg_constraint where conname = 'clinics_reactivation_months_check'`;
    const result = run(true); expect(result.status, result.stderr).toBe(0);
    const [{ def }] = await db`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'clinics_tone_check'`;
    expect(def).not.toContain("otro");
    const [{ oid: after }] = await db`select oid::int from pg_constraint where conname = 'clinics_reactivation_months_check'`;
    expect(after).toBe(before);
  });

  it("dos deploys a la vez: el segundo espera al primero", async () => {
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    await db`insert into turnia_deploy_schema (name, digest) values ('lock', 'otro-deploy') on conflict (name) do update set digest = excluded.digest, applied_at = now()`;
    const waiting = run(false, { MIGRATE_BUDGET_MS: "600" });
    expect(waiting.status, waiting.stderr).toBe(1);
    expect(waiting.stdout).toContain("Otro deploy está actualizando la base");
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).toBe("version-anterior");
    // Uno que se cayó hace rato no frena para siempre.
    await db`update turnia_deploy_schema set applied_at = now() - interval '20 minutes' where name = 'lock'`;
    const next = run(); expect(next.status, next.stderr).toBe(0); expect(next.stdout).toContain("Base actualizada");
    expect(await db`select 1 from turnia_deploy_schema where name = 'lock'`).toHaveLength(0);
  });
});
