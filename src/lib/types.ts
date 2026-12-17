export type Clinic = {
  id: string;
  name: string;
  agent_name: string;
  specialty: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  timezone: string;
  hours_text: string | null;
  accepted_coverages: string[];
  faq: string | null;
  policies: string | null;
  urgency_instructions: string | null;
  whatsapp_phone_number_id: string | null;
  /** meta = WhatsApp oficial importado en ElevenLabs · waha = chip común con WAHA + Custom Channel. */
  whatsapp_provider: "meta" | "waha";
  elevenlabs_agent_id: string | null;
  elevenlabs_voice_id: string | null;
  templates: Record<string, string>;
  handoff_phone: string | null;
  /** Pausar a Sofi en un chat cuando el equipo le contesta al paciente desde el WhatsApp del consultorio. */
  auto_pause_on_staff_reply: boolean;
  /** Gestionar un turno desde otro número: permiso temporal para esa charla, sin unir el celular a la ficha. */
  verify_appointment_access: boolean;
  /** Hasta qué día sale el resumen de las 10 (1 = lunes … 6 = sábado), siempre desde el lunes. */
  summary_last_weekday: number;
  /** Ficha de salud por WhatsApp e impresa (encabezado de la hoja). null: la clínica no la usa. */
  health_form: { monogram: string; professionals: Array<{ name: string; lines: string[] }> } | null;
  after_hours_instructions: string | null;
  /** Clínica temporal de la demo del lead magnet (/probar-demo), armada con la web del interesado. */
  is_demo: boolean;
  /** Clínica de muestra de Turnia: funciona como una real, pero no cuenta en el uso real de las métricas. */
  showcase?: boolean;
  demo_source_url: string | null;
  retained_at: string | null;
  updated_at: string;
  context_revision: number;
  /** Huella de lo publicado en ElevenLabs (ver src/lib/agent/auto-publish.ts). */
  agent_published_hash?: string | null;
  agent_published_at?: string | null;
  agent_publish_error?: string | null;
  payment_methods: string | null;
  agent_context: string | null;
  /** Meses sin venir para que un paciente cuente como inactivo (campaña de reactivación). */
  reactivation_months: number;
  /** Días mínimos entre dos campañas para volver a sacar turno al mismo paciente (0 = sin tope). */
  contact_cooldown_days: number;
  /** Campañas que la tarea programada manda sola en esta clínica. Vacío = ninguna (lo prende el administrador). */
  auto_campaigns: AutoCampaignType[];
  /** Seguimiento a quien no responde (secuencias de campañas). Apagado por defecto; lo prende el administrador. */
  sequences_enabled: boolean;
  /** Quién manda los recordatorios de turno cuando no es Turnia (ej. «Smile Connect»); null = Turnia. */
  external_reminders: string | null;
  /** Veces que se le vuelve a escribir a quien no contestó los horarios que le ofreció el agente (0 a 2). */
  followup_attempts: number;
  /** Horas que se espera antes del primer seguimiento. */
  followup_delay_hours: number;
  /** Sofi no mueve turnos a los que les faltan menos de estas horas (vacío: sin mínimo). */
  reschedule_notice_hours: number | null;
  /** Sofi no cancela turnos a los que les faltan menos de estas horas (vacío: sin mínimo). */
  cancel_notice_hours: number | null;
  /** Las visitas más largas que esto las mueve recepción (vacío: sin tope). */
  reschedule_max_minutes: number | null;
  /** Al mover un turno se conserva la duración que tenía (y no la de su prestación). */
  keep_duration_on_reschedule: boolean;
  /** Palabras que, en el nombre, el título o las notas del turno, hacen que lo mueva recepción. */
  reception_only_terms: string | null;
  /** Sofi mueve también los turnos de prestaciones que da solo el consultorio. */
  move_panel_only: boolean;
  /** Cómo trata a los pacientes. Vacío: de vos, o lo que digan las instrucciones de la clínica. */
  /** espejo: como escribe el paciente (de vos si vosea o tutea; de usted si usa usted). */
  tone: "vos" | "usted" | "espejo" | null;
  /** Modo prueba: celulares de testers. */
  test_phones?: string[];
  /** Laboratorio de Sofi (src/lib/lab): corrida nocturna, revisión de charlas y propuestas. */
  lab_enabled?: boolean;
  lab_settings?: { resumen_whatsapp?: boolean; auto_a?: boolean; last_proposals?: string; last_digest?: string; proposals_due?: boolean; tope_corrida_usd?: number; tope_dia_usd?: number };
  /** Usa el protocolo odontológico de Turnia (src/lib/agent/modules/odontologia.ts). */
  dental_protocol: boolean;
  /** Pedir y guardar el motivo antes de que Sofi reserve un turno. */
  collect_visit_reason?: boolean;
  /** Horas antes del turno en que las horas reservadas para urgencias quedan libres para todo. */
  urgent_release_hours: number | null;
  /**
   * Primer turno del día: Sofi no lo da si lo piden desde esta hora del último día de atención anterior
   * (0: todo ese día) o el mismo día. Null: sin regla (booking-rules.ts, firstSlotOfDayBlocked).
   */
  first_slot_cutoff_hour: number | null;
  /** Sofi da turnos para el mismo día. False: los da solo el consultorio (Sofi pasa el teléfono de recepción). */
  agent_same_day?: boolean;
  /** Días en que Sofi ofrece, reserva y mueve turnos (0 = domingo). Null: todos los de la agenda. */
  booking_weekdays: number[] | null;
  created_at: string;
};

