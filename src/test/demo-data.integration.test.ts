import { readFileSync, readdirSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestDatabase, scratchDatabase, testDatabaseUrl } from "./db-setup";
import { demoKeyword, parseDemoKeyword } from "@/lib/demo/outreach-profile";

// Los datos de producción de supabase/data/*.sql (los aplica scripts/migrate-db.mjs después del esquema):
// se pueden correr varias veces sin duplicar nada y no pisan lo que ya se cargó en el panel.

const base = testDatabaseUrl();
const files = readdirSync("supabase/data").filter((f) => f.endsWith(".sql")).sort();
const applyData = async (db: ReturnType<typeof postgres>) => {
  for (const f of files) await db.unsafe(readFileSync(`supabase/data/${f}`, "utf8"));
};

describe.runIf(base)("datos de producción: la demo de AUREA en el 5483", () => {
  let db: ReturnType<typeof postgres>;
  beforeAll(async () => {
    const url = await scratchDatabase(base!, "turnia_test_demo_data");
    await resetTestDatabase(url);
    db = postgres(url, { max: 1, onnotice: () => {} });
  }, 60000);
  afterAll(async () => {
    await db?.end();
  });

  it("carga AUREA con su ficha y la palabra clave SOFIAUREA, una sola vez", async () => {
    await applyData(db);
    await applyData(db);
    const rows = await db`select o.code, o.vertical, o.name, o.title, o.business_name, o.phone, o.demo_info, c.code as demo_code
      from sales_outreach o join demo_whatsapp_codes c on c.outreach_id = o.id where o.business_name ilike 'AUREA%'`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: "aurea-k7p2q", vertical: "estetica", name: "Eugenia Montanelli", title: "Dra.", phone: null, demo_code: "aurea" });
    expect(rows[0].demo_info).toContain("Toxina botulínica (Botox) rostro completo (30 min): $796.600");
    expect(rows[0].demo_info).toContain("Horario: lunes a viernes de 14 a 20 h.");
    // La palabra clave de la invitación es la que activa la demo.
    expect(demoKeyword(rows[0].demo_code)).toBe("SOFIAUREA");
    expect(parseDemoKeyword("SOFIAUREA").code).toBe("aurea");
  });

  it("si AUREA ya estaba cargada, completa lo que falta y no pisa lo del panel", async () => {
    await db`delete from sales_outreach where business_name ilike 'AUREA%'`;
    await db`delete from data_migrations where name = '2026-12-02-demo-aurea'`;
    const [own] = await db`insert into sales_outreach (code, name, business_name, vertical, specialty, demo_info)
      values ('aurea-x1y', 'AUREA - Esthetics & Wellness', 'AUREA - Esthetics & Wellness', 'estetica', 'Medicina estética', 'Botox: lo que cargó Axel') returning id`;
    await applyData(db);
    const [row] = await db`select o.demo_info, o.specialty, c.code from sales_outreach o join demo_whatsapp_codes c on c.outreach_id = o.id where o.id = ${own.id}`;
    expect(row).toEqual({ demo_info: "Botox: lo que cargó Axel", specialty: "Botox, ácido hialurónico, bioestimuladores, mesoterapia, peeling, capilar", code: "aurea" });
    expect(await db`select 1 from sales_outreach where business_name ilike 'AUREA%'`).toHaveLength(1);
  });
});
