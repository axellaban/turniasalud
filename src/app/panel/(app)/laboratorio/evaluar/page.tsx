import type { Metadata } from "next";
import Link from "next/link";
import { Card, Empty, Field, Notice, inputClass, secondaryButtonClass } from "@/components/ui";
import { getPanelClinic, requireAdmin } from "@/lib/panel-clinic";
import { pendingWork, subscriptionPrompt } from "@/lib/lab/external";
import { labRuns } from "@/lib/lab/panel";
import { formatDateTime } from "@/lib/time";
import { labApplySubscription } from "../../../lab-actions";
import { CopyBox } from "../copy-box";
import { LabForm } from "../lab-form";
import { LabHeader } from "../lab-ui";

export const metadata: Metadata = { title: "Evaluar · Laboratorio de Sofi" };
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Regla (src/lib/lab/policy.ts): el laboratorio no usa la API con clave. Evaluar se hace con la suscripción:
// se copia el pedido, se pega en Claude o ChatGPT y se pega acá la respuesta. Sin claves.
const BATCH_SIZES = [8, 20, 40, 100];

export default async function EvaluatePage({ searchParams }: PageProps<"/panel/laboratorio/evaluar">) {
  await requireAdmin();
  const { tanda } = await searchParams;
  const requested = typeof tanda === "string" ? Number(tanda) : 100;
  const batchSize = BATCH_SIZES.includes(requested) ? requested : 100;
  const clinic = await getPanelClinic();
  const [work, runs] = await Promise.all([
    pendingWork({ clinicId: clinic.id, simulaciones: batchSize, reales: 4, propuestasSoloAlFinal: true }),
    labRuns(clinic.id),
  ]);
  const active = runs.filter((run) => ["corriendo", "puntuando"].includes(run.status));
  const total = work.simulaciones.length + work.charlas_reales.length + work.propuestas.length;
  return (
    <>
      <LabHeader
        current="/panel/laboratorio/evaluar"
        title="Evaluar con tu suscripción"
        description="El simulador corre las charlas con Haiku (centavos, con tope) y la evaluación la hace tu Claude o tu ChatGPT con la suscripción, sin API: copiás el pedido, lo pegás en el chat y pegás acá la respuesta. ElevenLabs no se usa para pruebas."
      />
      {active.length > 0 && <Card className="mb-5">
        <h2 className="font-semibold text-brand-950">Avance de las corridas</h2>
        <p className="mt-1 text-sm text-brand-900/70">Cada evaluación cargada queda guardada. El puntaje final aparece al completar la corrida.</p>
        <ul className="mt-3 space-y-3">
          {active.map((run) => <li key={run.id}>
            <Link href={`/panel/laboratorio/corridas/${run.id}`} className="text-sm font-medium text-brand-700 hover:underline">
              {run.label} · {formatDateTime(run.created_at, clinic.timezone)}
            </Link>
            <p className="text-sm text-brand-900/80">
              {run.evaluated_count} de {run.result_count} evaluadas · {run.pending_evaluations} pendientes de evaluación
              {run.pending_simulations > 0 && ` · ${run.pending_simulations} por simular`}
              {run.skipped_count > 0 && ` · ${run.skipped_count} sin evaluación por error u omisión`}
            </p>
            <progress aria-label={`Evaluaciones de la corrida del ${formatDateTime(run.created_at, clinic.timezone)}`} value={run.evaluated_count} max={run.result_count || 1} className="mt-1 h-2 w-full accent-brand-600" />
          </li>)}
        </ul>
      </Card>}
      {!total ? (
        <Empty>No hay nada para evaluar. Las charlas aparecen acá cuando el simulador termina una batería, un experimento o «Jugar de paciente», y las charlas reales cuando se cierran.</Empty>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <h2 className="font-semibold text-brand-950">1. Copiá el pedido</h2>
            <form method="get" className="my-3 flex flex-wrap items-end gap-2">
              <Field label="Simulaciones por pedido">
                <select name="tanda" defaultValue={batchSize} className={inputClass}>
                  {BATCH_SIZES.map((size) => <option key={size} value={size}>Hasta {size}</option>)}
                </select>
              </Field>
              <button className={secondaryButtonClass}>Aplicar tamaño</button>
            </form>
            <p className="mt-1 text-sm text-brand-900/70">
              Esta tanda: {work.simulaciones.length} simulaciones, {work.charlas_reales.length} charlas reales
              {work.propuestas.length ? ` y propuestas de mejora` : ""}.
              {work.quedan.simulaciones + work.quedan.charlas_reales > 0 && ` Después quedan ${work.quedan.simulaciones + work.quedan.charlas_reales} más: van en la tanda siguiente.`}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-950">
              Total pendiente de evaluación: {work.simulaciones.length + work.quedan.simulaciones} simulaciones.
            </p>
            <p className="mt-2 text-sm text-brand-900/70">
              Pegalo en <strong>claude.ai</strong> o <strong>chatgpt.com</strong>, con tu cuenta, en un chat nuevo. Las charlas reales van sin teléfonos ni mails.
            </p>
            <div className="mt-3">
              <CopyBox text={subscriptionPrompt(work)} downloadName="turnia-pedido-evaluacion.txt" />
              <p className="mt-2 text-sm text-brand-900/70">También podés descargar el pedido y adjuntarlo al chat. Si la respuesta se corta, elegí un tamaño menor; lo que ya cargaste queda guardado.</p>
            </div>
          </Card>
          <Card>
            <h2 className="font-semibold text-brand-950">2. Pegá la respuesta</h2>
            <LabForm action={labApplySubscription} submit="Cargar la evaluación" pending="Guardando y calculando el puntaje…" className="mt-3 space-y-3">
              <Field label="¿Quién evaluó?">
                <select name="evaluador" className={inputClass} defaultValue="Claude">
                  <option>Claude</option>
                  <option>ChatGPT</option>
                </select>
              </Field>
              <Field label="La respuesta del chat" hint="Pegala entera: el panel busca el bloque JSON.">
                <textarea name="respuesta" rows={12} required className={`${inputClass} font-mono text-xs`} />
              </Field>
            </LabForm>
            <Notice className="mt-4">
              El puntaje lo calcula el panel, con los mismos pesos y controles automáticos de siempre. Lo ya evaluado no se pisa.
            </Notice>
          </Card>
        </div>
      )}
    </>
  );
}