export type Professional = {
  id: string;
  clinic_id: string;
  full_name: string;
  specialty: string;
  bio: string | null;
  accepted_coverages: string[] | null;
  active: boolean;
  /** Su id en Smile Connect, si el consultorio está conectado por la API. */
  smile_professional_id?: number | null;
  /** «mujer» u «hombre», para cuando el paciente pide uno u otro. Sin dato, sale del «Dra.»/«Dr.» del nombre. */
  gender?: "mujer" | "hombre" | null;
};

export type AppointmentType = {
  id: string;
  clinic_id: string;
  name: string;
  specialty: string;
  duration_min: number;
  instructions: string | null;
  recall_months: number | null;
  /** numeric de Postgres: llega como texto para no perder precisión. */
  price: string | null;
  is_first_visit: boolean;
  /** Solo la da el consultorio: el agente no la ofrece ni la reserva. */
  panel_only: boolean;
  /** Si el paciente ya tiene el turno, Sofi lo puede mover (si la da solo el consultorio, además, la clínica lo tiene que permitir). */
  agent_can_reschedule: boolean;
  /** Turno de urgencia: busca hoy y mañana, y puede usar las horas reservadas para urgencias. */
  is_urgent: boolean;
  /** Para reservarla, el paciente tiene que haber tenido (o tener reservada) esta otra prestación. */
  requires_type_id: string | null;
  /** Qué preguntar antes de reservar. */
  ask_before: string | null;
  /** Cómo dice el precio Sofi. */
  price_mode: PriceMode;
  active: boolean;
};

export const PRICE_MODES = ["referencia", "exacto", "desde", "no_informar"] as const;
export type PriceMode = (typeof PRICE_MODES)[number];

export type Schedule = {
  id: string;
  professional_id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  /** Reservado para urgencias: solo lo usan los turnos de urgencia (y el consultorio). */
  urgent_only: boolean;
  /** Solo para estas prestaciones. Vacío: para todas las del profesional. */
  appointment_type_ids: string[] | null;
};

/** Qué prestaciones hace cada profesional. Sin filas, hace todas las de su especialidad. */
export type ProfessionalType = { professional_id: string; appointment_type_id: string };

export const COVERAGE_MODES = ["acepta", "copago", "reintegro", "no_acepta"] as const;
export type CoverageMode = (typeof COVERAGE_MODES)[number];

/** Una regla de la matriz de coberturas. Plan, prestación y profesional vacíos: valen para todos. */
export type CoverageRule = {
  id: string;
  clinic_id: string;
  coverage: string;
  plan: string | null;
  appointment_type_id: string | null;
  professional_id: string | null;
  mode: CoverageMode;
  /** numeric de Postgres: llega como texto. */
  copay: string | null;
  requires_authorization: boolean;
  note: string | null;
  created_at: string;
};

