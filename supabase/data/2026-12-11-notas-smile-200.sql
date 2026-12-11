-- 11/12/2026 · Smile Connect responde 500 a una nota de más de 200 caracteres (su OpenAPI dice 2000). Turnia
-- ya las arma de hasta 200 (SMILE_NOTES_MAX). Esto vuelve a poner en la cola, una vez, los turnos cuya nota
-- no entró: la cola rearma la nota corta, la carga en Smile Connect y la verifica. Si ya está, no escribe.
-- No manda mensajes. La aplica scripts/migrate-db.mjs después de schema.sql, solo en producción.
do $$
begin
  if exists (select 1 from data_migrations where name = '2026-12-11-notas-smile-200') then
    return;
  end if;
  update appointments
  set smile_booking_notes = case when length(smile_booking_notes) > 200 then null else smile_booking_notes end,
      smile_booking_notes_attempts = 0, smile_booking_notes_error = null, smile_booking_notes_retry_at = null
  where smile_booking_notes_pending;
  insert into data_migrations (name) values ('2026-12-11-notas-smile-200');
end $$;
