import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { onScratchTable, schemaItems, schemaUnits, splitSql } from "../../scripts/schema-units.mjs";

type Check = { kind: string; sql?: string; table?: string; name?: string; create?: string } | null;
type Item = { table: string | null; text: string; check: Check };
type Unit = { table: string | null; items: Item[] };

describe("el esquema, de a una tabla por vez (deploy)", () => {
  it("parte respetando comillas, E'…', $$ y comentarios", () => {
    const parts = splitSql(`
      -- un comentario; con punto y coma
      create table t (a text default 'x;y', b text default E'it\\'s;');
      do $$ begin perform 1; end $$;
      create function f() returns text language sql as $body$ select 'a;b' $body$;
      /* bloque; */ update t set a = 'O''Brien;' where b = '$1'`);
    expect(parts).toHaveLength(4);
    expect(parts[0]).toContain("E'it\\'s;'");
    expect(parts[1]).toBe("do $$ begin perform 1; end $$");
    expect(parts[2]).toContain("$body$ select 'a;b' $body$");
    expect(parts[3]).toContain("'O''Brien;'");
  });

  it("junta las sentencias seguidas de una tabla y empareja borrar/crear de checks y triggers", () => {
    const units: Unit[] = schemaUnits(`
      alter table clinics add column if not exists a text;
      alter table clinics drop constraint if exists clinics_a_check;
      alter table clinics add constraint clinics_a_check check (a in ('x', 'y'));
      create index if not exists clinics_a_idx on clinics (a);
      drop trigger if exists clinics_mark on clinics;
      create trigger clinics_mark before update on clinics for each row execute function mark();
      update clinics set a = 'x' where a is null;
      alter table patients alter column phone drop not null;`);
    expect(units.map((u) => [u.table, u.items.length])).toEqual([["clinics", 4], [null, 1], ["patients", 1]]);
    const [column, constraint, index, trigger] = units[0].items;
    expect(column.check).toMatchObject({ kind: "query" });
    expect(constraint.check).toMatchObject({ kind: "constraint", table: "clinics", name: "clinics_a_check" });
    expect(constraint.text).toContain("drop constraint if exists clinics_a_check;\nalter table clinics add constraint");
    expect(index.check).toMatchObject({ kind: "query" });
    expect(trigger.check).toMatchObject({ kind: "trigger", table: "clinics", name: "clinics_mark" });
    expect(units[1].items[0].check).toBeNull();
    expect(units[2].items[0].check?.sql).toContain("not attnotnull");
    // La comparación se arma en la tabla temporal, nunca en la real.
    expect(onScratchTable(constraint.check)).toBe("alter table pg_temp.turnia_schema_check add constraint clinics_a_check check (a in ('x', 'y'))");
    expect(onScratchTable(trigger.check)).toBe("create trigger clinics_mark before update on pg_temp.turnia_schema_check for each row execute function mark()");
  });

  it("varias columnas en una sentencia: ya está solo si están todas", () => {
    const [item]: Item[] = schemaItems("alter table leads add column if not exists a text, add column if not exists b int default 0");
    expect(item.check?.sql).toContain("array['a', 'b']");
    expect(item.check?.sql).toContain("= 2");
    // Otra acción en la misma sentencia: se aplica siempre.
    const [mixed]: Item[] = schemaItems("alter table leads add column if not exists a text, drop column b");
    expect(mixed.check).toBeNull();
  });

  it("en el esquema real, todo lo que toma una tabla sabe si ya está hecho", () => {
    const items: Item[] = schemaItems(readFileSync("supabase/schema.sql", "utf8"));
    const always = items.filter((i) => !i.check).map((i) => i.text.replace(/\s+/g, " ").toLowerCase());
    // Lo único que corre en cada deploy: bloques do (con su propia guarda), updates/inserts puntuales y
    // funciones. Nada de eso pide una tabla en exclusiva. Un «alter table», índice, trigger o tabla nueva sin
    // forma de saber si ya está volvería a frenar los deploys con pacientes escribiendo.
    const locking = always.filter((t) => !/^(do \$|update |insert into |create or replace function )/.test(t));
    expect(locking).toEqual([]);
    // Los pares borrar/crear de checks y triggers se comparan con el catálogo.
    expect(items.filter((i) => i.check?.kind === "constraint").length).toBeGreaterThan(30);
    expect(items.filter((i) => i.check?.kind === "trigger").length).toBeGreaterThanOrEqual(4);
  });
});
