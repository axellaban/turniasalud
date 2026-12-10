-- 10/12/2026 · El 9/12, con el cupo diario agotado, Smile Connect respondió «Retry-After: 86400» y Turnia
-- dejó en pausa las escrituras de Sofi hasta el 10/12 a las 16:30, aunque el cupo se reinicia a las 00:00 UTC.
-- Turnia ya no espera más allá del reinicio (smileRetryAt). Esto borra, una vez, una pausa de más de una hora:
-- el cupo ya se reinició. Las esperas cortas (un 429 por minuto) no se tocan. No lee nada de Smile Connect.
-- La aplica scripts/migrate-db.mjs después de schema.sql, solo en producción. Una vez: queda en data_migrations.
do $$
begin
  if exists (select 1 from data_migrations where name = '2026-12-10-smile-espera-24h') then
    return;
  end if;
  update smile_connect_connections
  set api_retry_at = null
  where api_retry_at > now() + interval '1 hour';
  insert into data_migrations (name) values ('2026-12-10-smile-espera-24h');
end $$;
