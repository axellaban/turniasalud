// Los pedidos al equipo (crear_tarea, actualizar_tarea, anular_tarea): textos y reglas que usan el servidor y el
// simulador del laboratorio. Mejora del laboratorio 05687f00: al recibir un dato nuevo, Sofi anulaba el pedido y
// lo volvía a crear aunque la herramienta no confirmaba ninguna anulación («ok», «anuladas: []»), y podían quedar
// pedidos repetidos o instrucciones viejas activas. Puro.

/** La clave de un pedido dentro de una charla: mismo tipo y mismo título (sin tildes, mayúsculas ni signos). */
export function taskRequestKey(tipo: string, titulo: string): string {
  const title = titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 200);
  return `${tipo}:${title}`;
}

/** El detalle con lo nuevo sumado al final (si ya estaba, queda igual). */
export function mergeTaskDetails(current: string | null | undefined, added: string | null | undefined): string | null {
  const extra = (added ?? "").trim();
  const base = (current ?? "").trim();
  if (!extra) return base || null;
  const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ");
  if (plain(base).includes(plain(extra))) return base || null;
  return base ? `${base}\n${extra}` : extra;
}

export type TaskState = "abierta" | "en_curso" | "resuelta" | "anulada";

/** Lo que quedó guardado de un pedido, como lo ve Sofi. */
export function persistedTask(t: { id: string; type: string; priority: string; title: string; details: string | null; status: string; voided_at?: string | Date | null }) {
  return {
    tarea_id: t.id,
    tipo: t.type,
    prioridad: t.priority,
    titulo: t.title,
    detalle: t.details,
    estado: (t.voided_at ? "anulada" : t.status) as TaskState,
  };
}

export const TASK_ALREADY_EXISTS =
  "Ese pedido ya estaba creado en esta charla (mismo tarea_id): no se duplicó. Los datos nuevos que mandaste quedaron sumados al detalle. Para otros cambios usá actualizar_tarea; no lo anules para crearlo de nuevo.";
export const TASK_UPDATED =
  "El mismo pedido quedó actualizado (mismo tarea_id) con lo que figura en «tarea». Decíselo en una línea, sin decir que creaste otro.";
export const TASK_NOT_FOUND =
  "No encontré ese pedido en esta charla (solo se cambian los que hiciste acá). Revisá el tarea_id que devolvió crear_tarea antes de crear otro, y no digas que lo actualizaste ni que lo anulaste.";
export const TASK_PICK_ONE = "Hay varios pedidos abiertos en esta charla: mandá el tarea_id del que querés actualizar (están en «pedidos»).";
export const TASK_VOIDED = "Ese pedido quedó sin efecto: si el paciente lo vuelve a necesitar, creá uno nuevo con crear_tarea.";
export const TASK_RESOLVED = "El equipo ya resolvió ese pedido: si hay algo nuevo, creá otro con crear_tarea.";
export const TASK_NO_CHANGES = "No mandaste ningún cambio: usá agregar (datos nuevos, preferencias o un cambio de idea), titulo o prioridad.";

export const VOID_DONE = (n: number) =>
  `${n === 1 ? "El pedido quedó" : `Los ${n} pedidos quedaron`} sin efecto en el panel del consultorio. Decíselo en una línea, sin decir que avisaste a nadie más.`;
export const VOID_ALREADY =
  "Ese pedido ya estaba sin efecto desde antes: no se anuló ahora. Si el paciente pregunta, decile que no está activo.";
export const VOID_NOT_FOUND =
  "No hay pedidos de esta charla para anular (solo se pueden anular los que hiciste en esta misma charla). No digas que lo anulaste: si hace falta, ofrecé avisarle a recepción con crear_tarea.";
