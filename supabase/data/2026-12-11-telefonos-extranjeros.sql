-- 11/12/2026 · normalizePhone tomaba por argentino un número de WhatsApp de otro país (sin «+», como
-- 393517339031, de Italia) y le pegaba «549». La confirmación de un turno de Guerra–Mininni salió así a un
-- número que no existe. Ya está corregido en src/lib/phone.ts. Esto arregla, una vez, lo que quedó guardado:
-- un número argentino normalizado tiene 13 dígitos (549 + 10); con más, es uno extranjero con «549» de más.
-- No manda mensajes. La aplica scripts/migrate-db.mjs después de schema.sql, solo en producción.
do $$
begin
  if exists (select 1 from data_migrations where name = '2026-12-11-telefonos-extranjeros') then
    return;
  end if;
  update patients set phone = substr(phone, 4) where phone ~ '^549[0-9]{11,13}$';
  delete from patient_phones pp where pp.phone ~ '^549[0-9]{11,13}$'
    and exists (select 1 from patient_phones q where q.clinic_id = pp.clinic_id and q.phone = substr(pp.phone, 4));
  update patient_phones set phone = substr(phone, 4) where phone ~ '^549[0-9]{11,13}$';
  update appointments set smile_reply_phone = substr(smile_reply_phone, 4) where smile_reply_phone ~ '^549[0-9]{11,13}$';
  update clinic_notices set phone = substr(phone, 4)
    where phone ~ '^549[0-9]{11,13}$' and status in ('pendiente', 'error');
  insert into data_migrations (name) values ('2026-12-11-telefonos-extranjeros');
end $$;
