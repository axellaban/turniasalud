import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";
const base = testDatabaseUrl();
describe.runIf(base)("publicaciones de esquema sin esperas indefinidas", () => {
  let url: string, db: postgres.Sql;
  const run = (force = false) => spawnSync(process.execPath, ["scripts/migrate-db.mjs", ...(force ? ["--force"] : [])], {
    env: { ...process.env, DATABASE_URL: url, VERCEL: "1", VERCEL_ENV: "production", SKIP_DB_MIGRATION: "" }, encoding: "utf8", timeout: 20000,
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
      expect((await tx`select count(*)::int as n from clinics`)[0].n).toBeGreaterThan(0);
    });
    expect((await db`select digest from turnia_deploy_schema where name = 'main'`)[0].digest).toBe("version-anterior");
    const retry = run(); expect(retry.status, retry.stderr).toBe(0); expect(retry.stdout).toContain("Base actualizada");
  });
});