export type PatientSex = "femenino" | "masculino" | "otro";

export type Patient = {
  id: string;
  clinic_id: string;
  full_name: string | null;
  /** Celular o identificador histórico de contacto. Puede faltar y lo pueden compartir varias fichas (una familia). */
  phone: string | null;
  dni: string | null;
  birth_date: string | null;
  email: string | null;
  sex: PatientSex | null;
  address: string | null;
  coverage: string | null;
  coverage_plan: string | null;
  member_number: string | null;
  preferences: string | null;
  memory_summary: string | null;
  notes: string | null;
  /** Pidió no recibir mensajes de campañas (recall, reactivación, encuestas…). */
  contact_opt_out: boolean;
  last_contact_at: string | null;
  /** Control indicado para este paciente (AAAA-MM-DD): entra en el recall cuando llega la fecha. */
  next_control_at: string | null;
  next_control_reason: string | null;
  /** Importación que creó la ficha (para poder deshacerla). */
  import_id: string | null;
  created_at: string;
};

/** Visita anterior a Turnia, traída de la importación: cuenta como un turno atendido. */
export type PatientVisit = {
  id: string;
  clinic_id: string;
  patient_id: string;
  appointment_type_id: string | null;
  service: string;
  professional: string | null;
  visited_at: string;
  import_id: string | null;
  created_at: string;
};

export type AppointmentStatus = "confirmado" | "pendiente" | "cancelado" | "ausente" | "atendido" | "reprogramado";
export type AppointmentSource = "whatsapp" | "telegram" | "telefono" | "web" | "panel" | "campana" | "smile_connect";

export type SmileManagement = { via: AppointmentSource; replyPhone: string | null }
  & ({ operation: "cancelar"; reason: string | null }
    | { operation: "mover"; startsAt: string; endsAt: string; professionalId: string; coverage: string | null });

export type Appointment = {
  id: string;
  clinic_id: string;
  patient_id: string;
  professional_id: string;
  /** Otro profesional que atiende el mismo turno (por ejemplo, una cirugía conjunta). */
  second_professional_id: string | null;
  appointment_type_id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  source: AppointmentSource;
  coverage: string | null;
  notes: string | null;
  /** Nombre propio del turno («Consulta de implantes»); vacío, se llama como su prestación. */
  title?: string | null;
  consultation_reason?: string | null;
  consultation_categories?: string[];
  patient_first_visit?: boolean | null;
  reminder_sent_at: string | null;
  confirmed_at: string | null;
  survey_sent_at: string | null;
  cancelled_at: string | null;
  /** Por dónde se canceló o se movió (el canal de Sofi o «panel»). */
  cancelled_via?: string | null;
  /** Al reprogramar: el turno nuevo que reemplaza a este. */
  replaced_by?: string | null;
  external_id?: string | null;
  external_status?: string | null;
  smile_sync?: string | null;
  smile_deferred?: boolean;
  smile_reply_phone?: string | null;
  smile_management?: SmileManagement | null;
  created_at: string;
};

export type Conversation = {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  campaign_id: string | null;
  elevenlabs_conversation_id: string | null;
  channel: "whatsapp" | "telegram" | "telefono" | "web";
  direction: "entrante" | "saliente";
  started_at: string;
  duration_secs: number | null;
  status: string | null;
  title: string | null;
  summary: string | null;
  intent: string | null;
  outcome: string | null;
  call_successful: string | null;
  satisfaction: number | null;
  transcript: Array<{ role: string; message: string | null; time_in_call_secs?: number }> | null;
  analysis: Record<string, unknown> | null;
  created_at: string;
};

