// buscar_paciente con una fecha de turno que ya pasó: puede ser un turno que de verdad ya pasó (fue ayer) o
// el año mal escrito (dijo «el 15/1» y Sofi escribió el año en curso). Mejora del laboratorio 9be678f6: antes
// siempre sugería el año siguiente, y Sofi terminaba confirmando o cancelando turnos del 1/12 con el 1/12 ya
// pasado, o diciéndole al familiar que no lo encontró «con esa fecha».

/** Cuántos días van de `from` a `to` (claves AAAA-MM-DD). Puro. */
function daysBetween(from: string, to: string): number {
  const utc = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** Hasta cuántos días atrás un día pedido se toma como un turno que ya pasó (y no como un año mal escrito). */
export const RECENT_PAST_DAYS = 30;

/** Lo que dice la herramienta cuando el paciente habla de un turno que ya pasó. */
export const PAST_APPOINTMENT =
  "Ese turno ya pasó: decíselo al paciente y ofrecé uno nuevo. No lo busques con otro año ni lo confirmes, canceles o muevas.";

/** El aviso del servidor ante una fecha de turno pasada. Puro (buscar_paciente y el simulador del laboratorio). */
export function pastAppointmentDate(date: string, today: string): { ok: true; encontrado: null; ya_paso?: true; mensaje: string } {
  const [, m, d] = date.split("-").map(Number);
  const year = Number(today.slice(0, 4));
  const sameDay = (y: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  // El último día con ese día y mes que ya pasó (este año o el anterior): si fue hace poco, habla de ese turno.
  const lastOccurrence = sameDay(year) <= today ? sameDay(year) : sameDay(year - 1);
  const recent = (k: string) => k < today && daysBetween(k, today) <= RECENT_PAST_DAYS;
  if (recent(date) || recent(lastOccurrence)) {
    const day = recent(date) ? date : lastOccurrence;
    return { ok: true, encontrado: null, ya_paso: true, mensaje: `El ${day} ya pasó. ${PAST_APPOINTMENT}` };
  }
  // Si no, casi siempre es el año equivocado: el próximo día con ese día y mes.
  const next = sameDay(year) >= today ? sameDay(year) : sameDay(year + 1);
  return {
    ok: true,
    encontrado: null,
    mensaje: `La fecha ${date} ya pasó: seguramente el año está mal. Volvé a buscar con ${next} (o con la próxima fecha del día de la semana que dijo el paciente). No le digas que no encontraste el turno por la fecha.`,
  };
}
