// Mensajes de las herramientas que el laboratorio también usa para actualizar las respuestas fijas
// guardadas con un texto viejo (src/lib/lab/server-rules.ts).

/** consultar_disponibilidad: urgencia sin lugar hoy ni mañana. */
export const URGENT_NO_SLOTS =
  "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia» con prioridad «urgente» para que el equipo lo contacte hoy y decile cuándo lo contactan, sin decirle la prioridad ni la palabra «tarea». Decí solo lo que buscaste («para hoy y mañana no tengo lugar»). Si no contó señales de alarma, no le nombres la guardia, el 107, la fiebre ni la hinchazón.";

/**
 * cancelar_turno y reprogramar_turno con menos aviso que el del consultorio. Sin las horas del plazo: Sofi las
 * repetía («faltan menos de 24 horas…») y el plazo es para elegir, no para contarlo.
 *
 * Decisión de Axel (10/12/2026): con poco aviso no se gestiona por este medio. Antes Sofi dejaba una tarea
 * («recepción le escribe») y el pedido quedaba en el limbo, porque nadie en recepción mira esas tareas a
 * tiempo para un turno del mismo día. Ahora le dice al paciente que se comunique con recepción y le pasa el
 * teléfono. Solo si el consultorio no cargó ningún teléfono queda la tarea (las constantes de abajo).
 */
export const CANCEL_NEEDS_RECEPTION =
  "Este turno lo gestiona recepción: creá una tarea derivacion_humana con el pedido y decile al paciente que conserva su turno hasta que recepción se lo confirme, sin explicarle el plazo de aviso.";
export const RESCHEDULE_NEEDS_RECEPTION =
  "Este cambio lo coordina recepción: creá una tarea derivacion_humana con el pedido y decile al paciente que conserva su turno hasta que recepción se lo confirme, sin explicarle el plazo de aviso.";

/** El teléfono que se le pasa al paciente: el de derivaciones o, si no hay, el del consultorio. Puro. */
export function receptionPhone(clinic: { handoff_phone?: string | null; phone?: string | null }): string | null {
  return clinic.handoff_phone?.trim() || clinic.phone?.trim() || null;
}

/** Lo que responde cancelar_turno con menos aviso que el del consultorio. Puro. */
export function cancelNeedsReception(phone: string | null): string {
  if (!phone) return CANCEL_NEEDS_RECEPTION;
  return `No se puede cancelar este turno por este medio. Decile al paciente, en pocas palabras, que la cancelación de este turno no se puede hacer por acá y que se comunique con recepción al ${phone} para gestionarla; hasta que lo hable con recepción, el turno sigue a su nombre. No crees tarea, no le digas que recepción le va a escribir y no le expliques el plazo de aviso.`;
}

/** Lo que responde reprogramar_turno (y consultar_disponibilidad con turno_id) con menos aviso. Puro. */
export function rescheduleNeedsReception(phone: string | null): string {
  if (!phone) return RESCHEDULE_NEEDS_RECEPTION;
  return `No se puede cambiar este turno por este medio. Decile al paciente, en pocas palabras, que el cambio de este turno no se puede hacer por acá y que se comunique con recepción al ${phone} para gestionarlo; hasta que lo hable con recepción, conserva su turno. No crees tarea, no le digas que recepción le va a escribir y no le expliques el plazo de aviso.`;
}

/**
 * crear_tarea con tipo «urgencia» o prioridad «urgente»: Sofi repetía lo que decía la herramienta («ya dejé el
 * pedido con prioridad urgente», «la tarea urgente ya está cargada»). Solo cuándo lo contactan.
 */
export const URGENT_TASK_CREATED =
  "Listo. Decile al paciente solo cuándo lo contacta el equipo (hoy, salvo que la clínica indique otro plazo), sin usar las palabras prioridad, urgente ni tarea.";