export const TASK_TYPES = [
  "receta",
  "consulta_clinica",
  "resultados",
  "orden_medica",
  "administrativo",
  "derivacion_humana",
  "urgencia",
  "facturacion",
  "otro",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_PRIORITIES = ["baja", "normal", "alta", "urgente"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type Task = {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  conversation_id: string | null;
  type: TaskType;
  priority: TaskPriority;
  status: "abierta" | "en_curso" | "resuelta";
  title: string;
  details: string | null;
  assigned_to: string | null;
  response: string | null;
  responded_at: string | null;
  created_at: string;
  resolved_at: string | null;
  /** Sofi lo dejó sin efecto en la misma charla (anular_tarea). */
  voided_at?: string | null;
  /** Lo pidió un tester (modo prueba): no le llegó al equipo. */
  is_test?: boolean;
  /** Tipo y título normalizados: un pedido abierto por tema en cada charla (crear_tarea). */
  request_key?: string | null;
  /** Último cambio con actualizar_tarea. */
  updated_at?: string | null;
};

export type WaitlistEntry = {
  id: string;
  clinic_id: string;
  patient_id: string;
  appointment_type_id: string | null;
  appointment_id?: string | null;
  professional_id: string | null;
  preferences: string | null;
  status: "activa" | "ofrecida" | "resuelta" | "cancelada";
  offered_at: string | null;
  created_at: string;
};

export const CAMPAIGN_TYPES = ["recall", "reactivacion", "recordatorio", "lista_espera", "no_show", "encuesta", "personalizada", "audiencia"] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

/**
 * Un turno cuenta para la campaña si se sacó dentro de estos días desde el mensaje (con Sofi, en el
 * panel o por teléfono). Hasta el 24/11/2026 contaba cualquier turno posterior, sin límite.
 */
export const ATTRIBUTION_DAYS = 14;

/** Las que pueden correr solas. La lista de espera no: avisa sola cuando se libera un turno. */
export const AUTO_CAMPAIGN_TYPES = ["recordatorio", "no_show", "encuesta", "recall", "reactivacion"] as const satisfies readonly CampaignType[];
export type AutoCampaignType = (typeof AUTO_CAMPAIGN_TYPES)[number];

export type Campaign = {
  id: string;
  clinic_id: string;
  name: string;
  type: CampaignType;
  template_name: string;
  template_language: string;
  goal: string | null;
  /** Mensaje propio con {nombre} y {detalle} (por WAHA y desde el WhatsApp de la clínica); null = el sugerido. */
  message: string | null;
  /** borrador = lista para revisar · enviando = en curso (quedan pendientes) · finalizada = enviada a todos. */
  status: "borrador" | "enviando" | "finalizada";
  /** La creó la tarea programada (no un borrador del equipo). */
  automatic: boolean;
  /** Campañas de una audiencia propia: la audiencia guardada y sus reglas al crearla (las que valen). */
  audience_id: string | null;
  audience_rules: unknown;
  /** Mensajes por paciente como máximo, contando el primero (secuencia). */
  max_messages: number;
  /** La secuencia se corta si el paciente responde / saca turno (la baja corta siempre). */
  stop_on_reply: boolean;
  stop_on_booking: boolean;
  /** Piloto: solo los primeros N reciben el mensaje hasta que el equipo decida seguir (null = sin piloto). */
  pilot_size: number | null;
  created_at: string;
  sent_at: string | null;
};

export type ScheduleBlock = {
  id: string;
  clinic_id: string;
  professional_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  created_at: string;
  /** «sc:…» si vino de Smile Connect; «feriado:AAAA-MM-DD» si es un feriado nacional cargado. */
  external_id?: string | null;
};

export type CampaignRecipient = {
  id: string;
  campaign_id: string;
  patient_id: string;
  /** excluido = lo quitó el equipo, o dejó de cumplir las condiciones (el motivo queda en error). */
  status: "pendiente" | "enviado" | "error" | "respondio" | "agendo" | "excluido";
  elevenlabs_conversation_id: string | null;
  error: string | null;
  sent_at: string | null;
  detail: string | null;
  context: string | null;
  /** Precio de referencia del turno que se le ofrece (null si la prestación no tiene precio). */
  value: string | null;
  /** Lo envió el equipo desde su WhatsApp (chat abierto desde el panel con el mensaje escrito). */
  manual: boolean;
  created_at: string;
  /** Secuencia: mensajes recibidos, cuándo toca el próximo paso y por qué se cortó. */
  messages_sent: number;
  last_message_at: string | null;
  next_step_at: string | null;
  sequence_stopped: string | null;
  /** Lo que marcó el equipo de un envío desde su WhatsApp (la respuesta no le llega a Sofi). */
  outcome: "respondio" | "no_interesa" | "baja" | null;
};
