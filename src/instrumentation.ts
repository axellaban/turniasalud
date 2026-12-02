// Next llama a register() una vez cada vez que arranca una instancia del servidor
// (node_modules/next/dist/docs: instrumentation). En producción, la versión nueva publica
// a Sofi en ElevenLabs si su prompt, sus herramientas o su configuración cambiaron
// (src/lib/agent/auto-publish.ts). No frena el arranque: corre en segundo plano y,
// si falla, el cron de cada 10 minutos lo reintenta.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.VERCEL_ENV !== "production" && process.env.AGENT_AUTOPUBLISH !== "1") return;
  const { syncAgentsIfStale } = await import("./lib/agent/auto-publish");
  void syncAgentsIfStale("deploy").catch((e) =>
    console.error("Sofi: no se pudo publicar al arrancar", e instanceof Error ? e.message : e));
}
