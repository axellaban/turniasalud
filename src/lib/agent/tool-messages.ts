// Mensajes de las herramientas que el laboratorio también usa para actualizar las respuestas fijas
// guardadas con un texto viejo (src/lib/lab/server-rules.ts).

/** consultar_disponibilidad: urgencia sin lugar hoy ni mañana. */
export const URGENT_NO_SLOTS =
  "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia» con prioridad «urgente» para que el equipo lo contacte hoy y decile cuándo lo contactan, sin decirle la prioridad ni la palabra «tarea». Decí solo lo que buscaste («para hoy y mañana no tengo lugar»). Si no contó señales de alarma, no le nombres la guardia, el 107, la fiebre ni la hinchazón.";

/**
 * cancelar_turno y reprogramar_turno con menos aviso que el del consultorio: lo gestiona recepción. Sin las
 * horas del plazo: Sofi las repetía («faltan menos de 24 horas…») y el plazo es para elegir, no para contarlo.
 */
export const CANCEL_NEEDS_RECEPTION =
  "Este turno lo gestiona recepción: creá una tarea derivacion_humana con el pedido y decile al paciente que conserva su turno hasta que recepción se lo confirme, sin explicarle el plazo de aviso.";
export const RESCHEDULE_NEEDS_RECEPTION =
  "Este cambio lo coordina recepción: creá una tarea derivacion_humana con el pedido y decile al paciente que conserva su turno hasta que recepción se lo confirme, sin explicarle el plazo de aviso.";

/** Textos viejos de las herramientas que ya no se usan, con el que los reemplaza. */
export const OUTDATED_TOOL_MESSAGES: Array<[RegExp, string]> = [
  [/^No hay lugar de urgencia hoy ni mañana\.[^]*según el protocolo de urgencias\.?$/, URGENT_NO_SLOTS],
];
