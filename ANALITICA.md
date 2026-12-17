# Analítica (PostHog)

Qué se mide en Turnia, dónde sale cada evento y cómo leerlo. La arquitectura copia la de Amobla/habita (`docs/ANALITICA_DEMOS.md` de ese repo), con una parte que Amobla no tiene: **eventos del servidor**, porque en Turnia las conversiones grandes (los mensajes de la prospección, la demo por WhatsApp) no pasan en el navegador.

Proyecto: **Turnia Salud** en PostHog US Cloud (project id 518346). El token (`phc_…`) es público por diseño: solo escribe eventos. Está en `src/lib/analytics-shared.ts`; `NEXT_PUBLIC_POSTHOG_KEY` lo reemplaza.

## 1. Cómo está armado

| Pieza | Archivo | Qué hace |
| --- | --- | --- |
| Arranque | `src/instrumentation-client.ts` | Inicia PostHog **solo en producción** (o con `NEXT_PUBLIC_POSTHOG_KEY`). Descarta todo evento del panel y de `/demo`, oculta los tokens de las demos y pausa la grabación al entrar al panel. |
| Proxy | `next.config.ts` (`/ingest`) | Los eventos van por el propio dominio: los bloqueadores de anuncios no los cortan. |
| Eventos del navegador | `src/lib/analytics.ts` | `track` (con `surface` en cada evento), super propiedades, `identify`, `trackMilestone`. |
| Comportamiento | `src/lib/interaction-tracking.ts` | Clics en llamados a la acción (`data-cta`), tráfico interno, tiempo activo, escucha de audios. |
| Formularios | `src/lib/form-tracking.ts` | Visto, empezado, enviado y error de `/probar-demo` y «Pedí una demo». |
| Eventos del servidor | `src/lib/analytics-server.ts` | API de captura de PostHog (sin librería), después de responder (`after`). Solo producción. |
| Compartido | `src/lib/analytics-shared.ts` | Rutas privadas, ocultar tokens, zonas del sitio, `cta()`, ids de persona. |

## 2. Personas

- **Visitante anónimo:** el id que pone PostHog en el navegador. Sin perfil de persona (configuración por defecto, `identified_only`); los embudos lo cuentan igual por su id.
- **Odontólogo de la prospección: `prospecto:<código>`.** Es la misma persona cuando:
  - abre su link `/p/<código>`: el navegador se identifica;
  - Axel registra en el panel el saludo, la demo, los seguimientos y los cambios de estado: eventos del servidor.

  Así se ve su recorrido completo. Lo que hizo antes como anónimo en ese navegador se une a la persona.
- **Demo del navegador:** al empezarla, el navegador manda su id (`ph`) a `/api/demo/iniciar` y queda en `demo_sessions.analytics_id`. La preparación de la demo (evento del servidor) cae en la misma persona.
- **Demo por WhatsApp o Telegram: `demo:<id de la demo>`.** No hay navegador; sus eventos se agrupan por demo, sin perfil.

**Propiedades de la persona de la prospección** (sin nombre ni teléfono):

| Cuándo | Propiedades |
| --- | --- |
| Siempre | `prospect_priority`, `prospect_zone`, `prospect_specialty`, `prospect_phone_kind` (`movil`, `consultorio`, `fijo`), `prospect_status`, `prospect_touches`, `prospect_vertical` (`odontologia` o `estetica`, desde el 02/12; también va en cada evento `prospect_*`: para ver el embudo de un rubro, filtrar por ella) |
| Solo la primera vez | `prospect_code` |

**Super propiedades del navegador**:

| Propiedad | Cuándo |
| --- | --- |
| `app_env` (`production`, `preview`, `local`) | siempre |
| `tracking_version` (`1`) | siempre |
| `is_internal` | tráfico del equipo |
| `outreach_code` | última demo personal vista |
| `first_outreach_code`, `first_demo_kind` | primer contacto, no se pisa |

## 3. Tráfico interno

