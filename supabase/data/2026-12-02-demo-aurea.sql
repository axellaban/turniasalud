-- 02/12/2026 · La demo de AUREA en el WhatsApp de las demos (5483), con la palabra clave SOFIAUREA.
-- La aplica scripts/migrate-db.mjs después de schema.sql, solo en producción (no corre en los tests).
-- Una vez: queda en data_migrations. Si AUREA ya estaba (importada por la lista 5 o a mano), le completa
-- los «Datos para la demo» solo si estaban vacíos, y le asigna el código «aurea» si todavía no tenía uno.
-- Sin teléfono ni email: los datos de contacto no se suben al repo. Precios y horario salen de su agenda
-- pública (AgendaPro) y su web, al 02/12/2026. Ver PLAN_PROSPECCION.md → «Lista 5».
do $$
declare
  v_id uuid;
  v_info text := $info$Primera vez: Consulta de Medicina Estética (evaluación con criterio médico, 60 min): $65.000. Con el Método ÁUREA no se hacen tratamientos sueltos sin evaluación previa.
Consulta Dermatológica (60 min): $65.000
Toxina botulínica (Botox) rostro completo (30 min): $796.600
Botox para bruxismo: $368.900 · Botox Nefertiti Lift (cuello y mandíbula): $368.900 · Botox para hiperhidrosis: $691.800
Ácido hialurónico: ojeras $333.400 · pómulos $447.600 · rinomodelación $630.600 · contorno mandibular $704.400 · labios: el valor se define en la consulta
Bioestimuladores: Sculptra facial $727.400 · Harmonyca $780.000 · Profhilo $694.000
Mesoterapia NCTF 135 HA (Filorga): $185.400 · Dermapen: $90.000 · Peeling químico: $73.480 · Luz pulsada intensa: $88.500
Enzimas recombinantes para papada o bolsas palpebrales: $608.100
Blefaroplastia no quirúrgica (plasma): $428.300
Aurea DRIPS (sueroterapia intravenosa): $175.000 · Consulta ortomolecular: $65.000
Regeneración capilar: $625.000
Equipo: Dra. Eugenia Montanelli (fundadora y directora médica, Skin Longevity Specialist) y Dra. Natalia Balestrini (medicina estética e inyectables).
Horario: lunes a viernes de 14 a 20 h. Dirección: Av. Olazábal 1515, oficina 303B, Belgrano, CABA.$info$;
  v_specialty text := 'Botox, ácido hialurónico, bioestimuladores, mesoterapia, peeling, capilar';
begin
  if exists (select 1 from data_migrations where name = '2026-12-02-demo-aurea') then
    return;
  end if;
  select id into v_id from sales_outreach
  where code = 'aurea-k7p2q' or (vertical = 'estetica' and business_name ilike 'AUREA%')
  order by (code = 'aurea-k7p2q') desc, created_at
  limit 1;
  if v_id is null then
    insert into sales_outreach (code, name, title, business_name, zone, address, specialty, vertical, priority, signals, source, demo_info)
    values ('aurea-k7p2q', 'Eugenia Montanelli', 'Dra.', 'AUREA - Esthetics & Wellness', 'CABA', 'Av. Olazábal 1515, Of. 303B, Belgrano',
      v_specialty, 'estetica', 1, 'Google Ads en los últimos 90 días; medicina estética / ticket alto; agenda online: AgendaPro; sin chatbot con IA en la web',
      'Lista 5 · Clínicas estéticas (02/12): demo armada a pedido para el 5483', v_info)
    returning id into v_id;
  else
    update sales_outreach set
      vertical = 'estetica',
      demo_info = case when demo_info = '' then v_info else demo_info end,
      specialty = case when specialty in ('', 'Medicina estética') then v_specialty else specialty end,
      updated_at = now()
    where id = v_id;
  end if;
  insert into demo_whatsapp_codes (outreach_id, code) values (v_id, 'aurea') on conflict do nothing;
  insert into data_migrations (name) values ('2026-12-02-demo-aurea');
end $$;
