import { describe, expect, it } from "vitest";
import { mergeTaskDetails, taskRequestKey } from "../agent/task-requests";
import { rememberHistoryTasks, simulateTaskTool, type SimTasks } from "./sim-tasks";

const created = { ok: true, tarea_id: "tarea-simulada", mensaje: "Tarea creada para el equipo." };

describe("pedidos al equipo (mejora 05687f00)", () => {
  it("la clave del pedido no depende de tildes, mayúsculas ni signos, y el detalle nuevo se suma una vez", () => {
    expect(taskRequestKey("receta", "Receta de Ibuprofeno.")).toBe(taskRequestKey("receta", "receta de ibuprofeno"));
    expect(taskRequestKey("receta", "Receta")).not.toBe(taskRequestKey("facturacion", "Receta"));
    expect(mergeTaskDetails("Medicación habitual", "Fue por la muela")).toBe("Medicación habitual\nFue por la muela");
    expect(mergeTaskDetails("Medicación habitual\nFue por la muela", "fue por la  muela")).toBe("Medicación habitual\nFue por la muela");
    expect(mergeTaskDetails(null, "")).toBeNull();
  });

  it("en el simulador, crear el mismo pedido devuelve el mismo y uno distinto lleva su propio tarea_id", () => {
    const tasks: SimTasks = new Map();
    const a = simulateTaskTool("crear_tarea", { tipo: "receta", titulo: "Receta de ibuprofeno" }, created, tasks);
    const b = simulateTaskTool("crear_tarea", { tipo: "receta", titulo: "receta de ibuprofeno", detalle: "Fue por la muela" }, created, tasks);
    const c = simulateTaskTool("crear_tarea", { tipo: "facturacion", titulo: "Factura" }, created, tasks);
    expect(a).toMatchObject({ ok: true, tarea_id: "tarea-simulada", estado: "creada" });
    expect(b).toMatchObject({ ok: true, tarea_id: "tarea-simulada", estado: "ya_existia", tarea: { detalle: "Fue por la muela" } });
    expect(c).toMatchObject({ ok: true, tarea_id: "tarea-simulada-2", estado: "creada" });
  });

  it("actualizar conserva el tarea_id; anular responde anulada, ya_anulada o no_encontrada (nunca ok con anuladas vacío)", () => {
    const tasks: SimTasks = new Map();
    expect(simulateTaskTool("anular_tarea", {}, null, tasks)).toMatchObject({ ok: false, estado: "no_encontrada", anuladas: [] });
    expect(simulateTaskTool("actualizar_tarea", { agregar: "x" }, null, tasks)).toMatchObject({ ok: false, estado: "no_encontrada" });
    simulateTaskTool("crear_tarea", { tipo: "receta", titulo: "Receta" }, created, tasks);
    expect(simulateTaskTool("actualizar_tarea", { agregar: "Hace 3 semanas" }, null, tasks)).toMatchObject({
      ok: true, estado: "actualizada", tarea: { tarea_id: "tarea-simulada", detalle: "Hace 3 semanas" },
    });
    expect(simulateTaskTool("anular_tarea", { tarea_id: "tarea-simulada" }, null, tasks)).toMatchObject({ ok: true, estado: "anulada", anuladas: [{ tarea_id: "tarea-simulada" }] });
    expect(simulateTaskTool("anular_tarea", { tarea_id: "tarea-simulada" }, null, tasks)).toMatchObject({ ok: true, estado: "ya_anulada", anuladas: [] });
    expect(simulateTaskTool("actualizar_tarea", { tarea_id: "tarea-simulada", agregar: "x" }, null, tasks)).toMatchObject({ ok: false, estado: "anulada" });
    expect(simulateTaskTool("consultar_disponibilidad", {}, { ok: true }, tasks)).toBeNull();
  });

  it("toma los pedidos que el caso ya trae en su historial", () => {
    const tasks: SimTasks = new Map();
    rememberHistoryTasks([{
      tool_calls: [{ request_id: "r1", tool_name: "crear_tarea", params_as_json: JSON.stringify({ tipo: "consulta_clinica", titulo: "Duda para el doctor" }) }],
      tool_results: [{ request_id: "r1", tool_name: "crear_tarea", result_value: JSON.stringify({ ok: true, tarea_id: "tarea-simulada-11" }) }],
    }], tasks);
    expect(simulateTaskTool("anular_tarea", {}, null, tasks)).toMatchObject({ ok: true, estado: "anulada", anuladas: [{ tarea_id: "tarea-simulada-11", titulo: "Duda para el doctor" }] });
  });
});