Lleva `is_internal = true` en los eventos y en la persona:
1. El navegador del **administrador** que abrió el panel (`marca-interna.tsx`). Los consultorios que entran a su panel no se marcan.
2. La demo personal abierta desde el panel (`/p/<código>?vista=panel`). Además **no se identifica** como el odontólogo.
3. Cualquier dispositivo que abrió una página con `?turnia_interno=1`, para el celular de pruebas. `?turnia_interno=0` lo desmarca.

Un dispositivo marcado nunca se identifica como un prospecto, aunque abra su link. En los tableros se filtra `is_internal` ≠ `true` (ver 6).

La marca se pone en cada evento antes de mandarlo (`before_send` en `instrumentation-client.ts`, con `isInternalLoad`), también en la primera vista de página. Hasta el 17/12/2026 esa primera vista salía sin la marca: en los datos de antes, cada visita del equipo puede sumar una vista de página «real».

## 4. Privacidad

- Radar de WhatsApp (14/12): los detalles de diagnóstico, evidencia y recuperación de Panel → Sistema son privados, sin eventos de PostHog ni grabaciones. No enviar logs ni identificadores de conexiones a analítica.
- **El panel no se mide ni se graba**, porque tiene datos de pacientes. Tampoco `/demo`. `before_send` descarta cualquier evento con esas URLs y la grabación se pausa al entrar.
- Lista de espera unificada (27/11): el acceso del menú y sus filtros por turno, motivo, prioridad y profesional se resuelven en el panel, sin eventos ni grabaciones de pacientes. No enviar sus valores a PostHog.
- **Los tokens no salen:** los de `/probar-demo/sesion/<token>` y `/probar-demo/llamada/<token>` abren la demo y gastan minutos de ElevenLabs, así que salen como `[oculto]` en URLs, referrer y propiedades.
- **Nada de lo que se escribe:**
  - Ningún evento lee valores de formularios, emails, teléfonos ni el texto de las conversaciones con Sofi; solo cuántos mensajes hubo.
  - Los botones se identifican por `data-cta`, no por su texto.
  - Las grabaciones ocultan los campos de texto (defecto de PostHog).
- Lo continuo (tiempo, scroll, audio) se resume en un evento por tramo.

## 5. Catálogo de eventos

Todos los del navegador llevan `surface`:

| `surface` | Página |
| --- | --- |
| `home` | la home |
| `demo_personal` | `/p/<código>` |
| `probar_demo` | `/probar-demo` |
| `demo_web` | la demo del navegador |
| `demo_llamada` | la llamada web de la demo de WhatsApp |
| `pedi_una_demo` | «Pedí una demo» |
| `pricing` | `/pricing`, precios del Programa Fundadores (no está enlazada: se comparte el link) |
| `escucha` | ejemplos de conversaciones |
| `landing` | especialidades, soluciones y organizaciones |
| `producto` | plataforma, recepción, activa y nosotros |
| `otra` | el resto |

PostHog suma solo `$pageview`, `$pageleave`, autocaptura, `$device_type`, UTM y el vínculo a la grabación.

### Prospección (servidor, persona `prospecto:<código>`)

| Evento | Cuándo | Propiedades |
| --- | --- | --- |
| `prospect_greeting_sent` | «Saludar por WhatsApp» (el saludo sin link) | `channel`, `touch_number` = 0 |
| `prospect_permission_sent` | El Paso 2 (el gancho que pide permiso para pasar el link, sin link; 09/11) | `channel`, `touch_number` = 0 |
| `prospect_pitch_sent` | El primer mensaje con la demo (el Paso 3 o el Seguimiento 1) | `channel`, `touch_number` = 1, `opened_demo`, `tried_demo` |
| `prospect_followup_sent` | Seguimientos (2.º y 3.º mensaje). Si salió como nota de voz desde Prospección → Mandar audio, trae `message_format: "audio"` y `voice_note` (el nombre de la grabación) | ídem |
| `prospect_offline_contact_logged` | Llamada o visita registrada | `channel` |
| `prospect_prior_contact_logged` | «Ya le había escrito» | `channel` |
| `prospect_status_changed` | Cambio de estado | `status_from`, `status_to` (`respondio`, `reunion`, `cliente`, `no_interesa`, `sin_canal`, `baja`, …) |
| `prospect_contact_undone` | «Deshacer contacto» | `contact_kind` (`saludo`, `permiso`, `mensaje`, `llamada`, `visita`). PostHog no borra eventos: el anterior queda, este dice que fue una prueba |

