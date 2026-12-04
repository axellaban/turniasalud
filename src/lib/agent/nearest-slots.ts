// Cuando el horario que pidió el paciente no tiene lugar («después de las 18», «a la mañana»), los turnos
// libres más cercanos a ese horario: así Sofi puede decir «a las 18 no tengo; lo más tarde es el jueves
// a las 17:30» en vez de solo «no hay». Lo usan consultar_disponibilidad (service.ts) y las respuestas
// fijas del laboratorio (lab/server-rules.ts). Puro.

import { timeToMinutes, zonedParts } from "../time";

const AFTERNOON_START_MIN = 13 * 60;

export type TimeWindow = { desde_hora?: string | null; hasta_hora?: string | null; franja?: string | null };

const minutes = (v: string | null | undefined) => {
  if (!v || !/^\d{1,2}(:\d{2})?$/.test(v)) return null;
  return timeToMinutes(v);
};

/** ¿Pidió un horario? (si no, no hay «más cercano» que buscar). */
export function hasTimeWindow(w: TimeWindow): boolean {
  return minutes(w.desde_hora) !== null || minutes(w.hasta_hora) !== null || w.franja === "manana" || w.franja === "tarde";
}

function bounds(w: TimeWindow): { from: number | null; to: number | null } {
  let from = minutes(w.desde_hora);
  let to = minutes(w.hasta_hora);
  if (w.franja === "tarde") from = Math.max(from ?? 0, AFTERNOON_START_MIN);
  if (w.franja === "manana") to = Math.min(to ?? 24 * 60, AFTERNOON_START_MIN - 1);
  return { from, to };
}

/**
 * ¿Algún horario de atención puede dar un turno en lo que pidió? Si no (pide después de las 18 y se atiende
 * hasta las 18), buscar más adelante no sirve: se ofrecen enseguida los más cercanos.
 */
export function windowReachable(blocks: Array<{ start_time: string; end_time: string }>, w: TimeWindow, durationMin: number): boolean {
  const { from, to } = bounds(w);
  return blocks.some((b) => {
    const lo = Math.max(timeToMinutes(b.start_time), from ?? 0);
    const hi = Math.min(timeToMinutes(b.end_time) - durationMin, to ?? 24 * 60);
    return lo <= hi;
  });
}

/** Cuántos minutos le falta a una hora del día para entrar en lo que pidió (0 si entra). */
export function windowDistance(minute: number, w: TimeWindow): number {
  const { from, to } = bounds(w);
  if (from !== null && minute < from) return from - minute;
  if (to !== null && minute > to) return minute - to;
  return 0;
}

/** Los n turnos más cercanos al horario pedido, el más cercano primero (a igual distancia, el más pronto). */
export function nearestToWindow<T>(slots: T[], startOf: (s: T) => number | null, w: TimeWindow, timeZone: string, n = 3): T[] {
  return slots
    .map((s) => {
      const t = startOf(s);
      if (t === null) return null;
      const p = zonedParts(new Date(t), timeZone);
      return { s, t, d: windowDistance(p.hour * 60 + p.minute, w) };
    })
    .filter((x): x is { s: T; t: number; d: number } => x !== null)
    .sort((a, b) => a.d - b.d || a.t - b.t)
    .slice(0, n)
    .map((x) => x.s);
}

/**
 * El texto para Sofi cuando ofrece los cercanos: en la misma respuesta, sin preguntar antes (mejora del
 * laboratorio 32c97e63). Si ese horario puede aparecer más adelante, cómo seguir buscando.
 */
export function nearestMessage(asked: string, later: { desde: string; hasta: string } | null = null): string {
  return `Con lo que pidió (${asked}) no hay turnos en las fechas buscadas. Decile que con esa condición no hay y ofrecé en la misma respuesta estos, que son los más cercanos (turnos_cercanos, el primero es el más cercano: «A esa hora no tengo; lo más cercano es…»), con día y hora. No le preguntes antes si quiere que busques otro horario.${
    later
      ? ` Si no le sirven y prefiere esperar a ese horario, buscá más adelante con desde=${later.desde} y hasta=${later.hasta}, con los mismos datos.`
      : " Si no le sirven, ofrecé buscar más adelante."
  }`;
}
