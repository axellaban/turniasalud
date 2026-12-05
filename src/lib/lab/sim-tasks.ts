// Los pedidos al equipo en el simulador del laboratorio: un registro por charla que responde como el servidor
// (src/lib/agent/service.ts). Mejora del laboratorio 05687f00: la respuesta fija de anular_tarea decía «ok» con
// «anuladas: []», y Sofi anulaba y volvía a crear un pedido creyendo que la anulación había funcionado.

import {
  TASK_ALREADY_EXISTS, TASK_NO_CHANGES, TASK_NOT_FOUND, TASK_PICK_ONE, TASK_UPDATED, TASK_VOIDED,
  VOID_ALREADY, VOID_DONE, VOID_NOT_FOUND, mergeTaskDetails, taskRequestKey,
} from "../agent/task-requests";

type SimTask = { tarea_id: string; tipo: string; prioridad: string; titulo: string; detalle: string | null; key: string; anulada: boolean };

/** Los pedidos que se crearon en la charla simulada (también los del historial del caso), por tarea_id. */
export type SimTasks = Map<string, SimTask>;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const shown = (t: SimTask) => ({ tarea_id: t.tarea_id, tipo: t.tipo, prioridad: t.prioridad, titulo: t.titulo, detalle: t.detalle, estado: t.anulada ? "anulada" : "abierta" });

/**
 * crear_tarea, actualizar_tarea y anular_tarea en la charla simulada. Devuelve la respuesta que daría el servidor
 * (null para las demás herramientas). crear_tarea usa la respuesta fija del caso (o la general) para el tarea_id y
 * el mensaje. Puro salvo el registro.
 */
export function simulateTaskTool(tool: string, params: Record<string, unknown>, fixed: unknown, tasks: SimTasks): unknown {
  if (tool === "crear_tarea") return createSimTask(params, fixed, tasks);
  if (tool === "actualizar_tarea") return updateSimTask(params, tasks);
  if (tool === "anular_tarea") return voidSimTask(params, tasks);
  return null;
}

function createSimTask(params: Record<string, unknown>, fixed: unknown, tasks: SimTasks): unknown {
  const r = fixed && typeof fixed === "object" && !Array.isArray(fixed) ? (fixed as Record<string, unknown>) : null;
  if (!r || r.ok !== true) return fixed;
  const tipo = str(params.tipo) || "otro";
  const key = taskRequestKey(tipo, str(params.titulo));
  const same = [...tasks.values()].find((t) => t.key === key && !t.anulada);
  if (same) {
    same.detalle = mergeTaskDetails(same.detalle, str(params.detalle));
    return { ok: true, tarea_id: same.tarea_id, estado: "ya_existia", tarea: shown(same), mensaje: TASK_ALREADY_EXISTS };
  }
  // La respuesta fija repite el mismo tarea_id: cada pedido distinto lleva el suyo, como en el servidor.
  const base = str(r.tarea_id) || "tarea-simulada";
  let id = base;
  for (let n = 2; tasks.has(id); n++) id = `${base}-${n}`;
  tasks.set(id, { tarea_id: id, tipo, prioridad: str(params.prioridad) || (tipo === "urgencia" ? "urgente" : "normal"), titulo: str(params.titulo), detalle: str(params.detalle) || null, key, anulada: false });
  return { ...r, tarea_id: id, estado: "creada" };
}

function updateSimTask(params: Record<string, unknown>, tasks: SimTasks): unknown {
  const id = str(params.tarea_id);
  let target: SimTask | undefined;
  if (id) target = tasks.get(id);
  else {
    const open = [...tasks.values()].filter((t) => !t.anulada);
    if (open.length > 1) return { ok: false, estado: "elegir", error: TASK_PICK_ONE, pedidos: open.map(shown) };
    target = open[0];
  }
  if (!target) return { ok: false, estado: "no_encontrada", error: TASK_NOT_FOUND };
  if (target.anulada) return { ok: false, estado: "anulada", error: TASK_VOIDED, tarea: shown(target) };
  const agregar = str(params.agregar).trim();
  const titulo = str(params.titulo).trim();
  const prioridad = str(params.prioridad).trim();
  if (!agregar && !titulo && !prioridad) return { ok: false, estado: "sin_cambios", error: TASK_NO_CHANGES, tarea: shown(target) };
  target.detalle = mergeTaskDetails(target.detalle, agregar);
  if (titulo) target.titulo = titulo;
  if (prioridad) target.prioridad = prioridad;
  return { ok: true, estado: "actualizada", tarea: shown(target), mensaje: TASK_UPDATED };
}

function voidSimTask(params: Record<string, unknown>, tasks: SimTasks): unknown {
  const id = str(params.tarea_id);
  const own = id ? [tasks.get(id)].filter((t): t is SimTask => Boolean(t)) : [...tasks.values()];
  if (!own.length) return { ok: false, estado: "no_encontrada", anuladas: [], error: VOID_NOT_FOUND };
  const active = own.filter((t) => !t.anulada);
  if (!active.length) return { ok: true, estado: "ya_anulada", anuladas: [], ya_anuladas: own.map(shown), mensaje: VOID_ALREADY };
  for (const t of active) t.anulada = true;
  return { ok: true, estado: "anulada", anuladas: active.map((t) => ({ tarea_id: t.tarea_id, titulo: t.titulo, estado: "anulada" })), mensaje: VOID_DONE(active.length) };
}

/** Los pedidos que el caso ya trae creados en su historial (crear_tarea con su respuesta). Puro salvo el registro. */
export function rememberHistoryTasks(
  history: Array<{ tool_calls?: Array<{ request_id?: string; tool_name?: string; params_as_json?: string }>; tool_results?: Array<{ request_id?: string; tool_name?: string; result_value?: string }> }>,
  tasks: SimTasks,
): void {
  for (const h of history) {
    for (const r of h.tool_results ?? []) {
      if (r.tool_name !== "crear_tarea" && r.tool_name !== "anular_tarea" && r.tool_name !== "actualizar_tarea") continue;
      const call = (h.tool_calls ?? []).find((c) => c.request_id && c.request_id === r.request_id) ?? (h.tool_calls ?? []).find((c) => c.tool_name === r.tool_name);
      let params: Record<string, unknown> = {};
      let result: unknown = null;
      try { params = JSON.parse(call?.params_as_json ?? "{}"); } catch { /* sin parámetros */ }
      try { result = JSON.parse(r.result_value ?? "null"); } catch { /* texto */ }
      if (r.tool_name === "crear_tarea") {
        const res = result && typeof result === "object" ? (result as Record<string, unknown>) : null;
        const id = str(res?.tarea_id);
        if (res?.ok === true && id && !tasks.has(id)) {
          const tipo = str(params.tipo) || "otro";
          tasks.set(id, { tarea_id: id, tipo, prioridad: str(params.prioridad) || "normal", titulo: str(params.titulo), detalle: str(params.detalle) || null, key: taskRequestKey(tipo, str(params.titulo)), anulada: false });
        }
      } else {
        simulateTaskTool(r.tool_name, params, null, tasks);
      }
    }
  }
}