Todos llevan `prospect_priority` y `prospect_phone_kind`, y actualizan las propiedades de la persona.

Si el saludo, la demo o el seguimiento salieron desde Panel → Follow-up, el evento trae también `followup_stage` (la etapa) y `followup_version` (el número de versión).

En Chapa, «Generar otro QR» y «Volver a vincular» son acciones operativas del emisor 5483. El código de vinculación queda en el panel autorizado y no forma parte de la analítica. Una omisión porque WAHA no encontró WhatsApp tampoco genera un evento de envío.

### Demo personal (`/p/<código>`, navegador)

| Evento | Propiedades |
| --- | --- |
| `personal_demo_viewed` | `prospect_*`, `with_web`, `demo_ready` (si la demo estaba disponible), `preview` (vista desde el panel), `talked_to_sofi` (ya había conversado con Sofi; desde el 07/11 la página es la misma), `demo_version` (desde el 08/11; ver abajo) |
| `demo_started` | `source` = `personal`, `via`, `with_web`. Toca la esfera o manda el primer mensaje y se arma la demo (una vez por visita). Sale por beacon |
| `demo_conversation_*`, `demo_mode_switched`, `demo_closing_viewed` | Los mismos que en `/probar-demo` (la charla es la misma, `use-charla-demo.ts`). Si no se pudo armar la demo, sale `demo_conversation_failed` con `error_kind = start_error` |
| `demo_active_time` | Por tramos; el total de la visita es la suma. `active_ms`, `visible_ms`, `max_scroll_pct`, `end_reason`, `demo_kind` |

### `/probar-demo` (navegador)

| Evento | Propiedades |
| --- | --- |
| `demo_form_viewed` | `mode` (`web` o `nombre`), `prefilled` (link personalizado), `available` |
| `demo_form_started` | `first_field`. Primer carácter escrito o autocompletado |
| `demo_form_submitted` | — |
| `demo_form_error` | `error_kind`: `invalid_web`, `missing_name`, `unavailable` |
| `demo_via_offered` | En el celular con WhatsApp activo: se le ofrece elegir |
| `demo_started` | `source` = `probar_demo`, `via` (`navegador` o `chat`), `with_web`, `prefilled` |
| `demo_start_failed` | `error_kind` (`api_429` = límite de demos, `api_409` = no disponible, `network`) |

### La demo en el navegador (`/probar-demo/sesion/…`)

| Evento | Lado | Propiedades |
| --- | --- | --- |
| `demo_prepared` | servidor | `via`, `with_web`, `pages_read`, `preparation_ms` |
| `demo_preparation_failed` | servidor | `error_kind` (`scrape` = no se pudo leer la web, `other`), `preparation_ms` |
| `demo_ready_seen` | navegador | `waited_ms`, `with_web` |
| `demo_unavailable_seen` | navegador | `reason` (`error`, `timeout`, `expired`) |
| `demo_wait_abandoned` | navegador | `waited_ms`. Se fue mientras se leía la web |
| `demo_conversation_started` | navegador | `mode` (`voz`, `chat`), `with_suggestion`, `remaining` |
| `first_demo_conversation` | navegador | Una vez por navegador |
| `demo_conversation_ended` | navegador | `mode`, `duration_ms`, `user_messages`, `agent_messages`, `end_reason` (`disconnect` si la cortó la persona, `disconnect_agent` o `disconnect_error` si la cortó ElevenLabs), `end_detail` (motivo técnico del corte, sin datos personales) |
| `demo_conversation_failed` | navegador | `error_kind`: `mic_denied`, `mic_missing`, `start_error` |
| `demo_conversation_error` | navegador | Se cortó durante la conversación |
| `demo_mode_switched` | navegador | `to`; `auto` = true cuando pasó solo al chat porque no hay micrófono; `where` = `debajo_esfera` cuando tocó «Prefiero escribirle» debajo de la esfera de la demo personal (desde el 14/11) |
| `demo_closing_viewed` | navegador | Terminó una charla en la que Sofi contestó y apareció el cierre con «Escribirle a Axel». `mode`, `end_reason` (`user`, `agent`, `error`) |
| `demo_suggestion_used` | navegador | `suggestion` (índice de la idea), `connected` |
| `demo_active_time` | navegador | Igual que en la demo personal, con `demo_kind` = `web` |

