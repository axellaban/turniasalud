// Parte supabase/schema.sql en sentencias y las agrupa por tabla, para que el deploy aplique el esquema de a
// poco y sin tocar lo que ya está (scripts/migrate-db.mjs).
//
// Por qué (17/12/2026): el esquema iba entero en una sola transacción y en cada deploy volvía a borrar y crear
// unas cuarenta reglas (checks y triggers) de tablas muy usadas: clinics, appointments, patients, clinic_notices.
// Cada una pide la tabla en exclusiva. Mientras Sofi contesta un WhatsApp, su transacción tiene tomadas esas
// tablas hasta que ElevenLabs responde; con pacientes escribiendo, nunca quedaban dos segundos libres y el
// deploy se cortaba (21c1238, 5dd4f9a y 6319e46, este último después de cuatro minutos de reintentos).
//
// Ahora cada sentencia trae cómo saber si ya está hecha (`check`): una columna, un índice o una tabla que ya
// existen, o un check o trigger igual al del esquema (se compara armándolo en una tabla temporal, que no toma
// la tabla real en exclusiva). Lo que ya está se saltea; lo demás se aplica tabla por tabla, cada una en su
// transacción corta. Puro: se prueba sin base (src/lib/schema-units.test.ts).

/** Las sentencias del texto, sin comentarios y sin el `;` final. Respeta comillas, E'…' y $tag$…$tag$. */
export function splitSql(text) {
  const out = [];
  let buf = "";
  let i = 0;
  const n = text.length;
  const push = () => {
    const s = buf.trim();
    if (s) out.push(s);
    buf = "";
  };
  while (i < n) {
    const c = text[i];
    if (c === "-" && text[i + 1] === "-") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? n : end;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("Comentario /* sin cerrar en el esquema.");
      i = end + 2;
      buf += " ";
      continue;
    }
    if (c === "'") {
      // E'…' admite \' como escape; las dos admiten ''.
      const escaped = /(^|[^A-Za-z0-9_])[eE]$/.test(buf);
      let j = i + 1;
      for (;;) {
        if (j >= n) throw new Error("Texto entre comillas sin cerrar en el esquema.");
        if (escaped && text[j] === "\\") { j += 2; continue; }
        if (text[j] === "'") {
          if (text[j + 1] === "'") { j += 2; continue; }
          break;
        }
        j++;
      }
      buf += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '"') {
      const end = text.indexOf('"', i + 1);
      if (end < 0) throw new Error("Identificador entre comillas sin cerrar en el esquema.");
      buf += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (c === "$") {
      const tag = /^\$[A-Za-z_]*\$/.exec(text.slice(i, i + 64))?.[0];
      if (tag && !/[A-Za-z0-9_]$/.test(buf)) {
        const end = text.indexOf(tag, i + tag.length);
        if (end < 0) throw new Error(`Bloque ${tag} sin cerrar en el esquema.`);
        buf += text.slice(i, end + tag.length);
        i = end + tag.length;
        continue;
      }
    }
    if (c === ";") {
      push();
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  push();
  return out;
}

const NAME = "([a-z_][a-z0-9_]*)";
const TABLE = `(?:if exists )?(?:only )?(?:public\\.)?${NAME}`;
const flat = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** La tabla que toca la sentencia (o null), para agruparla con las que siguen sobre la misma tabla. */
export function targetTable(statement) {
  const s = flat(statement);
  const patterns = [
    new RegExp(`^alter table ${TABLE}\\b`),
    new RegExp(`^create (?:unique )?index (?:concurrently )?(?:if not exists )?${NAME} on (?:only )?(?:public\\.)?${NAME}\\b`),
    new RegExp(`^(?:drop trigger (?:if exists )?|create (?:or replace )?trigger )${NAME} (?:.* )?on (?:public\\.)?${NAME}\\b`),
    new RegExp(`^create table (?:if not exists )?(?:public\\.)?${NAME}\\b`),
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m) return m[m.length - 1];
  }
  return null;
}

/** Parte por las comas de primer nivel (fuera de paréntesis y comillas). */
function topLevelParts(s) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      for (i++; i < s.length; i++) {
        if (s[i] === "'" && s[i + 1] === "'") i++;
        else if (s[i] === "'") break;
      }
    } else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      parts.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(s.slice(start).trim());
  return parts;
}

const tableGone = (table, s) => (/^alter table if exists /.test(s) ? ` or to_regclass('public.${table}') is null` : "");

/**
 * Cómo saber si la sentencia ya está hecha, o null si hay que correrla siempre. { kind: "query", sql }: ya está
 * si la consulta devuelve una fila (columnas, índices, tablas, RLS, extensiones, checks ya borrados).
 */
