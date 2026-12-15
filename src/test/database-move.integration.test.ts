import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scratchDatabase, testDatabaseUrl } from "./db-setup";

const url = testDatabaseUrl();
describe.runIf(url)("final database delta with synthetic records", () => {
  let primary: postgres.Sql, destination: postgres.Sql, dir: string;
  const run = async (mode: string) => {
    const { stdout } = await promisify(execFile)(process.execPath, ["scripts/database-handoff.mjs", mode], {
      env: { ...process.env, TURNIA_MOVE_TASKDIR: dir, TURNIA_ALLOW_DATABASE_MOVE: "1" }, timeout: 20000,
    });
    return stdout;
  };
  beforeAll(async () => {
    const a = await scratchDatabase(url!, "turnia_delta_source"), b = await scratchDatabase(url!, "turnia_delta_target");
    primary = postgres(a, { max: 2, prepare: false, onnotice: () => {} });
    destination = postgres(b, { max: 2, prepare: false, onnotice: () => {} });
    dir = await mkdtemp(join(tmpdir(), "turnia-synthetic-delta-"));
    await writeFile(join(dir, "source.json"), JSON.stringify({ url: a }), { mode: 0o600 });
    await writeFile(join(dir, "destination-session.json"), JSON.stringify({ url: b }), { mode: 0o600 });
    for (const db of [primary, destination]) await db.unsafe(`
      create table parents(id int primary key, name text unique);
      create table children(id bigint primary key, parent_id int references parents(id) on delete cascade, value jsonb, stamp int default 0);
      create function mark() returns trigger language plpgsql as $$ begin NEW.stamp=NEW.stamp+1; return NEW; end $$;
      create trigger preserve_stamp before update on children for each row execute function mark();
      insert into parents values(1,'one'),(2,'two'),(3,'old');
      insert into children values(9007199254740993,1,'{"old":true}',5),(2,2,'{}',8),(3,3,'{}',1);
    `);
    // Swap a unique value and update a parent without cascading its children.
    await primary.unsafe(`update parents set name='temporary' where id=1; update parents set name='one' where id=2; update parents set name='two' where id=1;
      update children set value='{"new":true}' where id=9007199254740993;
      delete from parents where id=3; insert into parents values(4,'new'); insert into children values(4,4,'{}',2);`);
  });
  afterAll(async () => { await primary?.end(); await destination?.end(); if (dir) await rm(dir, { recursive: true, force: true }); });
  it("preserves bigint/json, unique swaps, FK cascades and original trigger state", async () => {
    expect(JSON.parse(await run("precopy"))).toMatchObject({ tables: 2, rows: 6, deleted: 2 });
    const [child] = await destination`select id::text, value, stamp from children where id=9007199254740993`;
    expect(child).toEqual({ id: "9007199254740993", value: { new: true }, stamp: 6 });
    expect(await destination`select * from children where id=2`).toHaveLength(1);
    expect((await destination`select tgenabled from pg_trigger where tgname='preserve_stamp'`)[0].tgenabled).toBe("O");
    await expect(destination`insert into children(id,parent_id) values(9,999)`).rejects.toMatchObject({ code: "23503" });
    await expect(destination`insert into parents values(99,'one')`).rejects.toMatchObject({ code: "23505" });
  });
  it("commits the destination phase only after final matching fingerprints", async () => {
    await run("install"); await run("guards");
    await primary`update children set value=${primary.json({ final: true })} where id=2`;
    expect(JSON.parse(await run("cutover"))).toMatchObject({ tables: 2, rows: 6, changed: 1, phase: "destination" });
    await expect(primary`update children set value='{}' where id=2`).rejects.toMatchObject({ code: "25006" });
    expect((await destination`select value, stamp from children where id=2`)[0]).toEqual({ value: { final: true }, stamp: 9 });
  });
});