La llamada web de la demo de WhatsApp (`/probar-demo/llamada/…`) usa `demo_conversation_started/ended/failed` con `demo_kind` = `llamada_web`.

### Demo por WhatsApp o Telegram (servidor, persona `demo:<id>`)

| Evento | Propiedades |
| --- | --- |
| `demo_requested` | `via` (`whatsapp`, `telegram`), `new_lead`. Mandó su web |
| `demo_prepared` / `demo_preparation_failed` | Como arriba |
| `demo_mode_chosen` | `mode` (`chat`, `audio`, `llamada`), `from_status` |
| `demo_message_sent` | `mode`, `audio` (mandó un audio). Un mensaje del interesado al agente |
| `demo_exited` | Escribió SALIR |

### Web

| Evento | Propiedades |
| --- | --- |
| `cta_clicked` | `cta_id`, `cta_location`, `cta_destination`, `cta_kind` (`conversion` o `navigation`) |
| `demo_audio_played` | `audio_id` (el slug del audio), `with_audio` (falso = lectura animada sin audio). Primera vez que se reproduce en la visita |
| `demo_audio_listened` | Cada vez que se corta. `listened_ms`, `max_pct`, `completed`, `end_reason` (`pause`, `ended`, `hidden`, `pagehide`) |
| `lead_form_viewed` / `_started` / `_submitted` / `_error` | `origen` (la página del formulario; en `/pricing` suma el plan y si paga anual: `/pricing · Revenue Growth · anual`; en la página de Consultorio, `/pricing/consultorio · Consultorio · mensual`), `compacto` |
| `lead_created` | `origen`. Pedido de demo guiada guardado. `first_lead_at` en la persona |

**Llamados a la acción medidos (`cta_id`):**

| `cta_id` | Destino | Dónde |
| --- | --- | --- |
| `try_demo` | `/probar-demo` | `header`, `header_mobile`, `hero`, `home_section`, `closing`, `footer`, `guided_demo_page` |
| `guided_demo` | «Pedí una demo» | `header`, `header_mobile`, `product_hero`, `product_closing`, `closing`, `footer`, `about`, `specialty_hero`, `probar_demo_page`, `demo_web` |
| `hear_call` | — | `hero` (ir a la llamada de ejemplo) |
| `listen_samples` | — | `home_section` |
| `retry_demo` | — | `demo_unavailable` |
| `panel_login` | — | `header`, `header_mobile`. Navegación |
| `pricing_plan` | `core`, `growth`, `enterprise` o `consultorio` | `pricing_card`: elige un plan de `/pricing` y baja al formulario. `pricing_consultorio`: «Quiero mi lugar» en `/pricing/consultorio` (página privada del plan Consultorio, misma superficie `pricing`) |
| `pricing_join` | formulario de `/pricing` | `pricing_hero` |
| `pricing_see_plans` | los planes | `pricing_hero`. Navegación |
| `talk_axel` | `whatsapp` (abre el WhatsApp de Axel con el mensaje escrito; en `/p/<código>`, la línea que le escribió) | `cierre` (al terminar una charla con Sofi), `demo` (arriba de la demo, durante la charla), `pagina` (la página de su demo, `/p/<código>`). Si la demo es de una persona de la prospección, también queda en su ficha |
| `forward_doctors` | `whatsapp` (compartir: abre WhatsApp con el mensaje para los doctores y se elige a quién) | `cierre` de `/p/<código>` (09/11). También queda en su ficha como nota |

