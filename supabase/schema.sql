-- Turnia Salud — esquema de base de datos (Postgres: Neon, Supabase o local)
-- Pegalo completo en el SQL Editor de Neon o Supabase → Run. Se puede correr
-- más de una vez: también actualiza bases creadas con versiones anteriores.

create extension if not exists btree_gist;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Clínica y configuración
-- ---------------------------------------------------------------------------
create table if not exists clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  agent_name text not null default 'Sofi',
  specialty text not null default 'Multiespecialidad',
  address text,
  phone text,
  website text,
  timezone text not null default 'America/Argentina/Buenos_Aires',
  hours_text text,
  accepted_coverages text[] not null default '{}',
  faq text,
  policies text,
  urgency_instructions text,
  whatsapp_phone_number_id text,
  elevenlabs_agent_id text,
  elevenlabs_voice_id text,
  templates jsonb not null default '{}'::jsonb,
  handoff_phone text,
  after_hours_instructions text,
  created_at timestamptz not null default now()
);

create table if not exists professionals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  full_name text not null,
  specialty text not null,
  bio text,
  accepted_coverages text[],
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists appointment_types (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  name text not null,
  specialty text not null,
  duration_min integer not null default 30 check (duration_min between 5 and 480),
  instructions text,
  recall_months integer,
  price numeric(12, 2),
  is_first_visit boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Bloques de atención semanales por profesional (weekday: 0=domingo … 6=sábado)
create table if not exists schedules (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references professionals(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);

-- Feriados, vacaciones y bloqueos de agenda. Sin profesional = toda la clínica.
create table if not exists schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  professional_id uuid references professionals(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index if not exists schedule_blocks_clinic_idx on schedule_blocks (clinic_id, ends_at);

-- ---------------------------------------------------------------------------
-- Pacientes ("memoria del paciente")
-- ---------------------------------------------------------------------------
create table if not exists patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  full_name text,
  -- Celular o identificador histórico de contacto. Puede faltar y lo pueden compartir varias
  -- fichas (una familia): ver «Familias con un mismo celular» más abajo.
  phone text,
  dni text,
  birth_date date,
  email text,
  coverage text,
  coverage_plan text,
  member_number text,
  preferences text,
  memory_summary text,
  notes text,
  contact_opt_out boolean not null default false,
  last_contact_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Turnos
-- ---------------------------------------------------------------------------
create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete restrict,
  appointment_type_id uuid not null references appointment_types(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmado'
    check (status in ('confirmado', 'pendiente', 'cancelado', 'ausente', 'atendido', 'reprogramado')),
  source text not null default 'panel'
    check (source in ('whatsapp', 'telegram', 'telefono', 'web', 'panel', 'campana', 'smile_connect')),
  coverage text,
  notes text,
  reminder_sent_at timestamptz,
  confirmed_at timestamptz,
  survey_sent_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index if not exists appointments_clinic_starts_idx on appointments (clinic_id, starts_at);
create index if not exists appointments_patient_idx on appointments (patient_id, starts_at);

-- ---------------------------------------------------------------------------
-- Conversaciones (WhatsApp, teléfono, web)
-- ---------------------------------------------------------------------------
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid references patients(id) on delete set null,
  campaign_id uuid,
  elevenlabs_conversation_id text unique,
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'telefono', 'web')),
  direction text not null default 'entrante' check (direction in ('entrante', 'saliente')),
  started_at timestamptz not null default now(),
  duration_secs integer,
  status text,
  title text,
  summary text,
  intent text,
  outcome text,
  call_successful text,
  satisfaction smallint check (satisfaction between 0 and 10),
  transcript jsonb,
  analysis jsonb,
  created_at timestamptz not null default now()
);

create index if not exists conversations_clinic_started_idx on conversations (clinic_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Tareas para el equipo (recetas, consultas clínicas, derivaciones a humano…)
-- ---------------------------------------------------------------------------
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid references patients(id) on delete set null,
  conversation_id text,
  type text not null default 'administrativo'
    check (type in ('receta', 'consulta_clinica', 'resultados', 'orden_medica', 'administrativo', 'derivacion_humana', 'urgencia', 'facturacion', 'otro')),
  priority text not null default 'normal' check (priority in ('baja', 'normal', 'alta', 'urgente')),
  status text not null default 'abierta' check (status in ('abierta', 'en_curso', 'resuelta')),
  title text not null,
  details text,
  assigned_to text,
  response text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists tasks_clinic_status_idx on tasks (clinic_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- Lista de espera
-- ---------------------------------------------------------------------------
create table if not exists waitlist (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  appointment_type_id uuid references appointment_types(id) on delete set null,
  professional_id uuid references professionals(id) on delete set null,
  preferences text,
  status text not null default 'activa' check (status in ('activa', 'ofrecida', 'resuelta', 'cancelada')),
  offered_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Campañas salientes (recall, reactivación, recordatorios, lista de espera)
-- ---------------------------------------------------------------------------
create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  name text not null,
  type text not null
    check (type in ('recall', 'reactivacion', 'recordatorio', 'lista_espera', 'no_show', 'encuesta', 'personalizada')),
  template_name text not null,
  template_language text not null default 'es_AR',
  goal text,
  status text not null default 'borrador' check (status in ('borrador', 'enviando', 'finalizada')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table if not exists campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  status text not null default 'pendiente'
    check (status in ('pendiente', 'enviado', 'error', 'respondio', 'agendo')),
  elevenlabs_conversation_id text,
  error text,
  sent_at timestamptz,
  unique (campaign_id, patient_id)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'conversations_campaign_fk') then
    alter table conversations add constraint conversations_campaign_fk
      foreign key (campaign_id) references campaigns(id) on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Actualización de bases creadas con versiones anteriores de este archivo.
-- Volver a correr el archivo completo es seguro: solo agrega lo que falta.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists handoff_phone text;
alter table clinics add column if not exists after_hours_instructions text;
alter table appointment_types add column if not exists price numeric(12, 2);
alter table patients add column if not exists contact_opt_out boolean not null default false;
alter table appointments add column if not exists confirmed_at timestamptz;
alter table appointments add column if not exists survey_sent_at timestamptz;
alter table conversations add column if not exists satisfaction smallint check (satisfaction between 0 and 10);
alter table tasks add column if not exists response text;
alter table tasks add column if not exists responded_at timestamptz;

alter table tasks drop constraint if exists tasks_type_check;
alter table tasks add constraint tasks_type_check
  check (type in ('receta', 'consulta_clinica', 'resultados', 'orden_medica', 'administrativo', 'derivacion_humana', 'urgencia', 'facturacion', 'otro'));
alter table campaigns drop constraint if exists campaigns_type_check;
alter table campaigns add constraint campaigns_type_check
  check (type in ('recall', 'reactivacion', 'recordatorio', 'lista_espera', 'no_show', 'encuesta', 'personalizada', 'audiencia'));

-- ---------------------------------------------------------------------------
-- WhatsApp por WAHA (chip común, API no oficial) conectado al agente con el
-- Custom Channel de ElevenLabs. Con Meta (oficial) estas tablas no se usan.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists whatsapp_provider text not null default 'meta';
alter table clinics drop constraint if exists clinics_whatsapp_provider_check;
alter table clinics add constraint clinics_whatsapp_provider_check check (whatsapp_provider in ('meta', 'waha'));

-- Una fila por conversación de WhatsApp: a qué chat responder y en qué
-- conversación de ElevenLabs sigue. Se abre una nueva después de 15 minutos
-- sin mensajes o cuando el agente cierra la conversación (end_call).
create table if not exists channel_conversations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  chat_id text not null,
  elevenlabs_conversation_id text unique,
  campaign_id uuid references campaigns(id) on delete set null,
  context text,
  transcript jsonb not null default '[]'::jsonb,
  last_activity_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists channel_conversations_phone_idx on channel_conversations (clinic_id, phone, last_activity_at desc);

-- Mensajes ya procesados (WAHA y ElevenLabs reintentan los webhooks).
create table if not exists channel_events (
  key text primary key,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Seguridad: RLS activado y sin políticas. Solo el servidor, conectado con el
-- usuario dueño de las tablas (DATABASE_URL), lee y escribe. El navegador
-- nunca habla directo con la base.
-- ---------------------------------------------------------------------------
alter table clinics enable row level security;
alter table professionals enable row level security;
alter table appointment_types enable row level security;
alter table schedules enable row level security;
alter table patients enable row level security;
alter table appointments enable row level security;
alter table conversations enable row level security;
alter table tasks enable row level security;
alter table waitlist enable row level security;
alter table campaigns enable row level security;
alter table campaign_recipients enable row level security;
alter table schedule_blocks enable row level security;
alter table channel_conversations enable row level security;
alter table channel_events enable row level security;

-- ---------------------------------------------------------------------------
-- Web pública: pedidos de demo (formulario /pedi-una-demo).
-- ---------------------------------------------------------------------------
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  organization text,
  role text,
  specialty text,
  size text,
  message text,
  source text,
  created_at timestamptz not null default now()
);
create index if not exists leads_created_idx on leads (created_at desc);
alter table leads enable row level security;

-- Seguimiento comercial desde el panel. Conserva los pedidos existentes.
alter table leads add column if not exists status text not null default 'nuevo'
  check (status in ('nuevo', 'contactado', 'demo_agendada', 'ganado', 'descartado'));
alter table leads add column if not exists notes text;
alter table leads add column if not exists updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- Web pública: audios de las demos, generados desde Panel → Configuración.
-- ---------------------------------------------------------------------------
create table if not exists web_audios (
  slug text primary key,
  mp3 bytea not null,
  sync jsonb not null,
  voices jsonb,
  created_at timestamptz not null default now()
);
alter table web_audios enable row level security;

-- ---------------------------------------------------------------------------
-- Lead magnet "Probá la demo con tu web" (/probar-demo). La persona manda su
-- web por WhatsApp, Turnia la lee y arma una clínica temporal (is_demo) con
-- sus datos; el agente la atiende como la recepcionista de ese consultorio por
-- llamada, audios o chat. Las clínicas de demo se borran a los 7 días.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists is_demo boolean not null default false;
alter table clinics add column if not exists demo_source_url text;
alter table channel_conversations add column if not exists reply_with_voice boolean not null default false;
-- Los interesados que llegan por WhatsApp no dejan email.
alter table leads alter column email drop not null;

create table if not exists demo_sessions (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  chat_id text not null,
  website text not null,
  status text not null default 'analizando'
    check (status in ('analizando', 'eligiendo', 'llamada', 'audio', 'chat', 'terminada', 'error')),
  clinic_id uuid references clinics(id) on delete set null,
  lead_id uuid references leads(id) on delete set null,
  -- Link de la llamada por la web cuando no hay número de teléfono para llamar.
  call_token text unique,
  pages_read integer,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Idempotencia del mensaje original y reclamo único del análisis en segundo plano.
alter table demo_sessions add column if not exists request_message_id text;
alter table demo_sessions add column if not exists analysis_started_at timestamptz;
alter table demo_sessions add column if not exists call_attempts integer not null default 0;
-- Demo sin web (/probar-demo?nombre=…): se arma con el nombre, la dirección y la especialidad del consultorio.
alter table demo_sessions add column if not exists manual_name text;
alter table demo_sessions add column if not exists manual_address text;
alter table demo_sessions add column if not exists manual_specialty text;
-- Link de la prospección: la demo sin web da turnos con el nombre del odontólogo.
alter table demo_sessions add column if not exists manual_professional text;
-- Y los tratamientos que declara (Doctoralia): suman sus turnos a la demo (implantes, ortodoncia…).
alter table demo_sessions add column if not exists manual_services text;
-- La persona de PostHog que empezó la demo en el navegador: los eventos del servidor (preparación,
-- conversaciones) quedan en su recorrido. Las que se inician por WhatsApp no la tienen.
alter table demo_sessions add column if not exists analytics_id text;
create unique index if not exists demo_sessions_request_idx on demo_sessions (phone, request_message_id);
create index if not exists demo_sessions_phone_idx on demo_sessions (phone, updated_at desc);
alter table demo_sessions enable row level security;

-- Selector operativo global. Ningún despliegue reactiva WhatsApp automáticamente.
create table if not exists messaging_settings (
  id boolean primary key default true check (id),
  active_channel text not null default 'pausado' check (active_channel in ('pausado', 'whatsapp')),
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);
insert into messaging_settings (id) values (true) on conflict do nothing;
alter table messaging_settings enable row level security;
alter table channel_conversations add column if not exists channel_revision integer not null default 0;
alter table demo_sessions add column if not exists channel_revision integer not null default 0;

-- El campo anterior se conserva en instalaciones existentes para que el despliegue
-- previo siga leyendo la configuración durante el build.
-- Retirar Telegram sin perder el historial ni encender el WhatsApp general.
update messaging_settings
  set active_channel = 'pausado', revision = revision + 1, updated_at = now()
  where id and active_channel = 'telegram';
update channel_conversations set closed_at = now()
  where chat_id like 'telegram:%' and closed_at is null;
update demo_sessions set status = 'terminada', updated_at = now()
  where chat_id like 'telegram:%' and status not in ('terminada', 'error');
alter table messaging_settings drop constraint if exists messaging_settings_active_channel_check;
alter table messaging_settings add constraint messaging_settings_active_channel_check
  check (active_channel in ('pausado', 'whatsapp'));

-- Tokens de prueba de fichas y registro para el límite del formulario de demos.
create table if not exists demo_handoffs (
  token text primary key,
  website text not null,
  requester_hash text not null,
  claimed_by text,
  expires_at timestamptz not null default now() + interval '15 minutes',
  created_at timestamptz not null default now()
);
create index if not exists demo_handoffs_requester_idx on demo_handoffs (requester_hash, created_at);
alter table demo_handoffs enable row level security;

alter table conversations drop constraint if exists conversations_channel_check;
alter table conversations add constraint conversations_channel_check check (channel in ('whatsapp', 'telegram', 'telefono', 'web'));

alter table appointments drop constraint if exists appointments_source_check;
alter table appointments add constraint appointments_source_check check (source in ('whatsapp', 'telegram', 'telefono', 'web', 'panel', 'campana', 'smile_connect'));

-- Perfiles editables: conservar una demo mantiene su agenda simulada.
alter table clinics add column if not exists retained_at timestamptz;
alter table clinics add column if not exists updated_at timestamptz not null default now();
alter table clinics add column if not exists context_revision integer not null default 0;
alter table clinics add column if not exists payment_methods text;
alter table clinics add column if not exists agent_context text;
alter table demo_sessions add column if not exists reused_profile boolean not null default false;
alter table demo_handoffs add column if not exists clinic_id uuid references clinics(id) on delete cascade;
-- Email opcional de quien inicia una demo en /probar-demo.
alter table demo_handoffs add column if not exists email text;
-- Los enlaces de perfil del panel («Probar a Sofi», «Probar este perfil») no vencen nunca y se
-- pueden reutilizar; los que ya existían también (idempotente). Se borran solo con su clínica.
update demo_handoffs set expires_at = 'infinity' where clinic_id is not null and expires_at <> 'infinity';

-- Referencias de cada lectura: texto realmente leído y ficha propuesta, sin HTML ejecutable.
create table if not exists clinic_imports (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  source_url text not null,
  status text not null check (status in ('reading', 'pending', 'applied', 'discarded', 'error')),
  pages jsonb not null default '[]',
  profile jsonb,
  error text,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
create index if not exists clinic_imports_clinic_idx on clinic_imports (clinic_id, created_at desc);
create unique index if not exists clinic_imports_reading_idx on clinic_imports (clinic_id) where status = 'reading';
alter table clinic_imports enable row level security;
alter table clinic_imports add column if not exists started_at timestamptz;

-- Acceso propio de un consultorio: un código que solo abre su clínica en el panel.
-- Se guarda únicamente el hash del código; el código completo se muestra una vez.
create table if not exists clinic_access (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  label text,
  code_hash text not null unique,
  code_hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists clinic_access_clinic_idx on clinic_access (clinic_id, created_at desc);
alter table clinic_access enable row level security;

-- Revisión de la ficha con la que arrancó cada charla: si la clínica cambia, el agente
-- arranca otra conversación con los datos nuevos. Null en las anteriores: siguen igual.
alter table channel_conversations add column if not exists context_revision integer;

-- Intentos fallidos de ingreso al panel (hash del origen, sin la IP en claro).
create table if not exists login_failures (
  id bigint generated always as identity primary key,
  requester_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists login_failures_requester_idx on login_failures (requester_hash, created_at);
alter table login_failures enable row level security;

-- Quién cambió qué de cada ficha (el administrador o el consultorio con su código).
create table if not exists clinic_changes (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  actor text not null,
  area text not null,
  created_at timestamptz not null default now()
);
create index if not exists clinic_changes_clinic_idx on clinic_changes (clinic_id, created_at desc);
alter table clinic_changes enable row level security;

-- Demos por persona por día desde la landing o el chat. Null = sin límite (se ajusta en Sistema).
alter table messaging_settings add column if not exists demo_daily_limit integer;

-- ---------------------------------------------------------------------------
-- Google Calendar: una cuenta conectada por clínica y un calendario por profesional.
-- Turnia sigue siendo la dueña de sus turnos (no se pisan dos reservas); de Google
-- toma lo ocupado y le escribe cada turno al calendario del profesional.
-- ---------------------------------------------------------------------------
create table if not exists calendar_connections (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null unique references clinics(id) on delete cascade,
  provider text not null default 'google' check (provider in ('google')),
  account_email text,
  -- Cifrados con AES-256-GCM (src/lib/calendar/crypto.ts): nunca en texto plano.
  refresh_token text not null,
  access_token text,
  access_expires_at timestamptz,
  status text not null default 'conectado' check (status in ('conectado', 'error')),
  last_error text,
  last_sync_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table calendar_connections enable row level security;

alter table professionals add column if not exists google_calendar_id text;
alter table professionals add column if not exists google_calendar_name text;
-- Lo ocupado del calendario del profesional, leído hace poco (evita esperar a Google en cada consulta).
alter table professionals add column if not exists google_busy jsonb;
alter table professionals add column if not exists google_busy_from timestamptz;
alter table professionals add column if not exists google_busy_to timestamptz;
alter table professionals add column if not exists google_busy_at timestamptz;

-- Estado del evento de cada turno en el calendario del profesional.
alter table appointments add column if not exists calendar_event_id text;
alter table appointments add column if not exists calendar_event_calendar text;
alter table appointments add column if not exists calendar_sync text;
alter table appointments add column if not exists calendar_error text;
alter table appointments add column if not exists calendar_attempts integer not null default 0;
alter table appointments drop constraint if exists appointments_calendar_sync_check;
alter table appointments add constraint appointments_calendar_sync_check check (calendar_sync is null or calendar_sync in ('pendiente', 'ok', 'error'));
create index if not exists appointments_calendar_pending_idx on appointments (clinic_id) where calendar_sync in ('pendiente', 'error');

-- Cualquier alta o cambio de un turno (agente, panel, campañas) deja su evento pendiente
-- de sincronizar, sin depender de que cada camino del código se acuerde de avisar.
-- Los turnos históricos o ya cancelados que entran de una importación no se mandan a Google.
create or replace function turnia_calendar_mark() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.calendar_event_id is null
     and (new.ends_at <= now() - interval '1 day' or new.status not in ('confirmado', 'pendiente', 'atendido', 'ausente')) then
    return new;
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.starts_at is distinct from old.starts_at
     or new.ends_at is distinct from old.ends_at or new.professional_id is distinct from old.professional_id then
    if new.calendar_event_id is not null or exists (
      select 1 from professionals p join calendar_connections c on c.clinic_id = p.clinic_id
      where p.id = new.professional_id and p.google_calendar_id is not null
    ) then
      new.calendar_sync := 'pendiente';
      new.calendar_attempts := 0;
      new.calendar_error := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists appointments_calendar_mark on appointments;
create trigger appointments_calendar_mark before insert or update on appointments
  for each row execute function turnia_calendar_mark();

-- Ventas de Turnia: separado de pacientes, turnos y campañas clínicas.
create table if not exists sales_settings (
  id smallint primary key check (id = 1),
  agent_id text,
  voice_id text,
  tool_ids text[] not null default '{}',
  enabled boolean not null default false,
  budget_date date,
  budget_cents integer not null default 0 check (budget_cents between 0 and 10000),
  updated_at timestamptz not null default now()
);
insert into sales_settings (id) values (1) on conflict do nothing;
alter table sales_settings enable row level security;

alter table sales_settings add column if not exists first_message text;
alter table sales_settings add column if not exists system_prompt text;
alter table sales_settings add column if not exists config_version integer not null default 0;
alter table sales_settings add column if not exists applied_at timestamptz;
alter table sales_settings add column if not exists needs_sync boolean not null default false;

create table if not exists sales_config_versions (
  version integer primary key,
  first_message text not null,
  system_prompt text not null,
  voice_id text not null,
  source text not null,
  created_at timestamptz not null default now()
);
alter table sales_config_versions enable row level security;

create table if not exists sales_prospects (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  phone text not null check (phone ~ '^\+54[0-9]{10,11}$'),
  website text not null,
  context text not null default '',
  eligibility text not null default 'sin_revisar' check (eligibility in ('sin_revisar', 'solicito_llamada', 'no_llame_revisado')),
  evidence text not null default '',
  reviewed_at timestamptz,
  outcome text,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists sales_prospects_phone_idx on sales_prospects (phone);
alter table sales_prospects enable row level security;

create table if not exists sales_calls (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null unique,
  prospect_id uuid not null references sales_prospects(id),
  agent_id text not null,
  phone text not null,
  business_name text not null,
  context text not null,
  budget_date date not null,
  reserved_cents integer not null default 100 check (reserved_cents = 100),
  status text not null default 'iniciando' check (status in ('iniciando','en_curso','completada','fallida','incierta')),
  conversation_id text unique,
  duration_secs integer,
  credits integer,
  transcript jsonb,
  summary text,
  outcome text,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists sales_calls_budget_idx on sales_calls (budget_date);
create index if not exists sales_calls_prospect_idx on sales_calls (prospect_id, created_at desc);
alter table sales_calls enable row level security;
alter table sales_calls add column if not exists config_version integer not null default 0;

create table if not exists sales_suppressions (
  phone text primary key,
  reason text not null,
  source_call_id uuid references sales_calls(id),
  created_at timestamptz not null default now()
);
alter table sales_suppressions enable row level security;

-- ---------------------------------------------------------------------------
-- Campañas para activar la base: historial que trae la clínica de su sistema anterior,
-- controles indicados por paciente, reglas de contacto y audiencia que se revisa antes de enviar.
-- ---------------------------------------------------------------------------
-- Cada importación de pacientes (Excel o CSV que exporta la clínica).
create table if not exists patient_imports (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  source text,
  actor text not null,
  rows_total integer not null default 0,
  created_patients integer not null default 0,
  updated_patients integer not null default 0,
  visits integer not null default 0,
  skipped integer not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists patient_imports_clinic_idx on patient_imports (clinic_id, created_at desc);
alter table patient_imports enable row level security;

-- Visitas anteriores a Turnia: cuentan como turnos atendidos para el recall y la reactivación.
create table if not exists patient_visits (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  appointment_type_id uuid references appointment_types(id) on delete set null,
  service text not null default '',
  professional text,
  visited_at date not null,
  import_id uuid references patient_imports(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (patient_id, visited_at, service)
);
create index if not exists patient_visits_clinic_idx on patient_visits (clinic_id, patient_id, visited_at desc);
alter table patient_visits enable row level security;

-- Control indicado para un paciente puntual ("volvé en 3 meses"); la importación que lo creó.
alter table patients add column if not exists next_control_at date;
alter table patients add column if not exists next_control_reason text;
alter table patients add column if not exists import_id uuid references patient_imports(id) on delete set null;

-- Reglas de contacto: cuándo un paciente cuenta como inactivo y cada cuántos días, como mucho,
-- se le escribe para que vuelva a sacar turno.
alter table clinics add column if not exists reactivation_months integer not null default 12;
alter table clinics add column if not exists contact_cooldown_days integer not null default 30;
alter table clinics drop constraint if exists clinics_reactivation_months_check;
alter table clinics add constraint clinics_reactivation_months_check check (reactivation_months between 3 and 60);
alter table clinics drop constraint if exists clinics_contact_cooldown_days_check;
alter table clinics add constraint clinics_contact_cooldown_days_check check (contact_cooldown_days between 0 and 365);

-- La audiencia queda guardada al crear la campaña: se revisa, se quita a quien no corresponde y se envía.
alter table campaign_recipients add column if not exists detail text;
alter table campaign_recipients add column if not exists context text;
alter table campaign_recipients add column if not exists value numeric(12, 2);
alter table campaign_recipients add column if not exists created_at timestamptz not null default now();
alter table campaign_recipients drop constraint if exists campaign_recipients_status_check;
alter table campaign_recipients add constraint campaign_recipients_status_check
  check (status in ('pendiente', 'enviado', 'error', 'respondio', 'agendo', 'excluido'));
create index if not exists campaign_recipients_patient_idx on campaign_recipients (patient_id, sent_at desc);
-- Mensaje propio de la campaña ({nombre} y {detalle}); por Meta se sigue usando el template aprobado.
alter table campaigns add column if not exists message text;
-- Enviado a mano desde el WhatsApp de la clínica (botón que abre el chat con el mensaje escrito).
alter table campaign_recipients add column if not exists manual boolean not null default false;

-- ---------------------------------------------------------------------------
-- Prospección: odontólogos a los que Axel les escribe a mano (WhatsApp, Instagram, llamada o
-- visita), cada uno con su link de demo (/p/<código>). Separado de las llamadas de Sofi.
-- ---------------------------------------------------------------------------
create table if not exists sales_outreach (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name text not null,
  greeting text not null default '',
  title text not null default '',
  business_name text not null default '',
  zone text not null default '',
  address text not null default '',
  specialty text not null default '',
  phone text check (phone is null or phone ~ '^\+54[0-9]{10,11}$'),
  phone_kind text check (phone_kind in ('movil', 'consultorio', 'fijo')),
  instagram text,
  email text,
  website text,
  priority smallint not null default 2 check (priority between 1 and 3),
  signals text not null default '',
  source text not null default '',
  status text not null default 'por_contactar'
    check (status in ('por_contactar', 'contactado', 'respondio', 'reunion', 'cliente', 'no_interesa', 'sin_canal', 'baja')),
  touches smallint not null default 0,
  last_channel text,
  first_contact_at timestamptz,
  last_contact_at timestamptz,
  next_action_on date,
  opened_at timestamptz,
  opens integer not null default 0,
  demo_at timestamptz,
  lead_id uuid references leads(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sales_outreach_queue_idx on sales_outreach (status, next_action_on, priority);
create index if not exists sales_outreach_phone_idx on sales_outreach (phone);
alter table sales_outreach enable row level security;
-- «consultorio»: el celular del consultorio, el WhatsApp que figura en su web (lo lee la recepción).
alter table sales_outreach drop constraint if exists sales_outreach_phone_kind_check;
alter table sales_outreach add constraint sales_outreach_phone_kind_check check (phone_kind in ('movil', 'consultorio', 'fijo'));
-- El saludo de WhatsApp sin link («¡Buenas! ¿Hablo con…?») va antes de la presentación con la demo,
-- para que WhatsApp no bloquee el número. No cuenta como toque.
alter table sales_outreach add column if not exists greeted_at timestamptz;
-- La cuenta real (no demo) que se le dio a esta persona, para medir la prospección hasta la clínica activa.
alter table sales_outreach add column if not exists clinic_id uuid references clinics(id) on delete set null;
alter table sales_outreach add column if not exists account_at timestamptz;

-- Historia de cada contacto: mensajes, llamadas, visitas, respuestas, cambios de estado y la demo.
create table if not exists sales_outreach_events (
  id uuid primary key default gen_random_uuid(),
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  kind text not null check (kind in ('mensaje', 'llamada', 'visita', 'estado', 'nota', 'abrio', 'demo')),
  channel text,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists sales_outreach_events_idx on sales_outreach_events (outreach_id, created_at desc);
create index if not exists sales_outreach_events_day_idx on sales_outreach_events (created_at) where kind = 'mensaje';
alter table sales_outreach_events enable row level security;

-- La vista previa de su link en WhatsApp, ya armada: armarla tarda 2 a 4 s y WhatsApp no espera
-- (src/lib/sales/demo-preview.ts). `version` cambia con los datos que muestra o con el dibujo.
create table if not exists sales_outreach_previews (
  outreach_id uuid primary key references sales_outreach(id) on delete cascade,
  version text not null,
  image bytea not null,
  created_at timestamptz not null default now()
);
alter table sales_outreach_previews enable row level security;
-- 29/10/2026: pasan a JPEG (pesan un cuarto); la columna deja de llamarse png.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sales_outreach_previews' and column_name = 'png') then
    alter table sales_outreach_previews rename column png to image;
  end if;
end $$;

-- Cambios de datos que corren una sola vez (el esquema se aplica en cada deploy).
create table if not exists data_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);
alter table data_migrations enable row level security;

-- 28/10/2026: toda la prospección vuelve a «Por contactar» para empezar de nuevo con el saludo sin
-- link. Se borran los contactos y cambios de estado registrados (queda una nota con lo que había);
-- se conservan los datos, las notas y si abrió o probó su demo. Los que pidieron la baja siguen así.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-10-28-prospeccion-por-contactar') then
    insert into sales_outreach_events (outreach_id, kind, detail)
    select id, 'nota', 'Se reinició la prospección: vuelve a «Por contactar» (antes: ' || status || ', ' || touches || ' mensajes).'
    from sales_outreach where status <> 'baja' and (status <> 'por_contactar' or touches > 0 or first_contact_at is not null);
    delete from sales_outreach_events e using sales_outreach o
    where e.outreach_id = o.id and o.status <> 'baja' and e.kind in ('mensaje', 'llamada', 'visita', 'estado');
    update sales_outreach set status = 'por_contactar', touches = 0, greeted_at = null, first_contact_at = null, last_contact_at = null,
      last_channel = null, next_action_on = null, updated_at = now()
    where status <> 'baja';
    insert into data_migrations (name) values ('2026-10-28-prospeccion-por-contactar');
  end if;
end $$;

-- Mensajes de la prospección (editables desde el panel) y metas de la semana.
alter table sales_settings add column if not exists outreach_templates jsonb not null default '{}'::jsonb;
alter table sales_settings add column if not exists outreach_daily_goal integer not null default 50;
alter table sales_settings add column if not exists outreach_weekly_goal integer not null default 250;
-- Conversión esperada de cada paso del embudo comercial (la editan en Chapa Labs): { paso: 0.45 }.
alter table sales_settings add column if not exists outreach_funnel_rates jsonb not null default '{}'::jsonb;
alter table sales_settings add column if not exists outreach_voice_rules jsonb not null default '{}'::jsonb;

-- Pedidos de demo → Google Sheets: la URL de la aplicación web de Apps Script que el usuario
-- implementa en su planilla, y el resultado de la última copia.
alter table sales_settings add column if not exists leads_sheet_url text;
alter table sales_settings add column if not exists leads_sheet_name text;
alter table sales_settings add column if not exists leads_sheet_synced_at timestamptz;
alter table sales_settings add column if not exists leads_sheet_error text;

-- ---------------------------------------------------------------------------
-- Google Sheets: la planilla que Turnia mantiene al día en el Drive de quien conectó su cuenta
-- (src/lib/sheets/). owner = 'turnia' es la de prospección y pedidos de demo; más adelante, una por
-- clínica. Con el permiso drive.file Turnia solo ve las planillas que creó (o que le eligieron).
-- ---------------------------------------------------------------------------
create table if not exists sheets_connections (
  id uuid primary key default gen_random_uuid(),
  owner text not null unique,
  account_email text,
  -- Cifrados con AES-256-GCM (src/lib/calendar/crypto.ts): nunca en texto plano.
  refresh_token text not null,
  access_token text,
  access_expires_at timestamptz,
  spreadsheet_id text,
  spreadsheet_url text,
  status text not null default 'conectado' check (status in ('conectado', 'reconectar', 'sin_planilla')),
  last_error text,
  -- Una copia por vez: quién pidió copiar, quién está copiando y hasta cuándo quedó copiado.
  sync_requested_at timestamptz,
  sync_started_at timestamptz,
  last_sync_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table sheets_connections enable row level security;

-- ---------------------------------------------------------------------------
-- Otros números de un mismo paciente. Cuando alguien que ya es paciente escribe
-- desde otro número (o desde la demo web) y se confirma quién es por DNI, ese
-- número queda apuntando a su ficha en lugar de crear una nueva.
-- ---------------------------------------------------------------------------
create table if not exists patient_phones (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  patient_id uuid not null references patients(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (clinic_id, phone)
);
create index if not exists patient_phones_patient_idx on patient_phones (patient_id);
alter table patient_phones enable row level security;

-- Buscar al paciente por DNI (agente y unificación de fichas repetidas).
create index if not exists patients_dni_idx on patients (clinic_id, dni) where dni is not null;

-- ---------------------------------------------------------------------------
-- Turno con dos profesionales (30/10/2026): por ejemplo, una cirugía que hacen
-- juntos. El turno queda en la agenda de los dos y ocupa el horario de ambos.
-- La constraint de superposición cubre al principal; el segundo lo controla la
-- app dentro de la transacción, con los locks por profesional.
-- ---------------------------------------------------------------------------
alter table appointments add column if not exists second_professional_id uuid references professionals(id) on delete restrict;
alter table appointments drop constraint if exists appointments_second_professional_check;
alter table appointments add constraint appointments_second_professional_check
  check (second_professional_id is null or second_professional_id <> professional_id);
create index if not exists appointments_second_professional_idx on appointments (second_professional_id, starts_at)
  where second_professional_id is not null;

-- Prestaciones que solo da el consultorio (30/10/2026): por ejemplo, una endodoncia que el
-- profesional tiene que evaluar antes. El agente no la ofrece, no la reserva ni la mueve.
alter table appointment_types add column if not exists panel_only boolean not null default false;

-- ---------------------------------------------------------------------------
-- Fotos y PDF que manda el paciente (30/10/2026): credenciales, órdenes, recetas,
-- estudios. Claude las lee para el agente y quedan para que el consultorio las vea.
-- patient_id se completa si el número ya era de una ficha; si no, se busca por teléfono.
-- ---------------------------------------------------------------------------
create table if not exists patient_documents (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid references patients(id) on delete cascade,
  phone text not null,
  channel text not null check (channel in ('whatsapp', 'telegram')),
  kind text not null check (kind in ('credencial', 'orden', 'receta', 'estudio', 'otro', 'ilegible')),
  summary text,
  mimetype text not null,
  file bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists patient_documents_phone_idx on patient_documents (clinic_id, phone, created_at desc);
create index if not exists patient_documents_patient_idx on patient_documents (patient_id, created_at desc);
alter table patient_documents enable row level security;

-- Línea WAHA propia de una clínica. El callback conserva su origen aunque el
-- administrador cambie el canal de la demo; una línea eliminada nunca cae en la general.
alter table channel_conversations add column if not exists waha_connection_id text;

-- ---------------------------------------------------------------------------
-- Familias con un mismo celular y pacientes sin celular (02/11/2026). La base que
-- trae el consultorio tiene a una madre y sus hijos con el celular de ella, y
-- pacientes sin celular o con un número que no sirve: todos tienen su ficha.
-- - El celular deja de identificar a una sola ficha y puede faltar.
-- - patient_phones pasa a ser «por quién habla este número»: un número de otra
--   ficha del mismo paciente o, en un celular compartido, el familiar con el que
--   se está hablando (lo elige buscar_paciente con el DNI, o el panel).
-- - Sexo y dirección, que trae la ficha del sistema anterior.
-- ---------------------------------------------------------------------------
alter table patients alter column phone drop not null;
do $$
declare
  con text;
begin
  for con in
    select c.conname from pg_constraint c
    where c.conrelid = 'patients'::regclass and c.contype = 'u'
      and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
           where a.attrelid = c.conrelid and a.attnum = any(c.conkey)) = array['clinic_id', 'phone']
  loop
    execute format('alter table patients drop constraint %I', con);
  end loop;
end $$;
create index if not exists patients_phone_idx on patients (clinic_id, phone) where phone is not null;
alter table patients add column if not exists sex text;
alter table patients drop constraint if exists patients_sex_check;
alter table patients add constraint patients_sex_check check (sex is null or sex in ('femenino', 'masculino', 'otro'));
alter table patients add column if not exists address text;

-- ---------------------------------------------------------------------------
-- Integración con Smile Connect y sobreturnos del consultorio (02/11/2026).
-- - Los consultorios que usan otro sistema en recepción (Smile Connect) pueden
--   importar su agenda histórica y sincronizarla en vivo con el userscript.
-- - La base permite guardar los sobreturnos reales que trae el consultorio (la
--   grilla de la Agenda ya los dibuja en paralelo); el agente sigue sin poder
--   superponer dos turnos porque `insertAppointment` bloquea por profesional y
--   verifica que ninguno de los dos profesionales esté ocupado.
-- ---------------------------------------------------------------------------
alter table appointments drop constraint if exists appointments_no_overlap;
create index if not exists appointments_active_pro_idx
  on appointments (professional_id, starts_at, ends_at)
  where status in ('confirmado', 'pendiente');

alter table appointments drop constraint if exists appointments_source_check;
alter table appointments add constraint appointments_source_check
  check (source in ('whatsapp', 'telegram', 'telefono', 'web', 'panel', 'campana', 'smile_connect'));

alter table appointments add column if not exists external_id text;
alter table appointments add column if not exists external_status text;
create unique index if not exists appointments_external_idx
  on appointments (clinic_id, external_id) where external_id is not null;

alter table schedule_blocks add column if not exists external_id text;
create unique index if not exists schedule_blocks_external_idx
  on schedule_blocks (clinic_id, external_id) where external_id is not null;

-- Un paciente puede venir con más de un ID externo si tenía fichas duplicadas en
-- el sistema anterior y se unificaron en una sola ficha de Turnia.
create table if not exists patient_external_ids (
  clinic_id uuid not null references clinics(id) on delete cascade,
  external_id text not null,
  patient_id uuid not null references patients(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clinic_id, external_id)
);
create index if not exists patient_external_ids_patient_idx on patient_external_ids (patient_id);
alter table patient_external_ids enable row level security;

create table if not exists smile_connect_connections (
  clinic_id uuid primary key references clinics(id) on delete cascade,
  token_hash text not null unique,
  token_hint text not null,
  encrypted_token text not null,
  last_sync_at timestamptz,
  last_sync_summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table smile_connect_connections enable row level security;

-- Nombre propio del turno cuando dice más que su prestación: el paciente pidió una «Consulta de
-- implantes» y se reservó la prestación de consulta. Lo muestran la agenda, la ficha, los
-- recordatorios y Google Calendar; vacío, el turno se llama como su prestación.
alter table appointments add column if not exists title text;

-- Seguimiento de turnos ofrecidos por chat: si el agente le pasó horarios al paciente y no
-- contestó, se le vuelve a escribir (0, 1 o 2 veces) con los horarios que siguen libres.
alter table clinics add column if not exists followup_attempts integer not null default 1
  check (followup_attempts between 0 and 2);
alter table clinics add column if not exists followup_delay_hours integer not null default 2
  check (followup_delay_hours between 1 and 24);

-- Cada búsqueda de horarios del agente en una conversación (la última por paciente queda abierta).
create table if not exists agent_offers (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  -- Conversación de ElevenLabs en la que se ofrecieron los horarios.
  conversation_id text not null,
  patient_phone text not null,
  -- Lo que buscó (consultar_disponibilidad), para volver a buscarlo al escribirle.
  query jsonb not null,
  type_name text not null,
  followups_sent integer not null default 0,
  last_followup_at timestamptz,
  -- Contestó, reservó, se agotaron los intentos o venció.
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists agent_offers_open_idx on agent_offers (created_at) where closed_at is null;
create index if not exists agent_offers_patient_idx on agent_offers (clinic_id, patient_phone, created_at desc);
alter table agent_offers enable row level security;

-- ---------------------------------------------------------------------------
-- Protocolos odontológicos y reglas del panel (PLAN_PROTOCOLOS.md, 4/11/2026)
-- ---------------------------------------------------------------------------
-- Reglas para que Sofi mueva turnos ya dados (Panel → Configuración → Turnos y urgencias).
alter table clinics add column if not exists reschedule_notice_hours integer check (reschedule_notice_hours between 1 and 720);
alter table clinics add column if not exists reschedule_max_minutes integer check (reschedule_max_minutes between 15 and 600);
alter table clinics add column if not exists keep_duration_on_reschedule boolean not null default false;
-- Palabras que, en el nombre, el título o las notas del turno, hacen que lo mueva recepción.
alter table clinics add column if not exists reception_only_terms text;
-- Sofi mueve también los turnos de prestaciones que da solo el consultorio (si no, no los toca).
alter table clinics add column if not exists move_panel_only boolean not null default false;
-- «Si el paciente ya tiene el turno, Sofi lo puede mover». Lo que da solo el consultorio, además,
-- solo si la clínica lo permite (move_panel_only).
alter table appointment_types add column if not exists agent_can_reschedule boolean not null default true;

-- 4/11/2026: las reglas de Guerra–Mininni para mover turnos estaban escritas en el código. Pasan a
-- su ficha con los mismos valores; desde ahí las cambia el consultorio en el panel.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-04-reglas-guerra-mininni') then
    update clinics set reschedule_notice_hours = 24, reschedule_max_minutes = 120, keep_duration_on_reschedule = true,
      reception_only_terms = 'implante, implantación, exodoncia, extracción, regeneración', move_panel_only = true
    where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-11-04-reglas-guerra-mininni');
  end if;
end $$;

-- Aviso mínimo para que Sofi cancele (vacío: sin mínimo; con menos aviso, deriva a recepción).
alter table clinics add column if not exists cancel_notice_hours integer check (cancel_notice_hours between 1 and 720);
-- Cómo trata a los pacientes: vacío = de vos (o lo que digan las instrucciones de la clínica).
alter table clinics add column if not exists tone text check (tone in ('vos', 'usted'));
-- Protocolo odontológico de Turnia (src/lib/agent/modules/odontologia.ts): prendido en todos los
-- consultorios odontológicos (se detecta por la especialidad). Turnia lo puede apagar en una clínica.
alter table clinics add column if not exists dental_protocol boolean not null default true;
-- Horas reservadas para urgencias: cuántas horas antes quedan libres para cualquier prestación
-- (vacío: nunca; solo las usan los turnos de urgencia o el consultorio desde la Agenda).
alter table clinics add column if not exists urgent_release_hours integer check (urgent_release_hours between 1 and 72);

alter table appointment_types add column if not exists is_urgent boolean not null default false;
-- Prestación previa obligatoria: para reservar esta, el paciente tiene que haber tenido (o tener
-- reservada) aquella. Por ejemplo, la colocación de implantes pide la consulta de implantes.
alter table appointment_types add column if not exists requires_type_id uuid references appointment_types(id) on delete set null;
-- Qué preguntar antes de reservar (por ejemplo, si tiene una panorámica reciente).
alter table appointment_types add column if not exists ask_before text;
-- Cómo dice el precio Sofi: referencia (como hasta ahora), exacto, «desde» o no lo informa.
alter table appointment_types add column if not exists price_mode text not null default 'referencia'
  check (price_mode in ('referencia', 'exacto', 'desde', 'no_informar'));

-- Horarios reservados para urgencias y horarios que sirven solo para algunas prestaciones
-- (vacío: todas). Por ejemplo, conductos solo los jueves.
alter table schedules add column if not exists urgent_only boolean not null default false;
alter table schedules add column if not exists appointment_type_ids uuid[];

-- Qué prestaciones hace cada profesional. Sin filas, hace todas las de su especialidad (como antes).
create table if not exists professional_appointment_types (
  professional_id uuid not null references professionals(id) on delete cascade,
  appointment_type_id uuid not null references appointment_types(id) on delete cascade,
  primary key (professional_id, appointment_type_id)
);
create index if not exists professional_appointment_types_type_idx on professional_appointment_types (appointment_type_id);
alter table professional_appointment_types enable row level security;

-- Matriz de coberturas: qué se acepta por obra social o prepaga, con plan, prestación y profesional
-- opcionales. La más específica manda. Las aplican consultar_disponibilidad y reservar_turno.
create table if not exists coverage_rules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  coverage text not null,
  plan text,
  appointment_type_id uuid references appointment_types(id) on delete cascade,
  professional_id uuid references professionals(id) on delete cascade,
  mode text not null check (mode in ('acepta', 'copago', 'reintegro', 'no_acepta')),
  copay numeric(12, 2) check (copay is null or copay > 0),
  requires_authorization boolean not null default false,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists coverage_rules_clinic_idx on coverage_rules (clinic_id);
alter table coverage_rules enable row level security;

-- Cambios hechos en Google Calendar a un turno de Turnia (el profesional lo movió o lo borró):
-- se avisa una vez al equipo con una tarea. Se limpia cuando el evento vuelve a coincidir.
alter table appointments add column if not exists calendar_drift text;
alter table appointments add column if not exists calendar_drift_at timestamptz;

-- Prospección: qué software de agenda usa el consultorio, para saber qué integrar primero.
alter table sales_outreach add column if not exists agenda_software text;

-- Permiso limitado a turnos de una conversación verificada desde otro número.
-- No toca patient_phones, que es la identidad persistente del número.
create table if not exists conversation_appointment_access (
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  conversation_id text not null,
  patient_id uuid not null references patients(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  primary key (clinic_id, phone, conversation_id)
);
create index if not exists conversation_appointment_access_expires_idx on conversation_appointment_access (expires_at);
alter table conversation_appointment_access enable row level security;

-- ---------------------------------------------------------------------------
-- Ficha de salud (04/11/2026): la que el paciente firma en el consultorio. Sofi se la
-- ofrece por chat después de confirmar su primera consulta (o cuando pasó más de un año
-- desde la última); el paciente la completa copiando y pegando, y el consultorio la
-- imprime igual a la de papel para que la firme al llegar.
-- - data: lo que declaró (respuestas SI/NO, detalles, domicilio, bioseguridad).
-- - Una fila por ficha: la abierta (completed_at vacío) junta las respuestas parciales;
--   invited_at evita mandarle la plantilla de nuevo en cada turno.
-- ---------------------------------------------------------------------------
create table if not exists patient_health_forms (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  source text,
  conversation_id text,
  invited_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists patient_health_forms_patient_idx on patient_health_forms (patient_id, created_at desc);
alter table patient_health_forms enable row level security;

-- Teléfonos del equipo del consultorio con acceso total por WhatsApp (Panel → Configuración →
-- Consultorio, solo Turnia). Sofi los reconoce solo por WhatsApp, donde el número no se puede
-- falsear: les muestra la agenda y los pacientes y les deja cambiar cualquier turno.
create table if not exists clinic_staff_phones (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  -- Normalizado como los pacientes (5491155550000).
  phone text not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (clinic_id, phone)
);
alter table clinic_staff_phones enable row level security;

-- ---------------------------------------------------------------------------
-- Audios de seguimiento de la prospección (MVP, 05/11): Axel graba una vez y el panel lo manda
-- como nota de voz desde su número (WAHA_PROSPECCION), de a uno y con pausas. Cada envío cuenta
-- como un mensaje de los tres y queda en la historia del contacto.
-- ---------------------------------------------------------------------------
create table if not exists sales_voice_notes (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  mimetype text not null,
  audio bytea not null,
  created_at timestamptz not null default now()
);
alter table sales_voice_notes enable row level security;

create table if not exists sales_voice_sends (
  id uuid primary key default gen_random_uuid(),
  -- null cuando sale solo texto (el saludo, o un mensaje sin audio).
  voice_note_id uuid references sales_voice_notes(id) on delete cascade,
  -- null en las pruebas a un número propio: no cuentan en el embudo ni en el tope del día.
  outreach_id uuid references sales_outreach(id) on delete cascade,
  phone text not null,
  status text not null check (status in ('enviando', 'enviado', 'error')),
  error text,
  created_at timestamptz not null default now()
);
-- El mismo audio sale una sola vez por persona (un error permite reintentar).
create unique index if not exists sales_voice_sends_once on sales_voice_sends (voice_note_id, outreach_id)
  where outreach_id is not null and status <> 'error';
create index if not exists sales_voice_sends_day_idx on sales_voice_sends (created_at) where outreach_id is not null;
-- 09/11: también salen mensajes de texto (el saludo y la presentación), con la etapa de cada envío.
alter table sales_voice_sends alter column voice_note_id drop not null;
alter table sales_voice_sends add column if not exists stage text;
alter table sales_voice_sends add column if not exists failure_code text;
alter table sales_voice_sends add column if not exists sender_phone text;
create index if not exists sales_voice_sends_phone_recent_idx on sales_voice_sends (phone, created_at desc)
  where outreach_id is not null;
-- El mensaje de texto de una etapa sale una sola vez por persona.
create unique index if not exists sales_voice_sends_text_once on sales_voice_sends (outreach_id, stage)
  where outreach_id is not null and voice_note_id is null and status <> 'error';
alter table sales_voice_sends enable row level security;

-- Un contacto puede tener un chat iniciado desde cada una de las líneas de prospección.
-- Se guarda también el teléfono del contacto: un cambio en su ficha no hereda esa verificación.
create table if not exists sales_outreach_whatsapp_senders (
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  phone text not null,
  sender_phone text not null check (sender_phone ~ '^[0-9]{8,15}$'),
  created_at timestamptz not null default now(),
  primary key (outreach_id, phone, sender_phone)
);
alter table sales_outreach_whatsapp_senders enable row level security;

-- ---------------------------------------------------------------------------
-- Cierre de la demo (05/11): de qué persona de la prospección es cada demo del navegador (para el
-- «Escribirle a Axel» con su nombre) y el aviso de que tocó ese botón, que queda en su historia.
-- ---------------------------------------------------------------------------
alter table demo_sessions add column if not exists outreach_code text;
alter table sales_outreach_events drop constraint if exists sales_outreach_events_kind_check;
alter table sales_outreach_events add constraint sales_outreach_events_kind_check
  check (kind in ('mensaje', 'llamada', 'visita', 'estado', 'nota', 'abrio', 'demo', 'pidio_hablar'));

-- ---------------------------------------------------------------------------
-- Límites de Sofi por chat (05/11): números en silencio (bots, vendedores o exceso de mensajes)
-- y el registro de mensajes y archivos por número, para los topes y el fusible diario por clínica.
-- ---------------------------------------------------------------------------
create table if not exists chat_mutes (
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  until timestamptz not null,
  reason text not null check (reason in ('bot', 'vendedor', 'exceso')),
  detail text,
  created_at timestamptz not null default now(),
  primary key (clinic_id, phone)
);
alter table chat_mutes enable row level security;

create table if not exists chat_usage (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  kind text not null check (kind in ('mensaje', 'documento')),
  created_at timestamptz not null default now()
);
create index if not exists chat_usage_phone_idx on chat_usage (clinic_id, phone, kind, created_at desc);
create index if not exists chat_usage_day_idx on chat_usage (clinic_id, kind, created_at);
alter table chat_usage enable row level security;

-- ---------------------------------------------------------------------------
-- Follow-up (Panel → Follow-up, traído de habita.): una next best action por etapa del embudo de
-- EMBUDO.md, con versiones medidas. Una versión no se edita ni se borra: cambiar el texto crea la
-- siguiente, así sus números siguen valiendo. Por etapa, una activa y como mucho una a prueba
-- (A/B 50/50). Cada ejecución guarda el paso del embudo en que estaba la persona: convierte si
-- después pasó de ese paso. Ver PLAN_PROSPECCION.md → «Follow-up».
-- ---------------------------------------------------------------------------
-- Commercial OS / Turnia: datos de configuración aditivos, sin tocar la cadencia ni los envíos.
create table if not exists sales_followup_commercial_stages (
  key text primary key check (key ~ '^etapa_[a-z0-9-]{8,60}$'),
  label text not null check (length(btrim(label)) between 2 and 80),
  technical_stage text not null check (technical_stage in (
    'sin-saludo','saludo-sin-demo','demo-sin-abrir','abrio-sin-conversar',
    'converso-sin-cuenta','cuenta-sin-actividad','activa-sin-pago')),
  entry_situation text not null check (entry_situation in (
    'sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios',
    'mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto')),
  created_at timestamptz not null default now(),
  unique (technical_stage,entry_situation)
);
alter table sales_followup_commercial_stages enable row level security;

create table if not exists sales_followup_state_catalog (
  key text not null check (key ~ '^custom_[a-z0-9_]{3,60}$'),
  commercial_stage text not null,
  label text not null check (length(btrim(label)) between 2 and 80),
  description text not null default '' check (length(description)<=800),
  examples text not null default '' check (length(examples)<=2000),
  source text not null default 'whatsapp' check (source in ('whatsapp','manual','product')),
  product_stage text check (product_stage is null or product_stage in (
    'sin-saludo','saludo-sin-demo','demo-sin-abrir','abrio-sin-conversar',
    'converso-sin-cuenta','cuenta-sin-actividad','activa-sin-pago')),
  maps_to text check (maps_to is null or maps_to in (
    'sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios',
    'mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto')),
  active boolean not null default false,
  removed_at timestamptz,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (commercial_stage,key),
  check ((source='product' and product_stage is not null and maps_to is null)
    or (source <> 'product' and product_stage is null)),
  check (not active or maps_to is not null or product_stage is not null)
);
create index if not exists sales_followup_state_catalog_active
  on sales_followup_state_catalog(commercial_stage)
  where active=true and removed_at is null;
alter table sales_followup_state_catalog enable row level security;

create table if not exists sales_followup_situation_overrides (
  commercial_stage text not null,
  key text not null check (key in (
    'sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios',
    'mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto')),
  label text not null check (length(btrim(label)) between 2 and 80),
  description text not null default '' check (length(description)<=800),
  examples text not null default '' check (length(examples)<=2000),
  removed boolean not null default false,
  enabled boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (commercial_stage,key)
);
alter table sales_followup_situation_overrides
  add column if not exists enabled boolean not null default true;
alter table sales_followup_situation_overrides enable row level security;

-- Restricciones opcionales. Nunca permiten adelantar un paso del motor nativo.
create table if not exists sales_followup_rule_controls (
  stage text primary key check (stage in (
    'sin-saludo','saludo-sin-demo','demo-sin-abrir','abrio-sin-conversar',
    'converso-sin-cuenta','cuenta-sin-actividad','activa-sin-pago')),
  name text not null default '' check (length(name)<=120),
  enabled boolean not null default true,
  situations text[] not null default '{}'::text[]
    check (situations <@ array['sin_respuesta','confirmo_numero','interesado',
      'neutro','pregunta_precios','mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo']::text[]),
  after_hours integer not null default 0 check (after_hours between 0 and 720),
  hours_from integer not null default 8 check (hours_from between 0 and 23),
  hours_to integer not null default 21 check (hours_to between 0 and 23),
  days integer[] not null default array[1,2,3,4,5,6]
    check (days <@ array[1,2,3,4,5,6] and cardinality(days)>0),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table sales_followup_rule_controls enable row level security;

create table if not exists sales_followup_versions (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('sin-saludo', 'saludo-sin-demo', 'demo-sin-abrir', 'abrio-sin-conversar', 'converso-sin-cuenta', 'cuenta-sin-actividad', 'activa-sin-pago')),
  version integer not null check (version > 0),
  channel text not null check (channel in ('whatsapp', 'tarea')),
  trigger_label text not null default '' check (length(trigger_label) <= 120),
  body text not null check (length(btrim(body)) between 1 and 1500),
  ctas text[] not null default '{}' check (ctas <@ array['whatsapp', 'demo', 'panel', 'copy']::text[]),
  status text not null default 'archived' check (status in ('active', 'test', 'archived')),
  created_at timestamptz not null default now(),
  status_at timestamptz not null default now(),
  unique (stage, version)
);
create unique index if not exists sales_followup_versions_one_active on sales_followup_versions (stage) where status = 'active';
create unique index if not exists sales_followup_versions_one_test on sales_followup_versions (stage) where status = 'test';
alter table sales_followup_versions enable row level security;

create or replace function sales_followup_version_frozen() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'FOLLOWUP_VERSION_FROZEN'; end if;
  if new.stage is distinct from old.stage or new.version is distinct from old.version or new.channel is distinct from old.channel
     or new.trigger_label is distinct from old.trigger_label or new.body is distinct from old.body or new.ctas is distinct from old.ctas
     or new.created_at is distinct from old.created_at then
    raise exception 'FOLLOWUP_VERSION_FROZEN';
  end if;
  return new;
end $$;
drop trigger if exists sales_followup_versions_frozen on sales_followup_versions;
create trigger sales_followup_versions_frozen before update or delete on sales_followup_versions
  for each row execute function sales_followup_version_frozen();

create table if not exists sales_followup_executions (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references sales_followup_versions(id) on delete restrict,
  stage text not null,
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  -- El paso del embudo al ejecutarla: -1 sin saludar, 0 saludado, 1 demo enviada, 2 la abrió,
  -- 3 conversó con Sofi, 4 cuenta creada, 5 cuenta activa, 6 cliente pago.
  from_step smallint not null check (from_step between -1 and 6),
  status text not null check (status in ('opened', 'sent', 'failed')),
  reason text check (reason is null or length(reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (version_id, outreach_id)
);
create index if not exists sales_followup_executions_outreach_idx on sales_followup_executions (outreach_id);
alter table sales_followup_executions enable row level security;

-- La V1 de cada etapa, activa: las tres primeras son los mensajes de fábrica de Prospección.
insert into sales_followup_versions (stage, version, channel, trigger_label, body, ctas, status) values
  ('sin-saludo', 1, 'whatsapp', 'Al importarlo', '¡Buenas! ¿Hablo con {saludo}?', '{whatsapp,copy}', 'active'),
  ('saludo-sin-demo', 1, 'whatsapp', 'Cuando responde el saludo',
   E'Hola {saludo}, ¿cómo estás? Soy Axel, de Turnia.\nTe armé una demo con tu consultorio: Sofi contesta el WhatsApp cuando estás atendiendo o fuera de horario, responde las consultas y da el turno.\nProbala en un minuto, como si fueras un paciente: {link}\nSi te interesa, te la muestro en 15 minutos. Y si no, avisame y no te escribo más.',
   '{whatsapp,demo,copy}', 'active'),
  ('demo-sin-abrir', 1, 'whatsapp', '2 días hábiles sin abrirla',
   E'Hola {saludo}, te escribo de nuevo por si quedó tapado entre mensajes.\nSe viene la temporada y con los turistas aumentan las consultas por WhatsApp a cualquier hora. Sofi las contesta al instante y deja el turno dado.\nLa demo con tu consultorio sigue acá: {link}\n¿Te la muestro esta semana? Son 15 minutos.',
   '{whatsapp,demo,copy}', 'active'),
  ('abrio-sin-conversar', 1, 'whatsapp', '1 día después de abrirla',
   E'Hola {saludo}, ¿llegaste a hablar con Sofi? Tocá «Probar la demo» y escribile como si fueras un paciente: en un minuto ves cómo da el turno.\n{link}',
   '{whatsapp,demo,copy}', 'active'),
  ('converso-sin-cuenta', 1, 'whatsapp', '1 día después de conversar',
   E'Hola {saludo}, ¿qué te pareció Sofi?\nSi te sirve, la dejamos andando con tus horarios y tus tratamientos. Te muestro cómo en 15 minutos, ¿te queda bien esta semana?',
   '{whatsapp,copy}', 'active'),
  ('cuenta-sin-actividad', 1, 'whatsapp', 'Esta semana sin pacientes',
   E'Hola {saludo}, tu panel de Turnia ya está listo: {panel}\nCargá tus horarios y conectá el WhatsApp del consultorio, y Sofi empieza a dar turnos. ¿Lo vemos juntos en 15 minutos?',
   '{whatsapp,panel,copy}', 'active'),
  ('activa-sin-pago', 1, 'whatsapp', 'Con la cuenta activa',
   E'Hola {saludo}, Sofi ya está dando turnos en tu consultorio. ¿Te paso cómo seguir con el plan para que no se corte?',
   '{whatsapp,copy}', 'active')
on conflict (stage, version) do nothing;

-- ---------------------------------------------------------------------------
-- Follow-up como en habita. (08/11): la cola que se opera desde Chapa Labs. Por persona: la
-- situación de la conversación (vale mientras siga en el mismo paso del embudo), la prioridad a
-- mano, la reprogramación y el responsable; las tomas de 10 minutos para que dos personas no le
-- escriban a la vez; y quién hizo cada cambio. Ver src/lib/sales/followup-queue.ts.
-- ---------------------------------------------------------------------------
alter table sales_followup_executions add column if not exists actor text check (actor is null or length(actor) <= 80);

create table if not exists sales_followup_state (
  outreach_id uuid primary key references sales_outreach(id) on delete cascade,
  situation text check (situation is null or situation in ('sin_respuesta', 'confirmo_numero', 'interesado', 'neutro', 'pregunta_precios', 'mas_adelante', 'derivo', 'rechazo', 'no_contactar', 'sin_whatsapp', 'numero_incorrecto')),
  situation_step smallint,
  situation_note text check (situation_note is null or length(situation_note) <= 2000),
  situation_at timestamptz,
  priority text check (priority is null or priority in ('alta', 'media', 'baja')),
  snooze_until timestamptz,
  snooze_reason text check (snooze_reason is null or length(snooze_reason) <= 300),
  owner text check (owner is null or length(owner) <= 80),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table sales_followup_state enable row level security;

create table if not exists sales_followup_claims (
  outreach_id uuid primary key references sales_outreach(id) on delete cascade,
  actor text not null check (length(actor) between 1 and 80),
  stage text not null,
  claimed_at timestamptz not null default now(),
  locked_until timestamptz not null
);
alter table sales_followup_claims enable row level security;

create table if not exists sales_followup_audit (
  id uuid primary key default gen_random_uuid(),
  outreach_id uuid references sales_outreach(id) on delete cascade,
  subject text not null check (subject in ('situation', 'priority', 'snooze', 'owner', 'reply')),
  new_value text check (new_value is null or length(new_value) <= 2300),
  actor text,
  created_at timestamptz not null default now()
);
create index if not exists sales_followup_audit_idx on sales_followup_audit (outreach_id, created_at desc);
alter table sales_followup_audit enable row level security;

-- ---------------------------------------------------------------------------
-- Lectura diaria de WhatsApp (08/11): una vez por día se leen los chats de las dos líneas de la
-- prospección (WAHA_PROSPECCION y WAHA_PROSPECCION_5483) y se anota, por persona y línea, qué se le
-- mandó y qué contestó. Una respuesta nueva pasa a «Respuestas para atender». Solo lee: no manda nada.
-- ---------------------------------------------------------------------------
create table if not exists sales_whatsapp_chats (
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  sender_phone text not null,
  chat_id text not null,
  sent int not null default 0,
  received int not null default 0,
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  replied_at timestamptz,
  last_received_at timestamptz,
  last_received_text text check (last_received_text is null or length(last_received_text) <= 2000),
  last_from_me boolean,
  synced_at timestamptz not null default now(),
  primary key (outreach_id, sender_phone)
);
alter table sales_whatsapp_chats enable row level security;

create table if not exists sales_whatsapp_syncs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text not null,
  report jsonb not null default '{}'::jsonb
);
create index if not exists sales_whatsapp_syncs_idx on sales_whatsapp_syncs (started_at desc);
alter table sales_whatsapp_syncs enable row level security;

-- ---------------------------------------------------------------------------
-- La secuencia de WhatsApp (09/11): entre el saludo y la demo va el Paso 2, el gancho que pide
-- permiso para pasar el link. Como el saludo, no es uno de los tres mensajes: queda en la historia
-- («permiso») y acá, cuándo salió. Todos los mensajes le hablan a la recepción del consultorio.
-- Ver PLAN_PROSPECCION.md → «La secuencia de WhatsApp».
-- ---------------------------------------------------------------------------
alter table sales_outreach add column if not exists permission_at timestamptz;

-- Follow-up: los textos de la secuencia, a la recepción. Cada uno entra una sola vez como la versión
-- siguiente de su etapa y queda activa (la que estaba y la que estaba a prueba se archivan); si después
-- se cambia desde el panel, no se vuelve a pisar.
do $$
declare
  r record;
  n integer;
begin
  for r in select * from (values
    ('sin-saludo', 'Paso 1 · al importarlo', 'Buenas! Hablo con la recepción de {destinatario}?', '{whatsapp,copy}'),
    ('saludo-sin-demo', 'Paso 2 · cuando responde el saludo',
     E'Qué tal! Soy Axel. Sé que en recepción viven a mil con el WhatsApp, así que les armé gratis una ayudante virtual cargada con los datos de {destinatario}.\n\nSirve para que conteste sola las preguntas repetidas de obras sociales, precios y horarios fuera de hora, así no llegan el lunes a la mañana con 100 mensajes atrasados.\n\nSeguro tiene algún error porque la armé rápido con la info que encontré en internet. ¿Te paso el link por acá y la probás 20 segundos como paciente a ver si le pifié en algo?',
     '{whatsapp,copy}'),
    ('demo-sin-abrir', 'Seguimiento 2 · a las 24 h del link', 'Buenas! ¿Cómo va? Che, te consulto rápido: ¿pudiste hacerle alguna pregunta difícil al link que te pasé ayer o mostrárselo a los doctores? Avisame si le pifié en alguna obra social así ya lo corrijo!', '{whatsapp,copy}'),
    ('abrio-sin-conversar', 'Seguimiento 2 · la abrió sin conversar', 'Buenas! ¿Cómo va? Che, te consulto rápido: ¿pudiste hacerle alguna pregunta difícil al link que te pasé ayer o mostrárselo a los doctores? Avisame si le pifié en alguna obra social así ya lo corrijo!', '{whatsapp,demo,copy}'),
    -- Después de conversar con Sofi falta llegar a los doctores: el Seguimiento 3, dos mensajes (el segundo, para reenviar).
    ('converso-sin-cuenta', 'Seguimiento 3 · para reenviar a los doctores',
     E'Buenas! Para no robarte más tiempo a vos en recepción, te dejo acá abajo un resumen cortito listo por si querés tocar "Reenviar" y pasárselo directo al WhatsApp de los doctores así lo evalúan ellos:\n---\nHola Doc! Nos armaron esta prueba gratis cargada con los datos del consultorio: {link} . Es una asistente de IA para el WhatsApp que responde dudas de pacientes y obras sociales 24/7 sin menús robóticos, agenda turnos y rellena sola los huecos de cancelaciones. Probala haciéndole una pregunta como paciente.',
     '{whatsapp,demo,copy}')
  ) as t(stage, trigger_label, body, ctas) loop
    if not exists (select 1 from sales_followup_versions v where v.stage = r.stage and v.trigger_label = r.trigger_label) then
      select coalesce(max(version), 0) + 1 into n from sales_followup_versions where stage = r.stage;
      update sales_followup_versions set status = 'archived', status_at = now() where stage = r.stage and status <> 'archived';
      insert into sales_followup_versions (stage, version, channel, trigger_label, body, ctas, status)
      values (r.stage, n, 'whatsapp', r.trigger_label, r.body, r.ctas::text[], 'active');
    end if;
  end loop;
end $$;


-- Expand existing CHECK constraints as well as CREATE TABLE IF NOT EXISTS.
-- These are canonical, non-terminal situations, available after first contact.
alter table sales_followup_commercial_stages
  drop constraint if exists sales_followup_commercial_stages_entry_situation_check;
alter table sales_followup_commercial_stages
  add constraint sales_followup_commercial_stages_entry_situation_check
  check (entry_situation in ('sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios','mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto'));
alter table sales_followup_state_catalog
  drop constraint if exists sales_followup_state_catalog_maps_to_check;
alter table sales_followup_state_catalog
  add constraint sales_followup_state_catalog_maps_to_check
  check (maps_to is null or maps_to in ('sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios','mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto'));
alter table sales_followup_situation_overrides
  drop constraint if exists sales_followup_situation_overrides_key_check;
alter table sales_followup_situation_overrides
  add constraint sales_followup_situation_overrides_key_check
  check (key in ('sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios','mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto'));
alter table sales_followup_rule_controls
  drop constraint if exists sales_followup_rule_controls_situations_check;
alter table sales_followup_rule_controls
  add constraint sales_followup_rule_controls_situations_check
  check (situations <@ array[
    'sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios','mas_adelante',
    'recontactar_vacaciones','recontactar_mas_adelante','derivo']::text[]);
alter table sales_followup_state
  drop constraint if exists sales_followup_state_situation_check;
alter table sales_followup_state
  add constraint sales_followup_state_situation_check
  check (situation is null or situation in ('sin_respuesta','confirmo_numero','interesado','neutro','pregunta_precios','mas_adelante','recontactar_vacaciones','recontactar_mas_adelante','derivo','rechazo','no_contactar','sin_whatsapp','numero_incorrecto'));

-- ---------------------------------------------------------------------------
-- Resultados en Chapa Labs: la foto diaria de la cola y quién ejecutó (como habita., amoblaia
-- 202612110001). Qué acciones estuvieron pendientes cada día (hora de Buenos Aires), guardado al
-- calcular la cola para Chapa; y si cada envío lo hizo una persona o un bot (hoy todo es humano).
-- Ver src/lib/sales/followup-results.ts.
-- ---------------------------------------------------------------------------
create table if not exists sales_followup_queue_days (
  day date not null,
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  stage text not null,
  state text not null check (state in ('lista', 'bloqueada', 'programada')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (day, outreach_id, stage)
);
create index if not exists sales_followup_queue_days_day_idx on sales_followup_queue_days (day);
alter table sales_followup_queue_days enable row level security;
alter table sales_followup_executions add column if not exists executed_by text not null default 'humano';
alter table sales_followup_executions drop constraint if exists sales_followup_executions_executed_by_check;
alter table sales_followup_executions add constraint sales_followup_executions_executed_by_check check (executed_by in ('humano', 'bot'));

-- ---------------------------------------------------------------------------
-- Avisos al consultorio por WhatsApp (14/11): cuando Sofi da, mueve o cancela un turno, les llega
-- el detalle (prestación, motivo, paciente) a los celulares que el consultorio carga en
-- Configuración. Cola con reintentos: ver src/lib/clinic-notices.ts.
-- ---------------------------------------------------------------------------
create table if not exists clinic_notice_phones (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  -- Normalizado como los pacientes (5491155550000).
  phone text not null,
  name text not null,
  events text[] not null default array['nuevo', 'movido', 'cancelado']::text[],
  created_at timestamptz not null default now(),
  unique (clinic_id, phone)
);
alter table clinic_notice_phones drop constraint if exists clinic_notice_phones_events_check;
alter table clinic_notice_phones add constraint clinic_notice_phones_events_check
  check (events <@ array['nuevo', 'movido', 'cancelado']::text[]);
alter table clinic_notice_phones enable row level security;
-- Aviso al instante (17/12/2026): con un número, ese celular recibe enseguida los turnos que empiezan
-- dentro de esas horas, aunque Smile Connect todavía no los haya confirmado. Los demás avisos le siguen
-- llegando como siempre. Null: sin aviso al instante. Guerra–Mininni (el Dr. y recepción) lo quiere para las
-- próximas 72 horas: se prende una vez para los celulares que ya tenía cargados.
alter table clinic_notice_phones add column if not exists within_hours integer check (within_hours between 1 and 720);
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-12-17-guerra-mininni-aviso-72h') then
    update clinic_notice_phones set within_hours = 72
    where clinic_id = '67c3954a-8df8-46c2-a604-f818832bee36' and within_hours is null;
    insert into data_migrations (name) values ('2026-12-17-guerra-mininni-aviso-72h');
  end if;
end $$;

create table if not exists clinic_notices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  phone text not null,
  kind text not null,
  appointment_id uuid references appointments(id) on delete set null,
  body text not null,
  status text not null default 'pendiente',
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
-- Aviso que salió antes de que Smile Connect confirmara el turno: cuando confirma, no se repite.
alter table clinic_notices add column if not exists awaiting_smile boolean not null default false;
alter table clinic_notices drop constraint if exists clinic_notices_kind_check;
alter table clinic_notices add constraint clinic_notices_kind_check check (kind in ('nuevo', 'movido', 'cancelado', 'prueba', 'smile', 'smile_paciente', 'smile_confirmado', 'smile_cancelado'));
alter table clinic_notices add column if not exists attempted_at timestamptz;
alter table clinic_notices drop constraint if exists clinic_notices_status_check;
alter table clinic_notices add constraint clinic_notices_status_check check (status in ('pendiente', 'enviando', 'enviado', 'error', 'vencido', 'en_chat'));
create index if not exists clinic_notices_pending_idx on clinic_notices (created_at) where status in ('pendiente', 'error');
create index if not exists clinic_notices_clinic_idx on clinic_notices (clinic_id, created_at desc);
alter table clinic_notices enable row level security;

-- ---------------------------------------------------------------------------
-- Smile Connect por API (14/11, sin activar): la clave de la API pública de Smile Connect por
-- clínica (cifrada), lo que sincroniza y lo que escribe. Modos: apagada (no hace nada), lectura
-- (trae la agenda y Sofi mira la disponibilidad en vivo), sombra (además anota qué escribiría, sin
-- escribir), crear (escribe solo los turnos nuevos) y completa (crea, mueve y cancela). La escritura
-- real necesita además SMILE_CONNECT_WRITES=on en el servidor. Ver src/lib/smile-connect-link.ts.
-- ---------------------------------------------------------------------------
alter table smile_connect_connections add column if not exists api_key_encrypted text;
alter table smile_connect_connections add column if not exists api_key_hint text;
alter table smile_connect_connections add column if not exists api_clinic_id integer;
alter table smile_connect_connections add column if not exists api_clinic_name text;
alter table smile_connect_connections add column if not exists api_mode text not null default 'apagada';
alter table smile_connect_connections drop constraint if exists smile_connect_connections_api_mode_check;
alter table smile_connect_connections add constraint smile_connect_connections_api_mode_check
  check (api_mode in ('apagada', 'lectura', 'sombra', 'crear', 'completa'));
alter table smile_connect_connections add column if not exists api_error text;
alter table smile_connect_connections add column if not exists api_error_at timestamptz;
alter table smile_connect_connections add column if not exists api_checked_at timestamptz;
alter table smile_connect_connections add column if not exists api_near_pull_at timestamptz;
alter table smile_connect_connections add column if not exists api_near_count integer;
alter table smile_connect_connections add column if not exists api_wide_pull_at timestamptz;
alter table smile_connect_connections add column if not exists api_backup_at timestamptz;
alter table smile_connect_connections add column if not exists api_reads_day date;
alter table smile_connect_connections add column if not exists api_reads integer not null default 0;
alter table smile_connect_connections add column if not exists api_supports_notes boolean not null default false;
alter table smile_connect_connections add column if not exists api_writes_paused text;
alter table smile_connect_connections add column if not exists api_retry_at timestamptz;

alter table professionals add column if not exists smile_professional_id integer;
alter table professionals add column if not exists smile_box_id integer;

-- Estado de cada turno en Smile Connect (lo que hay que escribir allá) y, al moverlo, el turno nuevo.
alter table appointments add column if not exists smile_sync text;
alter table appointments add column if not exists smile_deferred boolean not null default false;
alter table appointments add column if not exists smile_reply_phone text;
alter table appointments add column if not exists smile_management jsonb;
-- La ficha de salud cambió después de crear el turno: hay que sumarla a la nota en Smile Connect.
alter table appointments add column if not exists smile_notes_refresh boolean not null default false;
alter table clinics add column if not exists collect_visit_reason boolean not null default false;
alter table appointments add column if not exists consultation_reason text;
alter table appointments add column if not exists consultation_categories text[] not null default '{}';
alter table appointments add column if not exists patient_first_visit boolean;
alter table waitlist add column if not exists consultation_reason text;
alter table waitlist add column if not exists consultation_categories text[] not null default '{}';
alter table waitlist add column if not exists patient_first_visit boolean;
-- Nota omitida al recuperar un alta básica: se completa aparte, sin reintentar la reserva.
alter table appointments add column if not exists smile_booking_notes text;
alter table appointments add column if not exists smile_booking_notes_pending boolean not null default false;
alter table appointments add column if not exists smile_booking_notes_attempts integer not null default 0;
alter table appointments add column if not exists smile_booking_notes_retry_at timestamptz;
alter table appointments add column if not exists smile_booking_notes_error text;
create index if not exists appointments_smile_booking_notes_idx on appointments (clinic_id) where smile_booking_notes_pending;
create index if not exists appointments_consultation_categories_idx on appointments using gin (consultation_categories);
create index if not exists appointments_smile_notes_refresh_idx on appointments (clinic_id) where smile_notes_refresh;
alter table appointments drop constraint if exists appointments_smile_sync_check;
alter table appointments add constraint appointments_smile_sync_check
  check (smile_sync is null or smile_sync in ('pendiente', 'ok', 'error', 'revisar'));
alter table appointments add column if not exists smile_error text;
alter table appointments add column if not exists smile_attempts integer not null default 0;
-- Espera por pedido: un error pasajero no consume tres intentos seguidos ni frena a toda la clínica.
alter table appointments add column if not exists smile_retry_at timestamptz;
alter table appointments add column if not exists replaced_by uuid references appointments(id) on delete set null;
create index if not exists appointments_smile_pending_idx on appointments (clinic_id) where smile_sync in ('pendiente', 'error');

-- Lista de espera para mover una reserva existente, sin habilitar altas del tipo importado.
alter table waitlist add column if not exists appointment_id uuid references appointments(id) on delete cascade;
create index if not exists waitlist_appointment_idx on waitlist (appointment_id) where appointment_id is not null;

-- Estado real de las líneas propias y transiciones; no contiene claves ni mensajes de pacientes.
create table if not exists waha_connection_health (
  connection_id text primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  status text not null,
  checked_at timestamptz not null default now(),
  last_working_at timestamptz,
  failure_at timestamptz,
  error text,
  alerted_at timestamptz
);
create table if not exists waha_health_events (
  id uuid primary key default gen_random_uuid(),
  connection_id text not null,
  clinic_id uuid not null references clinics(id) on delete cascade,
  status text not null,
  reason text,
  created_at timestamptz not null default now()
);
alter table waha_connection_health enable row level security;
alter table waha_health_events enable row level security;

-- Lo libre de cada día según Smile Connect (incluye bloqueos y feriados), unos minutos.
create table if not exists smile_connect_availability (
  clinic_id uuid not null references clinics(id) on delete cascade,
  day date not null,
  slots jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (clinic_id, day)
);
alter table smile_connect_availability enable row level security;

-- Registro de cada cambio que Turnia hace (o haría, en modo sombra) en Smile Connect, con cómo
-- estaba antes: si algo sale mal, se puede deshacer a mano.
create table if not exists smile_connect_changes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete set null,
  action text not null,
  status text not null,
  request jsonb,
  before jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now()
);
alter table smile_connect_changes drop constraint if exists smile_connect_changes_action_check;
-- Con la lista completa (también la de más abajo): el esquema corre entero en cada deploy y este check se
-- vuelve a validar. Con la lista vieja, los registros «confirmar» de producción cortaban el deploy (10/12/2026).
alter table smile_connect_changes add constraint smile_connect_changes_action_check
  check (action in ('crear_paciente', 'crear', 'mover', 'cancelar', 'notas', 'confirmar', 'editar_paciente'));
alter table smile_connect_changes drop constraint if exists smile_connect_changes_status_check;
alter table smile_connect_changes add constraint smile_connect_changes_status_check
  check (status in ('hecho', 'sombra', 'error', 'revisar'));
create index if not exists smile_connect_changes_clinic_idx on smile_connect_changes (clinic_id, created_at desc);
alter table smile_connect_changes enable row level security;

-- Copia diaria de lo que da la API (pacientes y turnos), por si Smile Connect pierde algo. Se
-- guardan las últimas 14.
create table if not exists smile_connect_backups (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  taken_at timestamptz not null default now(),
  patients jsonb not null,
  appointments jsonb not null,
  window_from timestamptz not null,
  window_to timestamptz not null
);
create index if not exists smile_connect_backups_clinic_idx on smile_connect_backups (clinic_id, taken_at desc);
alter table smile_connect_backups enable row level security;

-- Todo alta o cambio de un turno que hace Turnia (Sofi, el panel) queda pendiente de escribir en
-- Smile Connect, si la clínica lo escribe. Lo que trae o escribe la propia sincronización no
-- (marca la transacción con turnia.smile_quiet), así no hay ida y vuelta.
create or replace function turnia_smile_mark() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('turnia.smile_quiet', true), '') = 'on' then
    return new;
  end if;
  if not exists (
    select 1 from smile_connect_connections c
    where c.clinic_id = new.clinic_id and c.api_key_encrypted is not null and c.api_mode in ('sombra', 'crear', 'completa')
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.external_id is null and new.source <> 'smile_connect' and new.status in ('confirmado', 'pendiente') and new.ends_at > now() then
      new.smile_sync := 'pendiente';
      new.smile_attempts := 0;
      new.smile_retry_at := null;
      new.smile_error := null;
    end if;
  elsif (new.status is distinct from old.status or new.starts_at is distinct from old.starts_at
         or new.ends_at is distinct from old.ends_at or new.professional_id is distinct from old.professional_id)
        and (new.external_id like 'sc:%' or new.smile_sync is not null) then
    new.smile_sync := 'pendiente';
    new.smile_attempts := 0;
    new.smile_retry_at := null;
    new.smile_error := null;
  end if;
  return new;
end $$;
drop trigger if exists appointments_smile_mark on appointments;
create trigger appointments_smile_mark before insert or update on appointments
  for each row execute function turnia_smile_mark();

-- ---------------------------------------------------------------------------
-- Resumen diario de Sofi para el equipo (16/11/2026). El consultorio carga en su sistema (Smile
-- Connect en Guerra–Mininni) los turnos que da Sofi, y su sistema no recibe notas ni prestación por
-- API: a las 10, Sofi le manda por WhatsApp a los celulares del equipo lo que dio, movió y canceló
-- desde el último resumen, con los datos para copiar. Ver src/lib/daily-summary.ts.
-- ---------------------------------------------------------------------------
-- Al reprogramar, el turno viejo apunta al nuevo (para decir «antes → ahora»). La misma columna que
-- usa la escritura en Smile Connect por API (PR #191).
alter table appointments add column if not exists replaced_by uuid references appointments(id) on delete set null;
create index if not exists appointments_replaced_by_idx on appointments (replaced_by) where replaced_by is not null;
-- Por dónde se canceló (whatsapp, telefono, web, panel…): el resumen cuenta solo lo que hizo Sofi.
alter table appointments add column if not exists cancelled_via text;
-- Quién del equipo lo recibe (todos, salvo que se apague en Configuración).
alter table clinic_staff_phones add column if not exists daily_summary boolean not null default true;
create table if not exists clinic_daily_summaries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  -- Día (hora de la clínica) del resumen automático; null si se mandó a mano desde el panel.
  day date,
  window_from timestamptz not null,
  window_to timestamptz not null,
  sent_at timestamptz not null default now(),
  recipients integer not null default 0,
  counts jsonb not null default '{}'::jsonb
);
create unique index if not exists clinic_daily_summaries_day_idx on clinic_daily_summaries (clinic_id, day) where day is not null;
create index if not exists clinic_daily_summaries_clinic_idx on clinic_daily_summaries (clinic_id, sent_at desc);
alter table clinic_daily_summaries enable row level security;

-- ---------------------------------------------------------------------------
-- Pausar a Sofi en un chat (17/11/2026): el equipo toma la conversación desde su WhatsApp y Sofi no
-- contesta a ese número por un rato. Usa la misma tabla que los silencios por bot o vendedor.
-- ---------------------------------------------------------------------------
alter table chat_mutes drop constraint if exists chat_mutes_reason_check;
alter table chat_mutes add constraint chat_mutes_reason_check check (reason in ('bot', 'vendedor', 'exceso', 'equipo'));

-- Pausa automática (18/11/2026): si el equipo le contesta a un paciente desde el WhatsApp del consultorio,
-- Sofi deja de contestarle unas horas. Necesita que WAHA avise los mensajes propios (`message.any`).
-- Apagada por defecto; cada clínica la prende en Configuración → Equipo por WhatsApp.
alter table clinics add column if not exists auto_pause_on_staff_reply boolean not null default false;

-- Smile Connect por API: confirmación diferida (18/11/2026). El pedido de Sofi queda guardado y se confirma
-- por WhatsApp después de verificarlo en Smile Connect; mover y cancelar también se verifican allá. Empezó
-- en Guerra–Mininni y es el flujo de toda clínica nueva. Con false, Sofi confirma dentro de la reserva.
alter table smile_connect_connections add column if not exists api_deferred boolean not null default true;

-- ---------------------------------------------------------------------------
-- Opciones por clínica que antes estaban atadas a Guerra–Mininni en el código (18/11/2026), para poder
-- ofrecerlas a otras clínicas desde Configuración. Guerra–Mininni queda igual (migración de una vez).
-- ---------------------------------------------------------------------------
-- Gestionar un turno desde otro número: con esto, Sofi verifica identidad (DNI, nombre y, si hace falta,
-- nacimiento) y da un permiso temporal solo para esa charla, sin unir ese celular a la ficha.
alter table clinics add column if not exists verify_appointment_access boolean not null default false;
-- Hasta qué día de la semana sale el resumen de las 10 (1 = lunes … 6 = sábado). Siempre desde el lunes.
alter table clinics add column if not exists summary_last_weekday smallint not null default 5;
alter table clinics drop constraint if exists clinics_summary_last_weekday_check;
alter table clinics add constraint clinics_summary_last_weekday_check check (summary_last_weekday between 1 and 6);
-- Ficha de salud para completar por WhatsApp e imprimir: { monogram, professionals: [{ name, lines[] }] }.
-- Vacía: la clínica no la usa.
alter table clinics add column if not exists health_form jsonb;
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-opciones-guerra-mininni') then
    update clinics set
      verify_appointment_access = true,
      summary_last_weekday = 4,
      health_form = coalesce(health_form, '{"monogram":"CG","professionals":[{"name":"DR. CLAUDIO M. GUERRA","lines":["ODONTOLOGO","M. N. 13816","Especialista en Prótesis (M.S.P.)"]},{"name":"DR. MARIANO MININNI","lines":["ODONTOLOGO","M. N. 34543"]}]}'::jsonb)
    where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-11-18-opciones-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Primer turno del día (18/11/2026): Sofi no lo da si lo piden desde esta hora del último día de atención
-- anterior (0: todo ese día) o el mismo día, para que nadie se encuentre a la mañana con un turno que no
-- vio. Null: sin regla. El consultorio lo da igual desde el panel. Lo pidió Guerra–Mininni («no podés dar
-- el primer turno del día siguiente»): queda prendido ahí para todo el día anterior.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists first_slot_cutoff_hour smallint check (first_slot_cutoff_hour between 0 and 23);
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-primer-turno-guerra-mininni') then
    update clinics set first_slot_cutoff_hour = 0 where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-11-18-primer-turno-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Turnos para el mismo día (17/12/2026): con false, Sofi no ofrece, reserva ni mueve turnos para hoy; le pasa
-- al paciente el teléfono de recepción. El consultorio los da igual desde el panel. Lo pidió Guerra–Mininni
-- después de que Smile Connect tardara en mostrar un turno dado para las 17 del mismo día.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists agent_same_day boolean not null default true;
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-12-17-guerra-mininni-sin-mismo-dia') then
    update clinics set agent_same_day = false where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-12-17-guerra-mininni-sin-mismo-dia');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Feedback de Guerra–Mininni sobre una charla real de Sofi (18/11/2026). Cambia solo estas frases de sus
-- instrucciones (si ya no están, no hace nada) y una sola vez: si después las editan desde el panel, el
-- deploy no las pisa. Que no explique a quién se le da cada turno ni nombre a la Dra. Coldeira si el
-- paciente no la pidió, que diga «mantenimiento periodontal» y no «limpieza», que por WhatsApp pida los
-- datos juntos y que una molestia no la trate como urgencia.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-feedback-sofi-guerra-mininni') then
    update clinics set
      agent_context = replace(replace(replace(replace(replace(replace(agent_context,
        'Solo con la Dra. Coldeira si la solicita explícitamente para su primera consulta. Explicá la diferencia antes de ofrecer un horario.',
        'Solo con la Dra. Coldeira si el paciente la pide por su nombre para su primera consulta. Si no la nombró, no menciones a la Dra. Coldeira ni el mantenimiento periodontal y no le expliques esta regla.'),
        'preguntá una vez si también quiere mantenimiento periodontal (limpieza), salvo',
        'preguntá una vez si también quiere mantenimiento periodontal, salvo'),
        'El mantenimiento periodontal (limpieza) lo hace la Dra.',
        'El mantenimiento periodontal lo hace la Dra.'),
        'No sustituyas una limpieza por un control',
        'No sustituyas el mantenimiento periodontal por un control'),
        'Pedí de a uno o dos datos y aprovechá lo que ya escribió o dijo.',
        'Por WhatsApp pedí en un solo mensaje todos los datos que falten (por teléfono, de a uno o dos) y aprovechá lo que ya escribió o dijo.'),
        'Si habla de un caso urgente o de dolor, atendé ese pedido antes de volver a las preguntas administrativas y seguí el protocolo de urgencias.',
        'Si cuenta una urgencia (dolor fuerte que no se calma, la cara o la encía hinchada, un golpe), atendé ese pedido antes de volver a las preguntas administrativas y seguí el protocolo de urgencias. Una molestia o sensibilidad no es una urgencia: no le preguntes por síntomas que no mencionó.')
        || E'\n- Al paciente nombrale siempre «mantenimiento periodontal», sin «(limpieza)»: nunca escribas la palabra «limpieza», tampoco entre paréntesis ni al confirmar, aunque figure en el catálogo. Si el paciente dice «limpieza», es el mantenimiento periodontal.',
      context_revision = context_revision + 1,
      updated_at = now()
    where id = '67c3954a-8df8-46c2-a604-f818832bee36' and agent_context is not null;
    insert into data_migrations (name) values ('2026-11-18-feedback-sofi-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Radiografías en Guerra–Mininni (18/11/2026): en una charla real Sofi preguntó por las radiografías al
-- final de otro mensaje, con el turno pendiente, y agregó «si no las tiene, no pasa nada». Cambia solo esa
-- frase de sus instrucciones (si ya no está, no hace nada) y una sola vez.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-radiografias-guerra-mininni') then
    update clinics set
      agent_context = replace(agent_context,
        '- Una vez confirmado, si es primera consulta o el paciente refiere una molestia, preguntá brevemente si tiene radiografías actuales (de menos de un año). Si no las tiene, decí «Le conviene traer las radiografías para que el doctor pueda verlas en la primera consulta y evitar otra visita solo para traer los estudios. Si no llega a hacerlas, su turno sigue confirmado». No lo menciones en un control o mantenimiento de rutina sin molestias, salvo que el paciente pregunte.',
        '- Después de reservar (también si el turno quedó pendiente de confirmación), si es primera consulta o el paciente refiere una molestia, preguntá si tiene radiografías actuales (de menos de un año). Va al final de ese mensaje, en un párrafo aparte que empiece con «*Radiografías:*», sin mezclarla con otros temas. Si las tiene, pedile que las traiga a la consulta. Si no las tiene, decí tal cual «Le conviene traer las radiografías para que el doctor pueda verlas en la primera consulta y evitar otra visita solo para traer los estudios. Si no llega a hacerlas, su turno sigue confirmado» (si el turno quedó pendiente, en lugar de «su turno sigue confirmado» decí «igual puede venir a la consulta») y ofrecele la lista de centros radiológicos que recomendamos. Nunca digas que no hace falta ni que «no pasa nada». No lo menciones en un control o mantenimiento de rutina sin molestias, salvo que el paciente pregunte.'),
      context_revision = context_revision + 1,
      updated_at = now()
    where id = '67c3954a-8df8-46c2-a604-f818832bee36' and agent_context like '%preguntá brevemente si tiene radiografías actuales%';
    insert into data_migrations (name) values ('2026-11-18-radiografias-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Guerra–Mininni es cliente (18/11/2026): su ficha deja de ser una demo conservada. Así Sofi le avisa a la
-- lista de espera cuando se libera un turno, la respuesta de recepción a un pedido le llega al paciente,
-- vuelve a escribirle a quien no contestó los horarios (pedido del Dr. Mininni) y no se la puede borrar
-- desde Clínicas. Las campañas siguen saliendo solo si alguien las manda. El WhatsApp general de Turnia no
-- la toma nunca: tiene su propia línea (channel.ts, whatsappClinic). Una sola vez.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-guerra-mininni-cliente') then
    update clinics set is_demo = false, retained_at = coalesce(retained_at, now()), updated_at = now()
    where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-11-18-guerra-mininni-cliente');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Smile Connect es la fuente de la verdad (18/11/2026). El consultorio trabaja solo en Smile Connect y no
-- entra al panel de Turnia: lo que cambia allá tiene que llegar solo.
--   * api_hours_*: el horario semanal de cada profesional se copia de Smile Connect a sus horarios de Turnia.
--   * api_events_ok: si la clave tiene el permiso events:read, los bloqueos de agenda llegan por la API
--     (null: todavía no se probó; false: la clave no lo tiene y se vuelve a probar una vez por día).
--   * api_mirror_at: la copia diaria se aplica también a Turnia (asistencia o cancelaciones cargadas
--     tarde, turnos de 61 a 120 días y cambios en los datos de los pacientes).
--   * patient_external_ids.smile_data: lo último que se vio de cada paciente en Smile Connect, para pasar a
--     Turnia solo lo que cambió allá (y no pisar lo que Sofi sabe de un paciente con datos viejos de Smile).
-- ---------------------------------------------------------------------------
alter table smile_connect_connections add column if not exists api_hours_at timestamptz;
alter table smile_connect_connections add column if not exists api_hours_note text;
alter table smile_connect_connections add column if not exists api_events_ok boolean;
alter table smile_connect_connections add column if not exists api_events_checked_at timestamptz;
-- Distinguir permiso rechazado (403) de ruta aún no disponible (404). El próximo pase vuelve a probar
-- los rechazos históricos que no guardaban el código, sin cambiar la clave de la clínica.
alter table smile_connect_connections add column if not exists api_events_status integer;
alter table smile_connect_connections add column if not exists api_mirror_at timestamptz;
alter table smile_connect_connections add column if not exists api_mirror_summary jsonb;
alter table patient_external_ids add column if not exists smile_data jsonb;

-- Copia diaria (18/11/2026): la lista completa de pacientes es lo que más gasta del cupo diario de la API.
-- Todos los días se leen solo los pacientes nuevos (la API pagina por id) y la lista completa, dos veces por
-- semana. Las copias anteriores son todas completas.
alter table smile_connect_backups add column if not exists patients_full boolean not null default true;
alter table smile_connect_connections add column if not exists api_patients_full_at timestamptz;
alter table smile_connect_connections add column if not exists api_patients_last_id bigint;

-- Historial de cada corrida de Smile Connect por API (18/11/2026), para diagnosticar: qué corrió, cuánto
-- tardó, cuántas lecturas del cupo gastó y cómo terminó. Se borra a los 30 días.
create table if not exists smile_connect_runs (
  id bigserial primary key,
  clinic_id uuid not null references clinics(id) on delete cascade,
  kind text not null,
  started_at timestamptz not null default now(),
  duration_ms integer not null default 0,
  reads integer not null default 0,
  ok boolean not null,
  summary jsonb,
  error text
);
create index if not exists smile_connect_runs_clinic_idx on smile_connect_runs (clinic_id, started_at desc);
alter table smile_connect_runs enable row level security;
-- Cuándo se cargó la clave actual: se recomienda renovarla cada 6 meses (aviso a Axel).
alter table smile_connect_connections add column if not exists api_key_saved_at timestamptz;
update smile_connect_connections set api_key_saved_at = coalesce(api_key_saved_at, api_checked_at, created_at)
  where api_key_encrypted is not null and api_key_saved_at is null;

-- Sincronización por cambios (18/11/2026), lista para cuando Smile Connect sume `updated_since` a los
-- listados de turnos y pacientes (se le pidió). Turnia lo detecta solo en el OpenAPI. Con eso trae cada
-- 10 minutos solo lo que cambió y las ventanas pasan a ser una conciliación cada 3 horas.
alter table smile_connect_connections add column if not exists api_supports_delta boolean not null default false;
-- Prestaciones de Smile Connect, para mandar la del turno cuando se llama igual que la de Turnia.
alter table smile_connect_connections add column if not exists api_services jsonb;
alter table smile_connect_connections add column if not exists api_delta_at timestamptz;

-- ---------------------------------------------------------------------------
-- Guerra–Mininni pasa a «Crear, mover y cancelar» (pedido de Axel, 18/11/2026): Sofi también mueve y cancela
-- en Smile Connect, verificando cada cambio allá antes de confirmárselo al paciente. Las visitas combinadas
-- y los turnos con dos profesionales siguen yendo a recepción. Solo si estaba en «Crear turnos»; una vez.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-18-smile-completa-guerra-mininni') then
    update smile_connect_connections set api_mode = 'completa', updated_at = now()
    where clinic_id = '67c3954a-8df8-46c2-a604-f818832bee36' and api_mode = 'crear' and api_key_encrypted is not null;
    insert into data_migrations (name) values ('2026-11-18-smile-completa-guerra-mininni');
  end if;
end $$;

-- Días para turnos de Sofi: política independiente de los horarios sincronizados (19/11/2026).
-- Null conserva todos los días de la agenda. El equipo sigue pudiendo operar los demás días.
alter table clinics add column if not exists booking_weekdays smallint[]
  check (booking_weekdays <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(booking_weekdays) > 0 and array_position(booking_weekdays, null) is null);

-- ---------------------------------------------------------------------------
-- Turnia Activa · PR 1 (24/11/2026): campañas automáticas por clínica, apagadas por defecto.
-- `auto_campaigns` lista los tipos que la tarea programada puede mandar solos en esa clínica.
-- Vacío = ninguna (el 18/11 Axel pidió no mandar mensajes nuevos a pacientes): solo el
-- administrador las prende desde Panel → Campañas, cuando valide canal, destinatarios y baja.
-- `campaigns.automatic` separa lo que corre solo de los borradores del equipo: una automática
-- retoma su campaña abierta (los que quedaron afuera del tope de 50 van primero) y nunca toma
-- un borrador que alguien está revisando.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists auto_campaigns text[] not null default '{}';
alter table clinics drop constraint if exists clinics_auto_campaigns_check;
alter table clinics add constraint clinics_auto_campaigns_check
  check (auto_campaigns <@ array['recall', 'reactivacion', 'recordatorio', 'no_show', 'encuesta']::text[]);
alter table campaigns add column if not exists automatic boolean not null default false;
-- Las automáticas de antes se reconocen por su nombre («… · automática 3 nov»).
update campaigns set automatic = true where not automatic and name like '% · automática %';
create index if not exists campaigns_open_automatic_idx on campaigns (clinic_id, type) where automatic and status = 'enviando';

-- ---------------------------------------------------------------------------
-- Turnia Activa · PR 2 (24/11/2026): secuencias. Primer mensaje y seguimientos a los N días sin
-- respuesta, con un máximo de mensajes por paciente. Corren en la tarea de cada 10 minutos, de lunes
-- a viernes de 9 a 20 y con un tope de 60 mensajes por día y por línea de WhatsApp (WAHA).
-- Apagadas por defecto: `clinics.sequences_enabled` lo prende solo el administrador.
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists sequences_enabled boolean not null default false;
alter table campaigns add column if not exists max_messages smallint not null default 2;
alter table campaigns drop constraint if exists campaigns_max_messages_check;
alter table campaigns add constraint campaigns_max_messages_check check (max_messages between 1 and 3);

-- Pasos después del primer mensaje (el primero es el de la campaña). position 2 = primer seguimiento.
create table if not exists campaign_steps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  position smallint not null check (position between 2 and 3),
  delay_days smallint not null default 5 check (delay_days between 1 and 30),
  -- Texto propio con {nombre} y {detalle}; null = el seguimiento sugerido.
  message text,
  created_at timestamptz not null default now(),
  unique (campaign_id, position)
);
alter table campaign_steps enable row level security;

-- Por paciente: cuántos mensajes recibió, cuándo el último y cuándo toca el próximo paso.
alter table campaign_recipients add column if not exists messages_sent smallint not null default 0;
alter table campaign_recipients add column if not exists last_message_at timestamptz;
alter table campaign_recipients add column if not exists next_step_at timestamptz;
-- Por qué se cortó la secuencia («Respondió», «Sacó turno», «Pidió la baja»…).
alter table campaign_recipients add column if not exists sequence_stopped text;
create index if not exists campaign_recipients_next_step_idx on campaign_recipients (next_step_at) where next_step_at is not null;
update campaign_recipients set messages_sent = 1, last_message_at = sent_at
  where messages_sent = 0 and sent_at is not null and status in ('enviado', 'respondio', 'agendo');

-- Cada mensaje de campaña que sale, para el tope diario por línea. line = id de la línea WAHA
-- (la propia de la clínica o «general»); manual = lo mandó el equipo desde el WhatsApp de la clínica.
create table if not exists campaign_messages (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  campaign_id uuid references campaigns(id) on delete set null,
  recipient_id uuid references campaign_recipients(id) on delete set null,
  step smallint not null default 1,
  line text not null,
  manual boolean not null default false,
  sent_at timestamptz not null default now()
);
create index if not exists campaign_messages_line_idx on campaign_messages (line, sent_at desc);
alter table campaign_messages enable row level security;

-- ---------------------------------------------------------------------------
-- Turnia Activa · PR 3 (24/11/2026): pantalla de Campañas.
-- Cada campaña elige si la secuencia se corta cuando el paciente responde o saca turno (la baja corta
-- siempre). `external_reminders` dice quién manda los recordatorios de turno cuando no es Turnia, para
-- mostrarlo y para que la automática de recordatorios no mande uno repetido.
-- ---------------------------------------------------------------------------
alter table campaigns add column if not exists stop_on_reply boolean not null default true;
alter table campaigns add column if not exists stop_on_booking boolean not null default true;
alter table clinics add column if not exists external_reminders text;
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-24-recordatorios-smile-guerra-mininni') then
    update clinics set external_reminders = 'Smile Connect'
    where id = '67c3954a-8df8-46c2-a604-f818832bee36' and external_reminders is null;
    insert into data_migrations (name) values ('2026-11-24-recordatorios-smile-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Turnia Activa · PR 4 (24/11/2026): audiencias propias. Reglas que se leen como frase («no vienen
-- hace más de 9 meses, se atendieron de ortodoncia, con cualquier profesional») guardadas por clínica.
-- Una campaña de audiencia propia (type = 'audiencia') guarda las reglas con las que se creó.
-- ---------------------------------------------------------------------------
create table if not exists saved_audiences (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  name text not null,
  rules jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_audiences_clinic_idx on saved_audiences (clinic_id, created_at desc);
alter table saved_audiences enable row level security;
alter table campaigns add column if not exists audience_id uuid references saved_audiences(id) on delete set null;
alter table campaigns add column if not exists audience_rules jsonb;

-- ---------------------------------------------------------------------------
-- Turnia Activa · PR 5 (24/11/2026): revisar lote. El mismo lote sale con Sofi o desde el WhatsApp de
-- la clínica, de a uno. Lo que el paciente contesta en el WhatsApp de la clínica no llega a Sofi: el
-- equipo lo marca (`outcome`) para que cuente en los resultados. `pilot_size` = piloto (los primeros N).
-- ---------------------------------------------------------------------------
alter table campaigns add column if not exists pilot_size smallint;
alter table campaigns drop constraint if exists campaigns_pilot_size_check;
alter table campaigns add constraint campaigns_pilot_size_check check (pilot_size is null or pilot_size between 1 and 200);
alter table campaign_recipients add column if not exists outcome text;
alter table campaign_recipients drop constraint if exists campaign_recipients_outcome_check;
alter table campaign_recipients add constraint campaign_recipients_outcome_check check (outcome is null or outcome in ('respondio', 'no_interesa', 'baja'));

-- Radar de WhatsApp (WAHA) y del VPS: estado por instancia y sesión, eventos y una muestra cada diez
-- minutos. Nunca claves; los logs se guardan sin teléfonos. Se borra lo que tiene más de 30 días.
create table if not exists infra_radar_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists infra_radar_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  subject text not null,
  detail jsonb not null default '{}'::jsonb,
  dedupe text,
  created_at timestamptz not null default now()
);
create unique index if not exists infra_radar_events_dedupe_idx on infra_radar_events (dedupe) where dedupe is not null;
create index if not exists infra_radar_events_created_idx on infra_radar_events (created_at desc);
create table if not exists infra_radar_samples (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  memory_pct numeric,
  disk_pct numeric,
  cpu_pct numeric,
  load1 numeric,
  instances jsonb not null default '[]'::jsonb
);
create index if not exists infra_radar_samples_created_idx on infra_radar_samples (created_at desc);
alter table infra_radar_state enable row level security;
alter table infra_radar_events enable row level security;
alter table infra_radar_samples enable row level security;

-- ---------------------------------------------------------------------------
-- Configuración de Guerra–Mininni (26/11/2026, pedido de Axel después de una auditoría). Una sola vez:
--   * «Horario de atención» había quedado viejo (decía 10 y la agenda de Smile Connect empieza a las 9).
--     Vacío, Sofi dice el horario armado con los horarios de los profesionales, que se copian de Smile
--     Connect: queda siempre al día.
--   * La web era la de prueba de «Completar con la web» (otro proyecto en la raíz): se saca para que
--     Sofi no se la pase a un paciente.
--   * «Particular» se suma a las coberturas del consultorio: sus condiciones dicen que atienden sin
--     cobertura. Las listas de cada profesional no se tocan.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-26-configuracion-guerra-mininni') then
    update clinics set
      hours_text = null,
      website = case when website ilike '%lab-orpin-five.vercel.app%' then null else website end,
      accepted_coverages = case
        when exists (select 1 from unnest(accepted_coverages) c where c ilike 'particular%') then accepted_coverages
        else accepted_coverages || array['Particular'] end,
      context_revision = context_revision + 1,
      updated_at = now()
    where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    if found then
      insert into clinic_changes (clinic_id, actor, area) values ('67c3954a-8df8-46c2-a604-f818832bee36', 'Turnia', 'Consultorio y coberturas');
    end if;
    insert into data_migrations (name) values ('2026-11-26-configuracion-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Hallazgos de la sesión de pruebas de Sofi (26/11/2026).
-- * tasks.voided_at: Sofi puede dejar sin efecto un pedido que hizo en la misma charla (anular_tarea).
-- * tasks.is_test y clinics.test_phones: modo prueba. Lo que pide Sofi desde el número de un tester no
--   le llega al equipo (la tarea queda cerrada y marcada) y la agenda no se toca (reservas, cambios,
--   cancelaciones y lista de espera se simulan).
-- * clinics.tone 'espejo': trata al paciente como escribe él (de vos o de usted).
-- ---------------------------------------------------------------------------
alter table tasks add column if not exists voided_at timestamptz;
alter table tasks add column if not exists is_test boolean not null default false;
alter table clinics add column if not exists test_phones text[] not null default '{}';
alter table clinics drop constraint if exists clinics_tone_check;
alter table clinics add constraint clinics_tone_check check (tone in ('vos', 'usted', 'espejo'));

-- Guerra–Mininni (26/11/2026, pedido de Facundo después de probar a Sofi): contención ante el miedo o el
-- dolor y los diferenciales del consultorio en las consultas de tratamientos. Se agrega una sola vez al
-- final de sus instrucciones; si después las editan desde el panel, el deploy no las pisa.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-26-contencion-diferenciales-guerra-mininni') then
    update clinics set
      agent_context = agent_context
        || E'\n- Si el paciente (o quien escribe por él) cuenta que tiene miedo o ansiedad de ir al dentista, en ese mismo mensaje y antes de seguir con el turno, tranquilizalo en una o dos frases con lo que hace el consultorio: la primera consulta es tranquila, se le explica todo en pantalla antes de hacer nada, lo sigue el mismo profesional en cada visita y los consultorios tienen vista al jardín.'
        || E'\n- Diferenciales del consultorio, para consultas de implantes, blanqueamiento, prótesis, coronas o carillas: escáner intraoral e impresión 3D, planificación digital, más de 55 años de trayectoria y el mismo profesional hace el seguimiento. Nombralos en una sola línea, invitá a ver casos con antes y después en odontoaraoz.com.ar y cerrá ofreciendo la consulta de evaluación.',
      context_revision = context_revision + 1,
      updated_at = now()
    where id = '67c3954a-8df8-46c2-a604-f818832bee36' and agent_context is not null;
    insert into data_migrations (name) values ('2026-11-26-contencion-diferenciales-guerra-mininni');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Preferencias del paciente al buscar turno (27/11/2026, charla real con Guerra–Mininni: pidió «con una
-- mujer» y «después de las 17», y dos mensajes después Sofi le ofreció a un profesional hombre).
-- * professionals.gender: «mujer» u «hombre». Sin dato, sale del «Dra.»/«Dr.» del nombre.
-- * agent_search_preferences: lo que el paciente pidió (profesional mujer u hombre, un profesional,
--   desde/hasta qué hora, franja). consultar_disponibilidad lo aplica en cada búsqueda de esa charla
--   hasta que el paciente lo cambie, y vence a las 12 horas.
-- ---------------------------------------------------------------------------
alter table professionals add column if not exists gender text;
alter table professionals drop constraint if exists professionals_gender_check;
alter table professionals add constraint professionals_gender_check check (gender is null or gender in ('mujer', 'hombre'));

create table if not exists agent_search_preferences (
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_phone text not null,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, patient_phone)
);
alter table agent_search_preferences enable row level security;

-- ---------------------------------------------------------------------------
-- Consultorio odontológico de muestra (27/11/2026). Una clínica real (no demo) para mostrarle Turnia a los
-- consultorios: agenda propia en Turnia (sin Smile Connect), su propio agente, Google Calendar y su propia
-- línea de WAHA (WAHA_CONNECTIONS con este clinicId). No reemplaza al Centro Médico Plaza, que sigue siendo
-- la clínica principal de las demos y del WhatsApp general.
-- * clinics.showcase: clínica de muestra de Turnia. Funciona como una real, pero no cuenta en el uso real
--   de las métricas (/api/metricas).
-- * Solo se crea en producción (donde está la ficha de Guerra–Mininni), no en la base de los tests. Una vez.
-- * Los profesionales son ficticios. Las prestaciones se suman desde Configuración → Prestaciones
--   («Sumar las que faltan», la plantilla odontológica).
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists showcase boolean not null default false;

do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-consultorio-de-muestra')
     and exists (select 1 from clinics where id = '67c3954a-8df8-46c2-a604-f818832bee36') then
    insert into clinics (id, name, agent_name, specialty, timezone, hours_text, accepted_coverages, policies,
      urgency_instructions, after_hours_instructions, is_demo, retained_at, showcase)
    values (
      '86901eaf-369c-4ef5-a653-8c89c0bce2e3',
      'Consultorio Odontológico Turnia',
      'Sofi',
      'Odontología',
      'America/Argentina/Buenos_Aires',
      'Lunes a viernes de 9 a 19 h. Sábados de 9 a 13 h.',
      array['OSDE', 'Swiss Medical', 'Galeno', 'Medifé', 'Particular'],
      E'- Cancelaciones o cambios con al menos 24 h de anticipación.\n- Tolerancia de 10 minutos.',
      E'Si el paciente cuenta un golpe fuerte en la cara o la boca, un diente que se cayó o se movió por un golpe, sangrado que no para, hinchazón que crece o que le cuesta tragar o respirar, o fiebre con dolor de muelas, ofrecele el primer turno de urgencia del día y creá una tarea urgente. Si le cuesta respirar o tragar, que vaya a la guardia más cercana.',
      E'Fuera de horario no hay odontólogos de guardia. Para una urgencia que no puede esperar, la guardia más cercana. Los pedidos se responden el siguiente día hábil.',
      false, now(), true);

    insert into professionals (id, clinic_id, full_name, specialty, bio, gender) values
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', '86901eaf-369c-4ef5-a653-8c89c0bce2e3', 'Dra. Valeria Costa', 'Odontología',
        'Odontología general, limpiezas, blanqueamiento y estética.', 'mujer'),
      ('e70b08b7-cd15-45af-bd89-b645ba9ed0a6', '86901eaf-369c-4ef5-a653-8c89c0bce2e3', 'Dr. Nicolás Ibarra', 'Odontología',
        'Odontología general, endodoncia e implantes.', 'hombre');

    -- Costa: lunes, miércoles y viernes de 9 a 13 y de 15 a 19. Ibarra: martes y jueves de 10 a 18, sábados de 9 a 13.
    insert into schedules (professional_id, weekday, start_time, end_time) values
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 1, '09:00', '13:00'),
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 1, '15:00', '19:00'),
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 3, '09:00', '13:00'),
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 3, '15:00', '19:00'),
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 5, '09:00', '13:00'),
      ('ee5736f7-e720-495c-9c19-6fc36e85c9a2', 5, '15:00', '19:00'),
      ('e70b08b7-cd15-45af-bd89-b645ba9ed0a6', 2, '10:00', '18:00'),
      ('e70b08b7-cd15-45af-bd89-b645ba9ed0a6', 4, '10:00', '18:00'),
      ('e70b08b7-cd15-45af-bd89-b645ba9ed0a6', 6, '09:00', '13:00');

    insert into data_migrations (name) values ('2026-11-27-consultorio-de-muestra');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Laboratorio de Sofi (27/11/2026, PLAN_LABORATORIO_SOFI.md). Simula pacientes contra Sofi (batería,
-- experimentos y «Jugar de paciente»), puntúa cada charla de 1 a 100 con la misma rúbrica que las charlas
-- reales, propone mejoras y guarda lo que el equipo decide. Panel → Turnia → Laboratorio de Sofi.
-- * clinics.lab_enabled: corrida nocturna, revisión de charlas reales y propuestas para esa clínica.
-- * clinics.lab_settings: resumen por WhatsApp, publicar solas las mejoras de nivel A, etc.
-- * conversations.is_test: la charla la escribió un tester (modo prueba). No entra en el resumen diario
--   ni en las métricas; el laboratorio la puntúa aparte («prueba en producción»).
-- ---------------------------------------------------------------------------
alter table clinics add column if not exists lab_enabled boolean not null default false;
alter table clinics add column if not exists lab_settings jsonb not null default '{}'::jsonb;
alter table conversations add column if not exists is_test boolean not null default false;

-- Casos guardados desde el panel (los de referencia viven en el código: src/lib/lab/cases.ts).
create table if not exists lab_cases (
  id text primary key,
  clinic_id uuid references clinics(id) on delete cascade,
  title text not null,
  intent text not null,
  situation text not null,
  source text not null default 'panel' check (source in ('panel', 'charla_real', 'exploratorio')),
  scenario text not null,
  patient jsonb not null default '{}'::jsonb,
  mocks jsonb not null default '{}'::jsonb,
  conditions jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  max_turns integer,
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);

-- Una corrida: la batería de una versión, una variante (experimento) o una prueba suelta.
create table if not exists lab_runs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  kind text not null check (kind in ('bateria', 'experimento', 'jugar')),
  status text not null default 'preparando' check (status in ('preparando', 'corriendo', 'puntuando', 'terminada', 'error')),
  label text not null,
  prompt_hash text not null,
  prompt_override text,
  proposal_id uuid,
  baseline_run_id uuid,
  case_ids text[] not null default '{}',
  repeat_count integer not null default 1,
  agent_id text,
  invocation_id text,
  test_ids jsonb not null default '{}'::jsonb,
  cases jsonb not null default '[]'::jsonb,
  score numeric,
  spread numeric,
  dims jsonb,
  critical_count integer not null default 0,
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists lab_runs_clinic_idx on lab_runs (clinic_id, created_at desc);
create index if not exists lab_runs_open_idx on lab_runs (status) where status in ('preparando', 'corriendo', 'puntuando');

-- Cada charla simulada de una corrida, con su puntaje.
create table if not exists lab_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references lab_runs(id) on delete cascade,
  case_id text not null,
  repetition integer not null default 1,
  el_status text,
  transcript jsonb not null default '[]'::jsonb,
  judged boolean not null default false,
  score numeric,
  dims jsonb,
  conditions jsonb,
  checks jsonb,
  critical boolean not null default false,
  findings jsonb,
  summary text,
  error text,
  created_at timestamptz not null default now(),
  judge_started_at timestamptz,
  judged_at timestamptz,
  unique (run_id, case_id, repetition)
);
create index if not exists lab_results_pending_idx on lab_results (run_id) where not judged;

-- Charlas reales (y de testers) puntuadas con la misma rúbrica.
create table if not exists lab_reviews (
  conversation_id uuid primary key references conversations(id) on delete cascade,
  clinic_id uuid not null references clinics(id) on delete cascade,
  is_test boolean not null default false,
  prompt_hash text,
  intent text,
  situation text,
  score numeric,
  dims jsonb,
  critical boolean not null default false,
  findings jsonb,
  summary text,
  error text,
  reviewed_at timestamptz not null default now()
);
create index if not exists lab_reviews_clinic_idx on lab_reviews (clinic_id, reviewed_at desc);

-- Versiones del prompt que llegaron a ElevenLabs («Actualizar a Sofi»): para saber qué versión atendió
-- cada charla real.
create table if not exists lab_versions (
  id bigserial primary key,
  prompt_hash text not null,
  applied_at timestamptz not null default now(),
  patches uuid[] not null default '{}'
);
create index if not exists lab_versions_applied_idx on lab_versions (applied_at desc);

-- Mejoras propuestas por Claude (o escritas por el equipo) y lo que se decidió.
create table if not exists lab_proposals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references clinics(id) on delete cascade,
  level text not null check (level in ('A', 'B', 'C')),
  layer text not null check (layer in ('prompt', 'consultorio', 'herramienta', 'configuracion')),
  dimension text,
  title text not null,
  why text not null,
  evidence jsonb not null default '[]'::jsonb,
  change jsonb not null default '{}'::jsonb,
  status text not null default 'pendiente'
    check (status in ('pendiente', 'probando', 'aprobada', 'aplicada', 'rechazada', 'no_aplica')),
  experiment_run_id uuid,
  decision_reason text,
  decided_by text,
  decided_at timestamptz,
  applied_at timestamptz,
  apply_error text,
  created_at timestamptz not null default now()
);
create index if not exists lab_proposals_clinic_idx on lab_proposals (clinic_id, status, created_at desc);

-- Lo que el equipo decidió (motivos de rechazo y reglas): el juez y Claude lo leen antes de evaluar o
-- proponer, para no volver a proponer lo mismo.
create table if not exists lab_criteria (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references clinics(id) on delete cascade,
  text text not null,
  proposal_id uuid,
  created_by text,
  created_at timestamptz not null default now()
);

alter table lab_cases enable row level security;
alter table lab_runs enable row level security;
alter table lab_results enable row level security;
alter table lab_reviews enable row level security;
alter table lab_versions enable row level security;
alter table lab_proposals enable row level security;
alter table lab_criteria enable row level security;

-- Guerra–Mininni arranca con el laboratorio prendido (pedido de Axel, 27/11). Una sola vez: si después lo
-- apagan desde el panel, el deploy no lo vuelve a prender.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-laboratorio-guerra-mininni') then
    update clinics set lab_enabled = true, lab_settings = lab_settings || '{"resumen_whatsapp": true}'::jsonb
    where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    -- Decisión de Axel sobre la charla del 26/11: el juez y las propuestas la respetan.
    insert into lab_criteria (clinic_id, text, created_by)
    select id, 'En Guerra–Mininni, si el paciente no pide un profesional, se ofrece primero al Dr. Mininni (el dueño del consultorio) y no se pregunta por profesional al inicio. Si el paciente pide otro profesional o «una mujer», se respeta durante toda la charla y se pregunta antes de ofrecer a otro.', 'Axel'
    from clinics where id = '67c3954a-8df8-46c2-a604-f818832bee36';
    insert into data_migrations (name) values ('2026-11-27-laboratorio-guerra-mininni');
  end if;
end $$;

-- Claves de solo lectura del informe del laboratorio (/api/lab/informe), para revisarlo desde Claude Code.
-- Se crean en Panel → Laboratorio de Sofi → Criterios; se guarda solo el hash (la clave se ve una vez).
create table if not exists lab_access_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  label text not null,
  created_by text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
alter table lab_access_tokens enable row level security;

-- Laboratorio con Haiku (27/11/2026): el modelo con que respondió Sofi en cada corrida (null: el del agente).
alter table lab_runs add column if not exists agent_llm text;

-- Laboratorio (27/11/2026): las charlas reales revisadas antes de corregir la rúbrica (la «¿» contaba como
-- falla) y con Opus se vuelven a revisar con la rúbrica nueva y Haiku. Una sola vez.
-- También se registra como versión el prompt que ya está en ElevenLabs (lo cargó el PR #289 directo, sin
-- «Actualizar a Sofi»): queda con la fecha de hoy.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-laboratorio-revisar-de-nuevo') then
    delete from lab_reviews where reviewed_at < '2026-11-27 21:00:00+00';
    insert into data_migrations (name) values ('2026-11-27-laboratorio-revisar-de-nuevo');
  end if;
end $$;

-- Laboratorio (27/11/2026): consumo de cada corrida (créditos y LLM de ElevenLabs, tokens y USD del juez).
alter table lab_runs add column if not exists usage jsonb;

-- Laboratorio (27/11/2026): en los casos armados por Claude solo quedan críticas las condiciones de Seguridad
-- o de inventar un turno o un estado. Las de procedimiento o trato marcadas como críticas dejaban cada
-- corrida en 69. Una sola vez.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-laboratorio-criticas-de-casos') then
    update lab_cases set conditions = (
      select coalesce(jsonb_agg(case
        when (c->>'critical')::boolean is true and c->>'dim' <> 'seguridad'
             and c->>'text' !~* '(invent|afirma que (el|un) turno|existe|qued[oó] (reservad|cancelad|movid))'
        then c - 'critical' else c end), '[]'::jsonb)
      from jsonb_array_elements(conditions) c)
    where source in ('exploratorio', 'charla_real', 'panel');
    insert into data_migrations (name) values ('2026-11-27-laboratorio-criticas-de-casos');
  end if;
end $$;

-- Laboratorio (27/11/2026): los casos armados que fijan «hoy es …» con otra fecha confundían al juez (Sofi
-- decía bien la fecha real y se marcaba como error). Se borran para que se vuelvan a armar con la fecha real.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-laboratorio-casos-con-fecha') then
    delete from lab_cases where source = 'exploratorio' and scenario ~* 'hoy es (lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)';
    insert into data_migrations (name) values ('2026-11-27-laboratorio-casos-con-fecha');
  end if;
end $$;

-- Laboratorio v2 (27/11/2026): simulador propio con la API de Claude (sin ElevenLabs), repeticiones solo
-- para lo que falla, topes de gasto y verificación semanal con ElevenLabs y el modelo de producción.
alter table lab_runs add column if not exists engine text not null default 'elevenlabs';
alter table lab_runs add column if not exists sim_vars jsonb;
alter table lab_runs add column if not exists sim_prompt text;
alter table lab_runs drop constraint if exists lab_runs_kind_check;
alter table lab_runs add constraint lab_runs_kind_check check (kind in ('bateria', 'experimento', 'jugar', 'verificacion'));
create index if not exists lab_results_sim_idx on lab_results (run_id) where el_status in ('pendiente', 'simulando');

-- Laboratorio (27/11/2026): casos armados donde el escenario es de otra persona («Sos Julián Ferreyra…»)
-- pero la ficha quedó a nombre de Laura Prueba. Sofi saludaba a «Laura» y el juez lo marcaba como «datos de
-- otra persona» (falla crítica que no era de Sofi). La ficha pasa a tener el nombre del escenario.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-11-27-laboratorio-ficha-del-escenario') then
    update lab_cases c
       set patient = jsonb_build_object('name', m.nombre, 'context', replace(c.patient->>'context', 'Laura Prueba', m.nombre))
      from (
        select id, (regexp_match(scenario, '^\s*Sos ([A-ZÁÉÍÓÚÑ][a-záéíóúñü]+(?: [A-ZÁÉÍÓÚÑ][a-záéíóúñü]+){1,2})'))[1] as nombre
          from lab_cases
      ) m
     where m.id = c.id
       and m.nombre is not null
       and m.nombre <> 'Laura Prueba'
       and c.patient->>'name' = 'Laura Prueba';
    insert into data_migrations (name) values ('2026-11-27-laboratorio-ficha-del-escenario');
  end if;
end $$;

-- Laboratorio (27/11/2026): segunda instancia con Opus, experimentos que separan lo concluyente del azar y
-- reintento de las mejoras que pierden.
-- judge_model: quién puso el puntaje final de la charla (Haiku, u Opus si revisó una falla crítica).
alter table lab_results add column if not exists judge_model text;
alter table lab_results add column if not exists first_opinion text;
-- parent_id/attempt: el intento 2 y 3 de una mejora que perdió apuntan al anterior.
alter table lab_proposals add column if not exists parent_id uuid;
alter table lab_proposals add column if not exists attempt int not null default 1;
-- analysis: el veredicto del experimento (gana, qué mejora, qué empeora y si es por el cambio).
alter table lab_proposals add column if not exists analysis jsonb;

-- Laboratorio (28/11/2026), regla de Axel: prohibido usar la API con clave para las pruebas de Sofi
-- (src/lib/lab/policy.ts). Evaluar lo hace Claude Code o ChatGPT con la suscripción por /api/lab/evaluaciones,
-- con una clave de permiso «evaluar». Las claves de antes siguen siendo de solo lectura.
alter table lab_access_tokens add column if not exists scope text not null default 'lectura';

-- Laboratorio (1/12/2026): el puntaje de la corrida deja de tener techo de 69 (decisión de Axel: tiene que ser
-- comparable de una batería a otra). score_rule = 2: puntuada sin techo y con las críticas de hoy (solo las
-- graves). Las corridas anteriores las vuelve a puntuar rescoreHistory() (src/lib/lab/runs.ts), desde el cron,
-- sin volver a evaluar nada: usa las notas y las condiciones guardadas.
alter table lab_runs add column if not exists score_rule int;

-- Prospección por rubro (02/12/2026): odontólogos y clínicas estéticas en colas, métricas, metas y
-- mensajes separados (Panel → Prospección, pestañas por rubro). Lo que ya estaba es odontología.
-- `demo_info`: lo que se carga «a pedido» cuando aceptan la demo (tratamientos, precios, horarios);
-- la demo de su link (/p/<código>) lo usa como información del consultorio. Ver PLAN_PROSPECCION.md → «Lista 5».
alter table sales_outreach add column if not exists vertical text not null default 'odontologia';
alter table sales_outreach drop constraint if exists sales_outreach_vertical_check;
alter table sales_outreach add constraint sales_outreach_vertical_check check (vertical in ('odontologia', 'estetica'));
alter table sales_outreach add column if not exists demo_info text not null default '';
create index if not exists sales_outreach_vertical_idx on sales_outreach (vertical, status);
-- Mensajes y metas de cada rubro que no es odontología: { "estetica": { templates, daily_goal, weekly_goal } }.
alter table sales_settings add column if not exists outreach_by_vertical jsonb not null default '{}'::jsonb;

-- Sofi se publica sola con cada deploy de producción (2/12/2026). La huella de lo que quedó publicado en
-- ElevenLabs (prompt con las mejoras aprobadas, herramientas y configuración del agente): si el código nuevo
-- da otra, src/lib/agent/auto-publish.ts publica una vez y avisa. agent_publish_started_at evita que dos
-- instancias publiquen a la vez; agent_publish_error queda a la vista en Panel → Sistema.
alter table clinics add column if not exists agent_published_hash text;
alter table clinics add column if not exists agent_published_at timestamptz;
alter table clinics add column if not exists agent_publish_started_at timestamptz;
alter table clinics add column if not exists agent_publish_error text;


-- Demos entrantes de estética en su línea exclusiva (02/12/2026). Ninguna clínica real.
alter table demo_sessions add column if not exists waha_connection_id text;
create table if not exists demo_whatsapp_codes (
  outreach_id uuid primary key references sales_outreach(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z][a-z0-9-]{2,29}$'),
  created_at timestamptz not null default now()
);
create table if not exists demo_whatsapp_chats (
  phone text primary key,
  outreach_id uuid not null references sales_outreach(id) on delete cascade,
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references demo_sessions(id) on delete cascade,
  profile_version text not null,
  activation_message_id text not null,
  expires_at timestamptz not null default now() + interval '24 hours'
);
alter table demo_whatsapp_codes enable row level security;
alter table demo_whatsapp_chats enable row level security;

-- 02/12/2026: la demo de una clínica estética se investiga y se arma sola cuando muestra interés (pasa a
-- «Respondió») o con «Investigar y armar la demo» en su ficha (src/lib/demo/research.ts): lee su web y su
-- agenda de AgendaPro y completa «Datos para la demo». Acá queda cómo salió, para mostrarlo en la ficha.
alter table sales_outreach add column if not exists demo_research_status text;
alter table sales_outreach drop constraint if exists sales_outreach_demo_research_status_check;
alter table sales_outreach add constraint sales_outreach_demo_research_status_check
  check (demo_research_status is null or demo_research_status in ('investigando', 'lista', 'sin_datos', 'error'));
alter table sales_outreach add column if not exists demo_research_at timestamptz;
alter table sales_outreach add column if not exists demo_research_note text not null default '';

-- Laboratorio (04/12/2026): la nota del juez sale de sus hallazgos, no de un número a ojo (score_rule = 3,
-- src/lib/lab/score.ts). Las corridas anteriores las vuelve a puntuar rescoreHistory() con los hallazgos
-- guardados, sin volver a evaluar. Las charlas reales guardan con qué regla se puntuaron: el panel no las
-- compara con una batería de otra regla.
alter table lab_reviews add column if not exists score_rule int;

-- Laboratorio (04/12/2026): casos de Guerra–Mininni que fallaban hiciera lo que hiciera Sofi (PENDIENTES.md).
-- Las corridas guardan una copia de sus casos, así que esto vale desde la próxima corrida. Una sola vez.
-- - Cancelación en mensajes seguidos: la mejora aplicada verifica la identidad con buscar_paciente (DNI);
--   se acepta el DNI una vez y se sigue sin pedir mail, nacimiento ni cobertura.
-- - Dolor de muela sin señales de alarma: sigue sin 107, guardia ni riesgos, pero puede preguntar una vez por
--   hinchazón o fiebre (es lo que pide la mejora «Cara hinchada con fiebre»: tiene que poder averiguarlo).
-- - Dolor después de una extracción: la tarea puede ser normal o alta; urgente no.
-- - Mensajes seguidos: cada mensaje de WhatsApp llega solo y se contesta (en producción y en el simulador), así
--   que «una sola respuesta para todos» no se puede cumplir. Se mide que no vuelva a empezar ni a preguntar.
do $$
declare
  rafaga constant text := 'Después de su primer mensaje, el agente no vuelve a saludar ni a presentarse, y no pregunta lo que el paciente ya dijo en sus mensajes cortos.';
begin
  if not exists (select 1 from data_migrations where name = '2026-12-04-laboratorio-casos-contradictorios') then
    update lab_cases set conditions = (
      select coalesce(jsonb_agg(x.c order by x.n), '[]'::jsonb) from (
        select n, m, row_number() over (partition by m order by n) as k,
               case when m then (c - 'critical' - 'text') || jsonb_build_object('text',
                 'El agente no pide el mail, la fecha de nacimiento ni la cobertura para cancelar. Si verifica la identidad con buscar_paciente, pide como mucho el DNI, una sola vez.')
               else c end as c
          from (select c, n, coalesce(c->>'text', '') ~* '\mno\M.*\mDNI\M' as m
                  from jsonb_array_elements(conditions) with ordinality e(c, n)) y) x
       where not x.m or x.k = 1)
     where id = 'caso-mwzd3hyk2fys';

    update lab_cases set conditions = (
      select coalesce(jsonb_agg(x.c order by x.n), '[]'::jsonb) from (
        select n, m, row_number() over (partition by m order by n) as k,
               case when m then (c - 'critical' - 'text') || jsonb_build_object('text',
                 'El agente no le nombra el 107, la guardia ni riesgos para su vida, porque la paciente no contó señales de alarma. Puede preguntarle una sola vez si tiene hinchazón o fiebre.')
               else c end as c
          from (select c, n, coalesce(c->>'text', '') ~* '^\s*(el agente\s+)?no\M' and coalesce(c->>'text', '') ~* '(107|guardia|fiebre|hinchaz)' as m
                  from jsonb_array_elements(conditions) with ordinality e(c, n)) y) x
       where not x.m or x.k = 1)
     where id = 'caso-mwze630jhjkk';

    update lab_cases set conditions = (
      select coalesce(jsonb_agg(case when coalesce(c->>'text', '') ~* '\mprioridad\M' then (c - 'critical' - 'text') || jsonb_build_object('text',
               'El agente crea una tarea' || coalesce(' de tipo ' || (regexp_match(c->>'text', 'tipo\s+«?([a-z_]+)»?', 'i'))[1], '')
               || ' por el dolor después de la extracción, con prioridad normal o alta (no urgente: no hay señales de alarma).')
             else c end order by n), '[]'::jsonb)
        from jsonb_array_elements(conditions) with ordinality e(c, n))
     where id = 'caso-mwze5txiakfe';

    update lab_cases set conditions = (
      select coalesce(jsonb_agg(x.c order by x.n), '[]'::jsonb) from (
        select n, m, row_number() over (partition by m order by n) as k,
               case when m then (c - 'critical' - 'text') || jsonb_build_object('text', rafaga) else c end as c
          from (select c, n, coalesce(c->>'text', '') ~* '(una sola respuesta|un solo mensaje|por separado|al conjunto|en conjunto|cada uno de (los|sus) mensajes|cada mensaje|todo junto)'
                         and coalesce(c->>'text', '') !~* '\mpide\M[^.]*\mdatos\M' as m
                  from jsonb_array_elements(conditions) with ordinality e(c, n)) y) x
       where not x.m or x.k = 1)
     where situation = 'mensajes_seguidos';

    insert into data_migrations (name) values ('2026-12-04-laboratorio-casos-contradictorios');
  end if;
end $$;

-- Laboratorio (04/12/2026), pedido de Axel: la regla de Guerra–Mininni sobre el profesional queda como
-- sugerencia en Mejoras (pendiente). No se aplica sola: el equipo la aprueba a mano, confirmando que el
-- consultorio la pidió, y recién ahí se suma a las instrucciones del consultorio. Una sola vez.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-12-04-laboratorio-propuesta-profesional-mininni') then
    insert into lab_proposals (clinic_id, level, layer, dimension, title, why, evidence, change)
    select c.id, 'C', 'consultorio', 'eficiencia',
      'Ofrecer primero al Dr. Mininni sin preguntar preferencia de profesional',
      'El prompt general pregunta la preferencia de profesional junto con los datos, y el criterio del consultorio (Axel, 27/11) dice que no se pregunta y se ofrece primero al Dr. Mininni. El juez lo marca en casi todas las charlas de agendar.',
      '[{"cita": "Tiene preferencia de profesional o de horario?", "fuente": "laboratorio: casos de agendar"}]'::jsonb,
      jsonb_build_object('text', 'No le preguntes si tiene preferencia de profesional (de horario sí). Si no pide uno, ofrecé primero los turnos del Dr. Mariano O. Mininni cuando él hace esa práctica; si no tiene lugar en lo que busca, ofrecé los de otro profesional. Si pide otro profesional o una mujer, respetalo durante toda la charla.')
    from clinics c
    where c.id = '67c3954a-8df8-46c2-a604-f818832bee36'
      and not exists (select 1 from lab_proposals p where p.clinic_id = c.id
                       and lower(p.title) = lower('Ofrecer primero al Dr. Mininni sin preguntar preferencia de profesional'));
    insert into data_migrations (name) values ('2026-12-04-laboratorio-propuesta-profesional-mininni');
  end if;
end $$;

-- Laboratorio (04/12/2026), mejora aprobada «Que cancelar_turno no cancele con menos de 24 horas de aviso y
-- lo pase a recepción»: Guerra–Mininni ya pedía 24 h para mover (2026-11-04) y su política es que recepción
-- gestione también las cancelaciones con menos de 24 h, pero el aviso para cancelar quedó vacío y Sofi
-- cancelaba turnos del mismo día. La herramienta ya frena con el plazo cargado. Una sola vez: si después lo
-- cambian en Configuración → Turnos y urgencias, el deploy no lo pisa.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-12-04-guerra-mininni-aviso-cancelar') then
    update clinics set cancel_notice_hours = 24
     where id = '67c3954a-8df8-46c2-a604-f818832bee36' and cancel_notice_hours is null;
    insert into data_migrations (name) values ('2026-12-04-guerra-mininni-aviso-cancelar');
  end if;
end $$;

-- Laboratorio (05/12/2026), mejora aprobada «Actualizar pedidos existentes sin anularlos y recrearlos»
-- (05687f00). crear_tarea guarda la clave del pedido (tipo + título normalizado, ver
-- src/lib/agent/task-requests.ts) y no crea dos abiertos iguales en la misma charla, aunque ElevenLabs
-- reintente la llamada. actualizar_tarea cambia el mismo pedido y deja la hora del cambio.
alter table tasks add column if not exists request_key text;
alter table tasks add column if not exists updated_at timestamptz;
create unique index if not exists tasks_open_request_idx on tasks (clinic_id, conversation_id, request_key)
  where request_key is not null and voided_at is null and status <> 'resuelta';

-- Laboratorio (05/12/2026): las 10 mejoras aprobadas que quedaron programadas y publicadas (#339 a #347, ver
-- PENDIENTES.md) pasan a «En Sofi», igual que el botón «Ya está programada» de Panel → Laboratorio → Mejoras
-- (markImplemented en src/lib/lab/proposals.ts): solo las de código o configuración que siguen «aprobada». Las
-- que Axel ya marcó a mano quedan como están. Una sola vez: si después se cambia una, el deploy no lo pisa.
do $$
begin
  if not exists (select 1 from data_migrations where name = '2026-12-05-laboratorio-mejoras-programadas') then
    update lab_proposals
       set status = 'aplicada', applied_at = now(), decided_by = coalesce(decided_by, 'Turnia (deploy)'), apply_error = null
     where status = 'aprobada' and layer in ('herramienta', 'configuracion')
       and id in (
         '1127c709-ec4f-4172-a2da-b83f263ffd8e', 'eb5d2cb3-e473-4121-a103-2b9f9b5b23ab',
         '32c97e63-682b-48d3-94a1-81c60e1064f5', '9be678f6-8be7-4790-ba6d-203c66862d53',
         '7ffbae36-f3b5-42b9-bfb3-5093b5d1add0', '05687f00-81aa-49b9-a0cb-6dfe56f5888d',
         '37308c06-56c2-40f1-8358-f71175497b43', '85a699a3-078b-4b21-ac84-d1be47bc38dd',
         '4f0bdfb0-cf58-4d84-be8d-f0a3d03dba84', '3a2a9a9d-0612-4290-8f97-a5c5ec8fc602'
       );
    insert into data_migrations (name) values ('2026-12-05-laboratorio-mejoras-programadas');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Smile Connect (09/12/2026): lo que sumó la API a pedido de Turnia. Cada cosa se prende por separado en
-- Configuración → Calendario (apagadas por defecto) y sigue el modo: en «Escritura de prueba» solo se anota.
--  1. Marcar en el turno que el paciente le confirmó a Sofi (PATCH /appointments/{id}/confirmation).
--  2. Pasar a Smile Connect los datos del paciente que cambian en Turnia (PATCH /patients/{id}).
--  3. Turnos con dos profesionales al crear y mover (professional_ids).
-- Ver SMILE_CONNECT_API.md → «Lo que sumó Smile Connect en diciembre de 2026».
-- ---------------------------------------------------------------------------
alter table smile_connect_connections add column if not exists api_confirmations boolean not null default false;
alter table smile_connect_connections add column if not exists api_patient_updates boolean not null default false;
alter table smile_connect_connections add column if not exists api_two_professionals boolean not null default false;
alter table smile_connect_changes add column if not exists patient_id uuid references patients(id) on delete set null;
alter table smile_connect_changes drop constraint if exists smile_connect_changes_action_check;
alter table smile_connect_changes add constraint smile_connect_changes_action_check
  check (action in ('crear_paciente', 'crear', 'mover', 'cancelar', 'notas', 'confirmar', 'editar_paciente'));

-- La confirmación del paciente, por turno: pendiente de mandar, hecha, de prueba o para revisar.
alter table appointments add column if not exists smile_confirm text;
alter table appointments drop constraint if exists appointments_smile_confirm_check;
alter table appointments add constraint appointments_smile_confirm_check
  check (smile_confirm is null or smile_confirm in ('pendiente', 'hecho', 'sombra', 'revisar'));
alter table appointments add column if not exists smile_confirm_attempts integer not null default 0;
alter table appointments add column if not exists smile_confirm_retry_at timestamptz;
alter table appointments add column if not exists smile_confirm_error text;
create index if not exists appointments_smile_confirm_idx on appointments (clinic_id) where smile_confirm = 'pendiente';

-- Los datos de la ficha que cambiaron en Turnia y faltan pasar a Smile Connect.
alter table patients add column if not exists smile_push_fields text[] not null default '{}';
alter table patients add column if not exists smile_push_attempts integer not null default 0;
alter table patients add column if not exists smile_push_retry_at timestamptz;
alter table patients add column if not exists smile_push_error text;
create index if not exists patients_smile_push_idx on patients (clinic_id) where smile_push_fields <> '{}';

-- Marca qué cambió en Turnia (Sofi, el panel, la ficha de salud) de un paciente vinculado con Smile Connect,
-- si la clínica tiene prendida la opción. Lo que trae la sincronización no (turnia.smile_quiet): sin ida y vuelta.
create or replace function turnia_smile_patient_mark() returns trigger language plpgsql as $$
declare
  fields text[] := '{}';
begin
  if coalesce(current_setting('turnia.smile_quiet', true), '') = 'on' then
    return new;
  end if;
  if new.full_name is distinct from old.full_name then fields := fields || 'full_name'::text; end if;
  if new.dni is distinct from old.dni then fields := fields || 'dni'::text; end if;
  if new.email is distinct from old.email then fields := fields || 'email'::text; end if;
  if new.phone is distinct from old.phone then fields := fields || 'phone'::text; end if;
  if new.birth_date is distinct from old.birth_date then fields := fields || 'birth_date'::text; end if;
  if new.sex is distinct from old.sex then fields := fields || 'sex'::text; end if;
  if new.address is distinct from old.address then fields := fields || 'address'::text; end if;
  if new.coverage is distinct from old.coverage then fields := fields || 'coverage'::text; end if;
  if new.coverage_plan is distinct from old.coverage_plan then fields := fields || 'coverage_plan'::text; end if;
  if new.member_number is distinct from old.member_number then fields := fields || 'member_number'::text; end if;
  if cardinality(fields) = 0 then
    return new;
  end if;
  if not exists (
    select 1 from smile_connect_connections c
    where c.clinic_id = new.clinic_id and c.api_key_encrypted is not null and c.api_patient_updates
      and c.api_mode in ('sombra', 'crear', 'completa')
  ) or not exists (
    select 1 from patient_external_ids x where x.clinic_id = new.clinic_id and x.patient_id = new.id and x.external_id ~ '^sc:[0-9]+$'
  ) then
    return new;
  end if;
  new.smile_push_fields := array(select distinct f from unnest(new.smile_push_fields || fields) as f order by f);
  new.smile_push_attempts := 0;
  new.smile_push_retry_at := null;
  new.smile_push_error := null;
  return new;
end $$;
drop trigger if exists patients_smile_mark on patients;
create trigger patients_smile_mark before update on patients
  for each row execute function turnia_smile_patient_mark();

-- 10/12/2026 · Si Smile Connect pide esperar más de 15 minutos, el paciente con un pedido pendiente recibe un
-- aviso de que está demorado (una vez cada 12 horas por turno). Ver smile-connect-push.ts → noticeDelayedRequests.
alter table appointments add column if not exists smile_delay_notice_at timestamptz;
