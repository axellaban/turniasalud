// Mensajes de las herramientas que el laboratorio también usa para actualizar las respuestas fijas
// guardadas con un texto viejo (src/lib/lab/server-rules.ts).

/** consultar_disponibilidad: urgencia sin lugar hoy ni mañana. */
export const URGENT_NO_SLOTS =
  "No hay lugar de urgencia hoy ni mañana. Creá una tarea de tipo «urgencia» con prioridad «urgente» para que el equipo lo contacte hoy y decile cuándo lo contactan, sin decirle la prioridad ni la palabra «tarea». Decí solo lo que buscaste («para hoy y mañana no tengo lugar»). Si no contó señales de alarma, no le nombres la guardia, el 107, la fiebre ni la hinchazón.";

/** Textos viejos de las herramientas que ya no se usan, con el que los reemplaza. */
export const OUTDATED_TOOL_MESSAGES: Array<[RegExp, string]> = [
  [/^No hay lugar de urgencia hoy ni mañana\.[^]*según el protocolo de urgencias\.?$/, URGENT_NO_SLOTS],
];