Para medir un botón nuevo: `{...cta("id", "zona", "destino")}` de `@/lib/analytics-shared`.

## 6. Configurar el proyecto en PostHog (una vez)

1. **Session replay:**
   - Settings → Session replay → activar «Record user sessions». Se graba la web y las demos; el código pausa la grabación en el panel.
   - Dejar activado «Mask all inputs».
   - Para más seguridad, en «URL blocklist» agregar `/panel` y `/demo`.
2. **Excluir el tráfico interno de todos los gráficos:**
   - Settings → Product analytics → «Filter out internal and test users».
   - Agregar el filtro de evento `is_internal` «is not» `true`.
   - Activar «Enable this filter on all new insights».
3. **Dominio de la web:** en Settings → Web analytics → Authorized URLs (también sirve para la toolbar), agregar `https://turniasalud.vercel.app` (y el dominio propio, si se suma).

## 7. Tableros propuestos

En todos: filtro `app_env` = `production` y tráfico interno excluido (paso 2 de arriba).

**El embudo que se sigue cada semana** (saludos → demos enviadas → visitadas → hablaron con Sofi → cuentas creadas → activas → clientes pagos) está definido en [`EMBUDO.md`](EMBUDO.md) y sale con `npm run embudo`. El proyecto 518346 («Default project») lo comparten Loreado y Copiloto: sin esos filtros, los gráficos mezclan productos.

### Versión de la demo personal (`demo_version`)

- **Qué es:** la versión de `/p/<código>` que vio la persona: `con_probar` (A, hasta el 07/11, con el botón «Probar la demo») o `esfera` (B, desde el 07/11, una sola pantalla). La regla está en `src/lib/demo-version.ts`.
- **Dónde va:** desde el 08/11, en `personal_demo_viewed` y `demo_started`, y como propiedad registrada en todo lo que haga después ese navegador, incluidas las charlas.
- **Lo anterior:** no la tiene. Para desglosar, usar la expresión HogQL de `DEMO_VERSION_HOGQL`:
  `coalesce(properties.demo_version, if(timestamp < toDateTime('2026-11-07 15:30:00'), 'con_probar', 'esfera'))`.
- **Qué comparar entre versiones:** **visitó → habló con Sofi**. «Empezó la demo» (`demo_started`) en A era tocar un botón y en B ya es la charla. Ver `EMBUDO.md` → «Las dos versiones de la demo personal».

### Prospección (tablero «Turnia · Prospección», conversión por persona, ventana 30 días)

En PostHog están creados (08/11) en el tablero «Turnia · Prospección», con los filtros de Turnia (prospectos `prospecto:<código>`, producción, sin tráfico interno):

- **«Turnia · Embudo comercial»** (`OyCLwy0z`): demo enviada → visitó → habló con Sofi → respondió. Va por persona, en orden y con ventana de 30 días. No entra quien abrió su demo antes de que PostHog registrara el envío; la tabla completa por semana sale con `npm run embudo`.
- **«Turnia · Demo personal: A contra B»** (`ontJfMd9`): visitó → empezó la demo → habló con Sofi, desglosado por versión con la expresión de arriba.
  - **Va por visita (sesión),** no por persona: así quien volvió con la otra versión cuenta en las dos.
  - **Al 08/11:** A, 23 visitas, 12 empezaron y 9 hablaron (39%); B, 5 visitas, 2 empezaron y 1 habló (20%).

Los pasos, para armarlo a mano:

