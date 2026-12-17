import { spawn, spawnSync } from "node:child_process";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";
const base = testDatabaseUrl();
describe.runIf(base)("publicaciones de esquema sin esperas indefinidas", () => {
  let url: string, db: postgres.Sql;
  const run = (force = false) => spawnSync(process.execPath, ["scripts/migrate-db.mjs", ...(force ? ["--force"] : [])], {
    env: { ...process.env, DATABASE_URL: url, VERCEL: "1", VERCEL_ENV: "production", SKIP_DB_MIGRATION: "", MIGRATE_RETRY_MS: "20", MIGRATE_ATTEMPTS: "5", MIGRATE_ALERT: "0" }, encoding: "utf8", timeout: 30000,
  });
  beforeAll(async () => { url = await scratchDatabase(base!, "turnia_schema_deploy_test"); await resetTestDatabase(url); db = postgres(url, { max: 1, onnotice() {} }); });
  afterAll(async () => { await db?.end(); });
  it("aplica una vez y los builds sin cambios conservan la misma marca", async () => {
    const first = run(); expect(first.status, first.stderr).toBe(0);
    const [before] = await db`select digest, applied_at::text from turnia_deploy_schema where name = 'main'`;
    const second = run(); expect(second.status, second.stderr).toBe(0); expect(second.stdout).toContain("no se reaplica DDL");
    const [after] = await db`select digest, applied_at::text from turnia_deploy_schema where name = 'main'`;
    expect(after).toEqual(before);
  });
  it("aborta la publicación en dos segundos si una transacción impide el DDL y conserva la versión anterior", async () => {
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    await db.begin(async tx => {
      await tx`lock table clinics in access share mode`;
      const result = run(); expect(result.status, result.stderr).toBe(1); expect(result.stderr).toContain("lock timeout");
      // Reintentó antes de cortar.
      expect(result.stderr).toContain("Intento 4 de 5");
      // Dice qué tabla esperaba y quién la tenía tomada.
      expect(result.stderr).toContain("Esperaba: clinics (AccessExclusiveLock)");
      expect(result.stderr).toMatch(/Lo tenía: pid \d+ · idle in transaction/);
      expect((await tx`select count(*)::int as n from clinics`)[0].n).toBeGreaterThan(0);
    });
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).toBe("version-anterior");
    const retry = run(); expect(retry.status, retry.stderr).toBe(0); expect(retry.stdout).toContain("Base actualizada");
  }, 60000);
  it("si el bloqueo se libera en unos segundos, reintenta y publica", async () => {
    await db`update turnia_deploy_schema set digest = 'version-anterior' where name = 'main'`;
    const lock = postgres(url, { max: 1, onnotice() {} });
    let release!: () => void;
    const held = lock.begin(async (tx) => {
      await tx`lock table clinics in access share mode`;
      await new Promise<void>((resolve) => { release = resolve; });
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const child = spawn(process.execPath, ["scripts/migrate-db.mjs"], {
      env: { ...process.env, DATABASE_URL: url, VERCEL: "1", VERCEL_ENV: "production", SKIP_DB_MIGRATION: "", MIGRATE_RETRY_MS: "300", MIGRATE_ATTEMPTS: "5", MIGRATE_ALERT: "0" },
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const done = new Promise<number | null>((resolve) => child.on("close", resolve));
    // Libera el bloqueo después del primer intento.
    await new Promise((resolve) => setTimeout(resolve, 3000));
    release();
    await held;
    await lock.end();
    expect(await done, stderr).toBe(0);
    expect(stderr).toContain("Intento 1 de 5");
    expect(stderr).toContain("[55P03]");
    expect(stdout).toContain("Base actualizada");
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).not.toBe("version-anterior");
  }, 60000);
});
