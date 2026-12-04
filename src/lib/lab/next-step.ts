// Qué hay que hacer con cada mejora del laboratorio, en palabras del panel. Puro: se prueba sin base.
//
// Una mejora «aprobada» de herramienta o configuración no está en Sofi: falta programarla. El panel lo dice
// así y da el pedido listo para pegar en Claude Code; cuando el cambio está publicado, se marca como hecha.

import type { LabProposal } from "./proposals";

export type StepTone = "blue" | "yellow" | "green" | "gray" | "red";
export type NextStep = { label: string; tone: StepTone; text: string };

const needsCode = (p: Pick<LabProposal, "layer">) => p.layer === "herramienta" || p.layer === "configuracion";

/** La etiqueta del estado, más precisa que el estado guardado: «Aprobada» de código es «Falta programar». */
export function statusLabel(p: Pick<LabProposal, "status" | "layer">): { label: string; tone: StepTone } {
  switch (p.status) {
    case "pendiente":
      return { label: "Espera su sí", tone: "blue" };
    case "probando":
      return { label: "Probando", tone: "yellow" };
    case "aprobada":
      return needsCode(p) ? { label: "Falta programar", tone: "yellow" } : { label: "Publicándose", tone: "green" };
    case "aplicada":
      return { label: "En Sofi", tone: "green" };
    case "rechazada":
      return { label: "Rechazada", tone: "gray" };
    default:
      return { label: "No aplica", tone: "gray" };
  }
}

/**
 * El próximo paso de una mejora. `patchProblem`: por qué el cambio de prompt ya no se puede aplicar sobre el
 * prompt de hoy (null si se puede).
 */
export function nextStep(
  p: Pick<LabProposal, "status" | "layer" | "experiment_run_id" | "analysis">,
  opts: { patchProblem?: string | null; experimentReady?: boolean } = {},
): NextStep {
  const label = statusLabel(p);
  if (p.status === "aplicada") return { ...label, text: needsCode(p) ? "Ya está programada y publicada. Nada más que hacer." : "Sofi ya la usa. Nada más que hacer; si da peor, se puede quitar." };
  if (p.status === "rechazada" || p.status === "no_aplica") return { ...label, text: "Descartada. Queda en Criterios para no volver a proponerla." };
  if (p.status === "aprobada") {
    return needsCode(p)
      ? { ...label, text: "Todavía no está en Sofi: hay que programarla. Copiá el pedido de abajo y pegalo en Claude Code (en el repositorio turniasalud). Cuando el cambio esté publicado, tocá «Ya está programada»." }
      : { ...label, text: "Se está publicando en Sofi. En unos minutos pasa a «En Sofi» sola." };
  }
  if (p.status === "probando") return { ...label, text: "Se está probando contra la versión actual. Cuando las dos corridas estén simuladas, evaluá las charlas en la pestaña Evaluar para ver el resultado." };
  // pendiente
  if (p.layer === "prompt") {
    if (opts.patchProblem) return { label: "Ya no encaja", tone: "red", text: `No se puede aplicar: ${opts.patchProblem} Rechazala y, si la idea sigue valiendo, pedí una versión nueva en la pestaña Evaluar.` };
    if (!p.experiment_run_id) return { ...label, text: "Probala en el laboratorio (botón de abajo): corre la versión actual contra la variante con los mismos casos. Después evaluá las charlas en Evaluar." };
    if (!opts.experimentReady) return { ...label, tone: "yellow", text: "El experimento espera la evaluación: evaluá sus charlas en la pestaña Evaluar." };
    const r = p.analysis?.resultado;
    if (r === "gana") return { ...label, tone: "green", text: "Ganó en el laboratorio: aprobala para publicarla en Sofi." };
    if (r === "pierde") return { ...label, tone: "red", text: "Perdió en el laboratorio: rechazala (o probá el intento siguiente, si se armó)." };
    return { ...label, text: "El experimento no mostró una diferencia clara. Decidí con el caso a caso, o probala de nuevo." };
  }
  if (p.layer === "consultorio") return { ...label, text: "Es una regla del consultorio: confirmala con el consultorio y aprobala para sumarla a sus instrucciones, o rechazala." };
  return { ...label, text: "Toca código o configuración. Si la querés, aprobala: queda en «Falta programar» con el pedido listo para Claude Code. Si no, rechazala." };
}

/** El pedido para pegar en Claude Code y que programe una mejora de herramienta o configuración. Puro. */
export function implementationPrompt(
  p: Pick<LabProposal, "id" | "title" | "why" | "change" | "evidence" | "layer" | "level" | "dimension">,
  clinicName: string,
): string {
  const evidence = p.evidence.length ? p.evidence.map((e) => `- «${e.cita}» (${e.fuente})`).join("\n") : "- (sin citas)";
  return `Implementá en el repositorio turniasalud una mejora que salió del Laboratorio de Sofi y que ya aprobamos.

Mejora: ${p.title}
Tipo: ${p.layer === "herramienta" ? "código de una herramienta de Sofi" : "configuración"} · nivel ${p.level}${p.dimension ? ` · ${p.dimension}` : ""}
Consultorio donde se vio: ${clinicName}
Id en el laboratorio: ${p.id}

Por qué:
${p.why}

Qué hay que cambiar:
${p.change.text ?? ""}

Evidencia (charlas del laboratorio o reales):
${evidence}

Cómo hacerlo:
1. Antes de tocar nada, leé AGENTS.md, PENDIENTES.md y PLAN_LABORATORIO_SOFI.md, y ubicá el código: las herramientas de Sofi están en src/lib/agent/tools.ts y la agenda en src/lib/calendar.
2. Revisá si ya está hecho, entero o en parte. Si ya está, decilo y no cambies nada.
3. Programá el cambio con sus tests (npm test, npm run typecheck y npm run lint en verde).
4. No uses la API de Claude ni ElevenLabs para probar a Sofi (regla de src/lib/lab/policy.ts).
5. Abrí un PR, contá qué cambió y cómo se prueba, y cuando esté publicado avisame para marcar la mejora como «Ya está programada» en Panel → Laboratorio → Mejoras.`;
}
