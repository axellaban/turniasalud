# Revisión de costos de Neon y Vercel — 14/12/2026

> **Actualización posterior, 14/12 por la noche:** Turnia ya migró a Supabase Free, sin contratar un plan nuevo. Mindlin queda en Neon Launch. Los importes y proyecciones de abajo son la medición previa al corte: no constituyen consumo posterior ni un cargo nuevo. El acumulado de Neon no se reintegra; la base antigua de Turnia se conserva para recuperación y aún ocupa almacenamiento. Revisar consumo residual y egreso/crecimiento de Supabase tras unos días. Vercel Pro continúa igual. Detalle: [migración completada](MIGRACION_BASE_GRATUITA_2026-12-14.md).


Revisión de solo lectura solicitada por Axel. No se migró ni se cambió ningún plan, compute o base. Datos de las consolas autenticadas y de la API de Vercel; los proveedores advierten una demora de hasta una hora.

## Neon: instalación compartida

- Organización `org-steep-term-73880158`, integración Vercel `icfg_NtoOR4Y5MhCfzGCD8VdpNkOn`, plan `Launch` (`launch_v3`). Cobrado por Vercel, separado del abono/los créditos de infraestructura de Vercel.
- Período actual: 01/12/2026–01/01/2027. Snapshot de billing de la integración: 14/12, 14:16 UTC.
- Acumulado confirmado: **USD 14,37**: compute **USD 14,34** (135,284 CU-h); almacenamiento prorrateado **USD 0,03**. Sin extras de history, transferencia ni branches en el email de resumen de hoy.
- `turniasalud` (`mute-queen-25152948`): **81,6964 CU-h**, **USD 8,66** de compute a USD 0,106/CU-h; datos **168,09 MB**; una rama, un compute; Sao Paulo.
- `mindlin-asistente` (`shy-cloud-83860819`): **53,6206 CU-h**, **USD 5,68** de compute; datos **40,2 MB**; una rama; Sao Paulo. Las métricas de uso y billing tienen ligeras diferencias de corte; no sumar diferencias de centavos como cargos nuevos.
- Compute de Turnia: autoscaling **0,25 a 8 CU**, 6 horas de historial. El rango máximo no significa que use 8 CU: las CU-h acumuladas son compatibles con estar casi siempre activo en el mínimo de 0,25 CU. No se modificó.
- Proyección orientativa si se mantiene el ritmo de este mes: **USD 32–34/mes las dos bases**, aproximadamente **USD 19–20/mes Turnia** y **USD 12–13 Mindlin**. No es una factura ni un tope.
- Última factura real de Neon: **USD 7,74**, período **18–30/11/2026**, pagada el 06/12 (USD 7,71 compute + USD 0,03 storage).

## Vercel: cuenta completa y Turnia

- Equipo `labans-projects-c5c64fdc`, plan Pro, un asiento **USD 20/mes** para el equipo completo.
- Período 05/12/2026–05/01/2027: **USD 5,31** consumidos de los **USD 20 de crédito incluido**; **USD 0 on-demand**. No sumar esos USD 5,31 otra vez al abono.
- Turnia: **USD 3,65** de consumo imputado al crédito. Otros proyectos también usan el mismo equipo.
- Desglose del equipo: Build & Deploy **USD 4,83** (build CPU 2,58; function storage 1,83; deployment storage 0,42), Functions 0,34; Observability 0,12; contenido/cache 0,02. Aproximadamente 91% es construir y conservar despliegues.
- Última factura Vercel: **USD 24,14**, pagada 05/12: USD 20 del abono nuevo y USD 4,14 de consumos del ciclo anterior (05/11–04/12). No son USD 24,14 adicionales al abono.

## Alternativas y decisión pendiente

La aplicación usa PostgreSQL estándar mediante `postgres` (TCP), `DATABASE_URL`, `prepare:false` y pool de hasta cinco conexiones por instancia. No depende del driver HTTP de Neon. Hay transacciones, advisory locks de transacción y reglas de agenda que deben conservarse. Migrar implica dump/restore, roles/extensiones, índices, secuencias, permisos, pooler y región, prueba contra una copia, corte coordinado y rollback; no basta con cambiar la variable.

