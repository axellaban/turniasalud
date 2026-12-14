# Radar de WAHA en el VPS

Servicio existente `n8n/waha-radar`. Ejecuta `node /app/radar.mjs` con imagen `node:22-alpine`, archivo montado y volumen persistente `/data`. No reemplaza ni despliega los contenedores de WhatsApp.

## Configuración

Conservar `EASYPANEL_TOKEN`, `EASYPANEL_HOST`, `WAHA_SERVICES`, `TURNIA_URL` y `TZ` existentes. Nunca guardar sus secretos en el repositorio. `WAHA_WATCHDOG_MODE=observe` es el valor por defecto; `recover` habilita el intento limitado ya autorizado por Axel. `WAHA_RECOVERY_DISABLED=true` en Vercel detiene las intervenciones aunque el lector esté en recover; necesita desplegarse para aplicar el cambio.

## Qué hace

- Envía como máximo 200 líneas por solicitud, igual al receptor, y conserva las restantes para el siguiente envío.
- Escucha los logs por el websocket de Easypanel, filtra ruido, nombres, teléfonos, contenido y credenciales; guarda 30 días en `/data/radar-AAAA-MM-DD.log` y reintenta su envío si Turnia no responde.
- Consulta cada 30 segundos las sesiones habilitadas que Turnia autoriza en `/api/infra/waha-health`. Solo acepta servicios propios en `WAHA_SERVICES` y en el dominio esperado. La línea personal y el WAHA general quedan fuera de la recuperación.
- Reporta a Turnia ante cambios o cada cinco minutos si sigue sano: cada chequeo directo no despierta Neon, aunque el latido periódico sí genera actividad. El radar de recursos sigue cada diez minutos.
- El primer minuto de cada websocket se considera histórico. Solo logs con reloj reciente de WAHA/pino en el TZ del servicio (Buenos Aires en esta instalación), recibidos después de esa cuarentena, pueden ser evidencia de recuperación. Sin fecha completa esto es un filtro conservador adicional, no prueba absoluta de antigüedad.
- El controlador vuelve a consultar estado, identidad y restricciones; exige dos observaciones, al menos 25 segundos de falla (120 si está STARTING), y evidencia explícita reciente de error de red o pedido de reinicio.
- Reclama el intento con una transacción y bloqueo de fila: uno por incidente, máximo dos en una hora entre incidentes. Antes de mutar vuelve a comprobar número, ausencia de restricciones y estado.
- Única mutación permitida: `POST /api/sessions/<sesión>/restart`, conservando la vinculación. El siguiente control verifica WORKING. Un fallo se deja para revisión; no se repite en bucle.
- QR, detención manual, restricciones, pérdida de autenticación, conflicto, cuenta equivocada, API inaccesible o causa desconocida requieren revisión. Nunca borra ni desvincula, genera QR, cambia imagen, versiones o variables de WhatsApp.

## Publicación y comprobación

1. Publicar primero la API de Turnia en main y confirmar deployment READY del commit correcto.
2. Inspeccionar `n8n/waha-radar` fresco y conservar imagen, comando, recursos, variables y volumen `/data`.
3. Actualizar solo el contenido del montaje `/app/radar.mjs` con este archivo, establecer observe y desplegar solo waha-radar.
4. Comprobar lista autorizada, heartbeat, estado e identidad de cada línea en lectura. Luego establecer recover y desplegar solo waha-radar.
5. Revisar Panel → Sistema → Radar → Diagnóstico y recuperación. Si falla la instalación del lector, restaurar el contenido anterior de ese montaje y el modo observe; no tocar WAHA.

No provocar caídas de sesiones de producción ni mandar mensajes a pacientes para esta validación. No prueba recuperación de mensajes perdidos: no implementa una cola de mensajes ni garantiza ausencia de interrupciones. La causa incierta se muestra como incierta.

Pruebas locales (proveedores simulados):

```sh
TEST_DATABASE_URL=postgres://usuario@localhost:5432/postgres npx vitest run src/lib/waha-recovery-policy.test.ts src/lib/waha-radar-reader.test.ts src/test/waha-recovery.integration.test.ts src/test/infra-radar.integration.test.ts
```