export function skipCheck(statement) {
  const s = flat(statement);
  let m = new RegExp(`^alter table ${TABLE} (add column if not exists .*)$`).exec(s);
  if (m) {
    const columns = topLevelParts(m[2]).map((part) => new RegExp(`^add column if not exists ${NAME} `).exec(`${part} `)?.[1]);
    if (columns.every(Boolean)) {
      return {
        kind: "query",
        sql: `select 1 where (select count(*) from pg_attribute where attrelid = to_regclass('public.${m[1]}') and not attisdropped
          and attname = any(array[${columns.map((c) => `'${c}'`).join(", ")}])) = ${columns.length}${tableGone(m[1], s)}`,
      };
    }
  }
  m = new RegExp(`^alter table ${TABLE} alter column ${NAME} drop not null$`).exec(s);
  if (m) return { kind: "query", sql: `select 1 from pg_attribute where attrelid = to_regclass('public.${m[1]}') and attname = '${m[2]}' and not attnotnull` };
  m = new RegExp(`^alter table ${TABLE} drop constraint if exists ${NAME}$`).exec(s);
  if (m) return { kind: "query", sql: `select 1 where not exists (select 1 from pg_constraint where conrelid = to_regclass('public.${m[1]}') and conname = '${m[2]}')` };
  m = new RegExp(`^alter table ${TABLE} enable row level security$`).exec(s);
  if (m) return { kind: "query", sql: `select 1 from pg_class where oid = to_regclass('public.${m[1]}') and relrowsecurity` };
  m = new RegExp(`^create (?:unique )?index (?:concurrently )?if not exists ${NAME} on `).exec(s);
  if (m) return { kind: "query", sql: `select 1 where to_regclass('public.${m[1]}') is not null` };
  m = new RegExp(`^create table if not exists (?:public\\.)?${NAME}\\b`).exec(s);
  if (m) return { kind: "query", sql: `select 1 where to_regclass('public.${m[1]}') is not null` };
  m = new RegExp(`^create extension if not exists "?${NAME}"?`).exec(s);
  if (m) return { kind: "query", sql: `select 1 from pg_extension where extname = '${m[1]}'` };
  return null;
}

/**
 * «drop … if exists X» seguido de «add/create X» sobre la misma tabla: van juntos y ya están si en la tabla hay
 * uno igual. { kind: "constraint" | "trigger", table, name, create }: se compara con el que sale de correr
 * `create` en una tabla temporal (ver onScratchTable).
 */
function pairCheck(first, second) {
  const a = flat(first);
  const b = flat(second);
  let m = new RegExp(`^alter table ${TABLE} drop constraint if exists ${NAME}$`).exec(a);
  if (m) {
    const add = new RegExp(`^alter table ${TABLE} add constraint ${NAME} check `).exec(b);
    if (add && add[1] === m[1] && add[2] === m[2] && topLevelParts(b).length === 1) return { kind: "constraint", table: m[1], name: m[2], create: second };
    return null;
  }
  m = new RegExp(`^drop trigger if exists ${NAME} on (?:public\\.)?${NAME}$`).exec(a);
  if (m) {
    const create = new RegExp(`^create trigger ${NAME} .* on (?:public\\.)?${NAME} `).exec(b);
    if (create && create[1] === m[1] && create[2] === m[2]) return { kind: "trigger", table: m[2], name: m[1], create: second };
  }
  return null;
}

/** Las sentencias con su tabla y su forma de saber si ya están hechas (los pares borrar/crear, juntos). */
export function schemaItems(text) {
  const statements = splitSql(text);
  const items = [];
  for (let i = 0; i < statements.length; i++) {
    const pair = i + 1 < statements.length ? pairCheck(statements[i], statements[i + 1]) : null;
    if (pair) {
      items.push({ table: pair.table, text: `${statements[i]};\n${statements[i + 1]}`, check: pair });
      i++;
    } else {
      items.push({ table: targetTable(statements[i]), text: statements[i], check: skipCheck(statements[i]) });
    }
  }
  return items;
}

/** Las unidades que se aplican cada una en su transacción: las sentencias seguidas sobre la misma tabla van juntas. */
export function schemaUnits(text) {
  const units = [];
  for (const item of schemaItems(text)) {
    const last = units.at(-1);
    if (item.table && last?.table === item.table) last.items.push(item);
    else units.push({ table: item.table, items: [item] });
  }
  return units;
}

export const SCRATCH_TABLE = "turnia_schema_check";

/** La sentencia «add constraint» o «create trigger» de un par, apuntada a la tabla temporal de comparación. */
export function onScratchTable(check) {
  if (check.kind === "constraint") {
    return check.create.replace(new RegExp(`^(\\s*alter\\s+table\\s+)(?:if\\s+exists\\s+)?(?:only\\s+)?(?:public\\.)?${check.table}\\b`, "i"), `$1pg_temp.${SCRATCH_TABLE}`);
  }
  return check.create.replace(new RegExp(`(\\son\\s+)(?:public\\.)?${check.table}\\b`, "i"), `$1pg_temp.${SCRATCH_TABLE}`);
}
