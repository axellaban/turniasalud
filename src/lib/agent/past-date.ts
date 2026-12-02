// buscar_paciente con una fecha de turno que ya pasó (casi siempre, el año equivocado).

/** El aviso del servidor ante una fecha de turno pasada. Puro (buscar_paciente y el simulador del laboratorio). */
export function pastAppointmentDate(date: string, today: string): { ok: true; encontrado: null; mensaje: string } {
  const [, m, d] = date.split("-").map(Number);
  const year = Number(today.slice(0, 4));
  const sameDay = (y: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const next = sameDay(year) >= today ? sameDay(year) : sameDay(year + 1);
  return {
    ok: true,
    encontrado: null,
    mensaje: `La fecha ${date} ya pasó: seguramente el año está mal. Volvé a buscar con ${next} (o con la próxima fecha del día de la semana que dijo el paciente). No le digas que no encontraste el turno por la fecha.`,
  };
}