1. `prospect_greeting_sent`
2. `prospect_pitch_sent` (entre los dos, desde el 09/11, `prospect_permission_sent`: el Paso 2; no es un paso del embudo)
3. `personal_demo_viewed` con `preview` = `false`
4. `demo_started` con `source` = `personal` (diagnóstico: no significa lo mismo en A y B)
5. `demo_conversation_ended` con `user_messages` > 0 (**habló con Sofi**; hasta el 08/11 este paso era `demo_conversation_started`, que con la esfera sale apenas la toca)
6. `prospect_status_changed` con `status_to` = `respondio`
7. `prospect_status_changed` con `status_to` = `reunion`
8. `prospect_status_changed` con `status_to` = `cliente`

- **Desgloses:** propiedad de persona `prospect_phone_kind` (¿convierte mejor el celular propio o el del consultorio?), `prospect_priority` y `prospect_zone`.
- **Respuestas sin probar la demo:** como alguien puede responder sin abrirla, sumar un segundo embudo con los pasos 2 → 6, para ver cuántos responden.
- **Complementos:**
  - tendencia semanal de `prospect_pitch_sent` y de `prospect_status_changed` (`respondio`);
  - tabla de `prospect_status_changed` por `status_to`;
  - `prospect_followup_sent` por `touch_number` y `opened_demo` (¿el seguimiento a quien abrió la demo responde más?).

### Web y demo desde `/probar-demo` (embudo, por persona, ventana 1 día)

1. `$pageview` (cualquier página)
2. `cta_clicked` con `cta_kind` = `conversion`
3. `demo_form_viewed`
4. `demo_form_started`
5. `demo_started` con `source` = `probar_demo`
6. `demo_prepared`
7. `demo_conversation_started`
8. `demo_conversation_ended`

- **Desgloses:** `$device_type`, `via`, `with_web`, `cta_id` del paso 2 y la fuente (`$referring_domain`, `utm_source`).
- **Embudo de la demo guiada:** `lead_form_viewed` → `lead_form_started` → `lead_form_submitted` → `lead_created`, desglosado por `origen`.
- **Dónde se pierde:**
  - `demo_form_error` por `error_kind`;
  - `demo_start_failed` por `error_kind`;
  - `demo_preparation_failed` por `error_kind`;
  - `demo_wait_abandoned` (mediana de `waited_ms`);
  - `demo_conversation_failed` por `error_kind` (cuántos niegan el micrófono).

### Uso de las demos

- `demo_conversation_ended`:
  - mediana de `duration_ms`, por `mode` (voz contra chat);
  - promedio de `user_messages`;
  - desglose por `surface` (`demo_web` contra `demo_llamada`).
- `demo_mode_switched` y `demo_suggestion_used` por `suggestion`.
- Tiempo activo: suma de `demo_active_time.active_ms` por sesión (mediana), por `demo_kind`.
- Audios de la home:
  - `demo_audio_played` por `audio_id`;
  - mediana de `max_pct` y porcentaje de `completed` de `demo_audio_listened`.
- Llamados a la acción: `cta_clicked` por `cta_id` y `cta_location`.
- WhatsApp: `demo_requested` → `demo_prepared` → `demo_mode_chosen` (desglose por `mode`) → `demo_message_sent`, por persona.

### Recorrido de cada odontólogo

- **Personas:** People → buscar `prospecto:pagani-ats`. Muestra en orden los mensajes registrados, la apertura de su link, la demo y sus conversaciones, con las grabaciones.
- **Grabaciones:** Session replay, filtrado por sesiones con `personal_demo_viewed` o `demo_conversation_started`.
- **SQL de todos los recorridos de la prospección:**

  ```sql
  SELECT timestamp, distinct_id, event, properties.channel, properties.touch_number,
         properties.status_to, properties.mode, properties.duration_ms, properties.`$device_type`
  FROM events
  WHERE distinct_id LIKE 'prospecto:%'
    AND coalesce(properties.is_internal, false) = false
    AND timestamp > now() - INTERVAL 30 DAY
  ORDER BY distinct_id, timestamp
  LIMIT 2000
  ```

## 8. Validación en producción