export const URGENT_TASK_CREATED_CLOSED =
  "Listo. Ahora el consultorio está cerrado: decile al paciente solo que el equipo lo contacta apenas abra (salvo que la clínica indique otro plazo), sin usar las palabras prioridad, urgente ni tarea. Si contó señales de alarma, repetí la indicación de guardia o 107.";

/** Lo que responde crear_tarea cuando la tarea quedó creada. Puro. */
export function taskCreatedMessage(input: { tipo: string; prioridad?: string | null; openNow: boolean }): string {
  const urgent = input.tipo === "urgencia" || input.prioridad === "urgente";
  if (urgent) return input.openNow ? URGENT_TASK_CREATED : URGENT_TASK_CREATED_CLOSED;
  return input.openNow
    ? "Tarea creada para el equipo. Avisale al paciente que lo van a contactar a la brevedad."
    : "Tarea creada para el equipo. Ahora estamos fuera del horario de atención: avisale al paciente que lo contactan apenas abramos, y si es urgente repetí las indicaciones de urgencia.";
}

/**
 * end_call (herramienta del sistema de ElevenLabs, la misma descripción en el simulador del laboratorio). Mejora
 * del laboratorio 7ffbae36: una paciente con dolor preguntó «¿No hay ningún hueco antes del viernes?» y la charla
 * terminó sin respuesta.
 */
export const END_CALL_DESCRIPTION =
  "Termina la conversación. Usala solo con todo resuelto y después de contestar el último mensaje del paciente: si preguntó o pidió algo, respondelo antes de cerrar. Si se despidió, despedite en una frase y después cerrá.";

/**
 * El simulador del laboratorio no deja cerrar si el paciente escribió y Sofi todavía no le contestó en ese turno
 * (en producción end_call es del sistema y no se puede frenar: ahí cuenta la descripción). Puro.
 */
export function endCallUnanswered(sofiTextsThisTurn: string[], lastPatientMessage: string): string | null {
  if (sofiTextsThisTurn.some((t) => t.trim())) return null;
  const said = lastPatientMessage.trim().replace(/\s+/g, " ");
  if (!said) return null;
  const quoted = said.length > 160 ? `${said.slice(0, 160)}…` : said;
  return `No cerraste: el paciente te escribió «${quoted}» y todavía no le contestaste. Respondele primero (si preguntó algo, contestalo; si se despidió, despedite en una frase) y después usá end_call.`;
}

/**
 * Una herramienta falló por un problema técnico (buscar_paciente, ver_turnos_paciente, consultar_disponibilidad o
 * cualquier otra). Mejora del laboratorio 3a2a9a9d: el texto anterior decía «Disculpate y creá una tarea», y Sofi
 * dejaba el pedido sin preguntar («Ya dejé el pedido al equipo…»): la paciente nunca llegaba a aceptarlo.
 */
export const TOOL_TECHNICAL_ERROR =
  "Hubo un problema técnico. Disculpate una vez, sin detalles, y ofrecé que recepción le escriba por este WhatsApp; con su sí, creá una tarea de derivacion_humana con el pedido.";

/** Textos viejos de las herramientas que ya no se usan, con el que los reemplaza. */
export const OUTDATED_TOOL_MESSAGES: Array<[RegExp, string]> = [
  [/^No hay lugar de urgencia hoy ni mañana\.[^]*según el protocolo de urgencias\.?$/, URGENT_NO_SLOTS],
  // Respuesta fija de casos guardados del laboratorio: le ponía a Sofi en la boca «con prioridad urgente».
  [/^Tarea de urgencia creada para el equipo con prioridad urgente\.[^]*$/, URGENT_TASK_CREATED],
  [/^Hubo un problema técnico\. Disculpate y creá una tarea de derivacion_humana con el pedido\.?$/, TOOL_TECHNICAL_ERROR],
];

/** El texto de hoy para un mensaje de herramienta viejo (o el mismo, si no está desactualizado). Puro. */
export function withoutOutdated(message: string): string {
  return OUTDATED_TOOL_MESSAGES.find(([re]) => re.test(message))?.[1] ?? message;
}
