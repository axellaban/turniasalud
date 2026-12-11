-- 11/12/2026 · Turnos que Turnia dio en Smile Connect sin la nota (prestación, obra social, motivo), como el
-- de Giuliana Dadone del 29/12. La API de Smile Connect no deja editar la nota de un turno ya creado, así que
-- esto los pone, una vez, en la cola de notas: la cola lee cada turno en Smile Connect y, si le falta la nota,
-- avisa al 0022 con el texto para pegarlo (uno por turno). Si ya la tiene, no escribe nada ni avisa.
-- No manda mensajes a pacientes. La aplica scripts/migrate-db.mjs después de schema.sql, solo en producción.
do $$
begin
  if exists (select 1 from data_migrations where name = '2026-12-11-notas-smile-pendientes') then
    return;
  end if;
  update appointments
  set smile_booking_notes_pending = true, smile_booking_notes_attempts = 0,
      smile_booking_notes_error = null, smile_booking_notes_retry_at = null
  where not smile_booking_notes_pending and smile_sync = 'ok' and smile_management is null
    and source <> 'smile_connect' and external_id ~ '^sc:[0-9]+$' and status = 'confirmado' and starts_at > now();
  insert into data_migrations (name) values ('2026-12-11-notas-smile-pendientes');
end $$;