Con un celular marcado con `?turnia_interno=1`, los eventos llegan igual pero marcados. En PostHog → Activity, filtrar `is_internal = true`.

1. **Web.**
   - Pasos: home → «Probar demo» del hero → escribir una web → probar por voz y por chat → salir.
   - Esperar:
     - `cta_clicked` (`try_demo`, `hero`);
     - `demo_form_viewed`, `demo_form_started` y `demo_form_submitted`;
     - `demo_started`, `demo_prepared` y `demo_ready_seen`;
     - `demo_conversation_started/ended` con duración y mensajes;
     - `demo_active_time`.
2. **Token oculto.** En Activity, la URL de la demo tiene que verse como `/probar-demo/sesion/[oculto]`.
3. **Panel.** Abrir el panel y navegar: no tiene que aparecer ningún evento con `/panel`.
4. **Prospección.**
   - Desde Panel → Prospección, registrar el saludo y la demo a un contacto de prueba, y deshacerlos.
   - Esperar `prospect_greeting_sent`, `prospect_pitch_sent` y `prospect_contact_undone` en la persona `prospecto:<código>`.
5. **Demo personal.** Abrir `/p/<código>` del contacto de prueba desde un navegador **sin** marcar (ventana privada) y esperar `$identify` y `personal_demo_viewed` en la misma persona del paso 4. Con `?vista=panel`, en cambio, sale `preview = true`, `is_internal` y sin identificar.

**Verificado localmente** (30/10) con un colector en lugar de PostHog y Chromium, sobre un build de producción:

| Revisión | Resultado |
| --- | --- |
| Llamado a la acción y formularios | `cta_clicked` y los pasos de los dos formularios llegan; `lead_created` también |
| Token de la demo | sale como `[oculto]` |
| Panel | `/panel` no envía nada |
| Demo personal | `/p/<código>` identifica a `prospecto:<código>` con sus propiedades |
| Vista desde el panel | `?vista=panel` queda interno y sin identificar |
| Tiempo activo | `demo_active_time` sale al ocultar la pestaña |

**Ojo con los robots:** PostHog descarta los navegadores automatizados (Playwright, Selenium) y las vistas previas de WhatsApp. Para probar con un navegador automático hay que simular uno común.

## 9. Lo que no se mide (todavía)

- **Los botones de Panel → Probar a Sofi** (abrir WhatsApp, preparar el enlace de Telegram, empezar en esta pantalla). El panel del consultorio no manda eventos; la prueba por Telegram cuenta como `demo_*` de una demo con perfil guardado (`reused_profile`).
- **Plegar o desplegar los bloques de Panel → Prospección → Para hoy.** Es una preferencia de vista del administrador (queda en la cookie `prospeccion_secciones`), no un paso del embudo.
- **Duración de la llamada por teléfono de la demo de WhatsApp** (ElevenLabs llama al celular). Está en el webhook post-llamada de ElevenLabs y no se manda a PostHog.
- **Las respuestas del agente en la demo por WhatsApp.** Solo se cuentan los mensajes del interesado.
- **El origen de cada link de prospección.** WhatsApp, Instagram o email llegan al mismo `/p/<código>` sin UTM. El canal se lee de `prospect_pitch_sent.channel`.
- **Salir navegando en la misma pestaña.** Los eventos de salida (`$pageleave`, el último tramo de `demo_active_time`) se pueden perder al navegar dentro de la misma pestaña. Igual que en Amobla, al ocultarla o cerrarla sí salen.


### Demo de estética por código en WhatsApp — 02/12/2026

La activación registra apertura y demo en la ficha de prospección (`recordOpen`/`recordDemo`). Las entradas posteriores usan `demo_message_sent` con `via: whatsapp`, `mode: chat|audio` y `audio`; la conversación queda asociada a su `demo_sessions.outreach_code` y clínica de prueba para «Hablaron con Sofi». No se envían nombres, códigos de activación ni teléfonos a PostHog. Copiar la invitación no cuenta como envío ni como apertura.
