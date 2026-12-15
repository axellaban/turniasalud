import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handoffSql } from "@/lib/db-handoff";
import { scratchDatabase, testDatabaseUrl } from "./db-setup";

const url = testDatabaseUrl();
describe.runIf(url)("database handoff with two disposable databases", () => {
  let primary: postgres.Sql, destination: postgres.Sql, sql: postgres.Sql;
  beforeAll(async () => {
    const sourceUrl = await scratchDatabase(url!, "turnia_handoff_source");
    const targetUrl = await scratchDatabase(url!, "turnia_handoff_destination");
    primary = postgres(sourceUrl, { max: 4, prepare: false });
    destination = postgres(targetUrl, { max: 4, prepare: false });
    for (const db of [primary, destination]) await db.unsafe("create table items (id int primary key, label text, payload jsonb)");
    await primary.unsafe("create schema turnia_migration; create table turnia_migration.control (id int primary key, phase text not null); insert into turnia_migration.control values (1, 'primary')");
    sql = handoffSql(primary, destination);
  });
  afterAll(async () => { await primary?.end(); await destination?.end(); });

  it("preserves lazy fragments, identifiers, builders, json and single execution", async () => {
    const fragment = sql`where id = ${1}`;
    await sql`insert into ${sql("items")} ${sql({ id: 1, label: "source", payload: sql.json({ ok: true }) })}`;
    const query = sql`select * from items ${fragment}`;
    const [a, b] = await Promise.all([query, query]);
    expect(a).toEqual(b);
    expect(a[0]).toMatchObject({ id: 1, label: "source", payload: { ok: true } });
    expect(await destination`select * from items`).toHaveLength(0);
  });

  it("rolls back a complete transaction, including savepoints", async () => {
    await expect(sql.begin(async tx => {
      await tx`insert into items (id, label) values (2, 'rollback')`;
      await tx.savepoint(async sp => { await sp`update items set label = 'changed' where id = 1`; });
      throw new Error("synthetic failure");
    })).rejects.toThrow("synthetic failure");
    expect(await primary`select * from items where id = 2`).toHaveLength(0);
    expect((await primary`select label from items where id = 1`)[0].label).toBe("source");
  });

  it("drains in-flight work, holds new queries and uses the committed destination", async () => {
    let release!: () => void, entered!: () => void;
    const held = new Promise<void>(r => { release = r; });
    const ready = new Promise<void>(r => { entered = r; });
    const inFlight = sql.begin(async tx => {
      await tx`insert into items (id, label) values (3, 'before')`;
      entered(); await held;
    });
    await ready;
    let copied!: () => void, commit!: () => void;
    const copyDone = new Promise<void>(r => { copied = r; });
    const commitReady = new Promise<void>(r => { commit = r; });
    const cutover = primary.begin(async tx => {
      await tx`select pg_advisory_xact_lock(782341, 20261214)`;
      const rows = await tx`select * from items`;
      await destination`insert into items ${destination(rows)}`;
      await tx`update turnia_migration.control set phase = 'destination' where id = 1`;
      copied(); await commitReady;
    });
    release(); await inFlight; await copyDone;
    let finished = false;
    const after = sql`insert into items (id, label) values (4, 'after')`.then(() => { finished = true; });
    await new Promise(r => setTimeout(r, 40));
    expect(finished).toBe(false);
    commit(); await cutover; await after;
    expect(await primary`select * from items where id = 4`).toHaveLength(0);
    expect((await destination`select label from items where id = 4`)[0].label).toBe("after");
    await sql.begin(async tx => { await tx`update items set label = 'destination transaction' where id = 4`; });
    expect((await destination`select label from items where id = 4`)[0].label).toBe("destination transaction");
  });

  it("does not fall back to the stale source on a destination error", async () => {
    await expect(sql`insert into missing_table values (1)`).rejects.toMatchObject({ code: "42P01" });
    await primary`update turnia_migration.control set phase = 'broken' where id = 1`;
    await expect(sql`select 1`).rejects.toThrow("missing or invalid");
  });
});