1. **Supabase Free**: candidato de menor cambio si el objetivo es USD 0 de abono de base: 500 MB de datos por proyecto, 5 GB egress, pausa por baja actividad en 7 días y sin backups automáticos incluidos. Los 168 MB actuales caben; verificar crecimiento, región Sao Paulo, pooler, locks/transacciones y respaldo externo con restauración antes de mover producción. No requiere migrar auth ni usar la API de Supabase; puede seguir PostgreSQL directo con el pooler correcto.
2. **Aiven Free**: 1 GB disco, 1 GB RAM, un nodo y backups; 20 conexiones, sin pooler incluido, sin elección de región y sin SLA. Más adaptación para Vercel que Supabase por el límite agregado de conexiones y la latencia. Su plan Developer figura desde USD 5/mes con 8 GB: alternativa de precio fijo a evaluar por compatibilidad y región.
3. **Neon Free**: cuota actual publicada de 100 CU-h/proyecto/mes y 1 GB por proyecto. Espacio suficiente, cómputo insuficiente al ritmo actual: Turnia ya lleva 81,7 CU-h a mitad de mes y agotaría 100 alrededor del 17/12 si sigue activa al mínimo. No bajar hoy: ya hubo una suspensión por cupo el 18/11.
4. **Postgres en Hostinger existente**: sin otro abono de base si entra, pero no gratis en operación. VPS actual: 3915 MB RAM totales, 3027 MB usados, 888 MB libres (77,31% usado); 25,2 GB disco libre y una CPU. Comparte WAHA y n8n. No recomendado para mover la base de producción sin más margen, aislamiento, pooler, backups externos y restauración verificada.

Recomendación: mantener Vercel Pro (uso comercial, varios proyectos y sin extras este ciclo); si se prioriza costo cero de base, preparar una copia en Supabase Free y medir compatibilidad/capacidad antes del corte. Si se prioriza mínima intervención, mantener Neon Launch y reducir consultas programadas innecesarias: el costo principal es mantener el compute activo, no los MB guardados. No apagar controles críticos de Smile Connect o WhatsApp para entrar a Free.

Fuentes oficiales consultadas el 14/12/2026:
- https://neon.com/docs/introduction/plans
- https://neon.com/docs/introduction/cost-optimization
- https://supabase.com/pricing
- https://aiven.io/docs/products/postgresql/concepts/pg-free-tier
- https://aiven.io/pricing/postgresql
- https://vercel.com/legal/terms
- Consolas: https://console.neon.tech/app/org-steep-term-73880158/projects y https://vercel.com/labans-projects-c5c64fdc/~/usage

## Separar Mindlin — pedido posterior de Axel (14/12)

- Cuenta de destino indicada: `mindlindevelopers.ia@gmail.com`. La separación incluye propietario y facturación, no solo otra base dentro de la misma instalación compartida.
- Documentación local de Mindlin (`asistente-audios/docs/estado-paneles.md`) registra que la aplicación se transfirió el 13/11 al equipo Vercel `mindlin-developers-ia`; las variables de la base sobrevivieron la mudanza. La base Neon `shy-cloud-83860819` sigue en la organización compartida de Axel, confirmado hoy.
- La API actual de Vercel devuelve 403 al intentar leer el proyecto en `mindlin-developers-ia`: falta sesión/autorización de esa cuenta. Se solicitó iniciar sesión en otro perfil/ventana sin compartir credenciales.
- Neon no permite transferencia de proyecto desde la organización administrada por Vercel a una organización independiente administrada por Neon. La documentación indica crear el destino y copiar los datos, o transferir el proyecto Vercel y su recurso si corresponde. No confundir la app ya transferida con la base que quedó en el origen.
- La base tiene unos 40 MB y usa PostgreSQL estándar (`pg` en el asistente), de modo que se puede preparar destino PostgreSQL independiente, validar copia, ajustar solo las conexiones de Mindlin y hacer el corte con rollback. No revocar ni borrar la base de origen antes de comprobar todos los consumidores y las escrituras posteriores al corte.
- No se creó una base vacía ni se cambió `DATABASE_URL` mientras falta acceso al proyecto consumidor. No se habilitaron cargos ni se prometió que Neon Free alcance: Mindlin lleva 53,6 CU-h y su proyección ronda 122 CU-h/mes. Supabase Free es una alternativa por evaluar bajo la cuenta del cliente si se prioriza abono de base cero.
- Referencia: https://neon.com/docs/guides/vercel-managed-integration (sección de transferencias).

## Hallazgo operativo durante la publicación

La publicación web del ajuste del reloj del lector quedó esperando en la reaplicación completa del esquema. Mientras tanto, la consulta pública de salud agotó ocho segundos; al cancelar esa publicación volvió a HTTP 200 en 0,3 segundos. No se obtuvo el PID bloqueante antes de liberarse. Se agregó protección al script: hash del esquema y archivos de datos para omitir DDL sin cambios; espera de locks de dos segundos, sentencia con límite y transacción ociosa con límite. Se valida en PostgreSQL local con una transacción bloqueante: aborta y conserva la versión anterior; el siguiente intento aplica bien. Esta protección reduce trabajo repetido y espera en despliegues; no se midió todavía su ahorro en dólares.
