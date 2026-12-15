# Smile Connect por API y avisos al consultorio

**Estado (18/11/2026). Smile Connect es la fuente de la verdad de Guerra–Mininni.** El consultorio trabaja solo en Smile Connect y no entra al panel de Turnia. Todo lo que cambia allá llega solo a Turnia: turnos, asistencia, cancelaciones, pacientes, horarios y bloqueos. Ver «Smile Connect, fuente de la verdad», abajo.

**Escritura real activa:** `SMILE_CONNECT_WRITES=on` en Vercel y, desde el 18/11, el modo «Crear, mover y cancelar» (migración `2026-11-18-smile-completa-guerra-mininni`, pedido de Axel).
- **Altas:** Sofi crea en Smile Connect cada turno que da y se lo confirma al paciente recién después de verificarlo allá. Ofrece solo horarios verificados en ese momento.
- **Cambios y cancelaciones:** también los hace Sofi. Mueve el mismo turno de Smile Connect (nunca cancela y crea otro), lo verifica allá y recién después le confirma al paciente por WhatsApp.
- **Inicios y duración (19/11):** Sofi consulta la disponibilidad con la duración completa y ofrece solo los inicios exactos que devuelve Smile Connect. Las celdas de 5 minutos sirven para representar cobertura, pero unirlas no autoriza cualquier inicio de un turno más largo. Antes de escribir se vuelve a comprobar duración y consultorio. Si el proveedor rechaza un destino ocupado, se comprueba que el original siga intacto antes de ofrecer buscar otra opción.
- **Visitas combinadas** (dos prácticas seguidas): al darlas, moverlas o cancelarlas, siguen yendo a recepción, con una tarea. **Los turnos con dos profesionales** también, salvo que la clínica prenda esa opción (diciembre de 2026, ver «Lo que sumó Smile Connect en diciembre de 2026»).
- **Motivo del turno:** la captura se habilita por clínica en Configuración → Turnos y urgencias → Motivo de la consulta. Sofi pregunta solo si falta, guarda palabras y categorías en el turno y en la espera sin turno, y lo manda en notas cuando la API las acepta. La capacidad de notas se revisa cada 6 horas. La lista unificada `/panel/lista-espera` muestra estado con/sin turno, motivo y prioridad de seguimiento; destaca primeras consultas de implantes, prótesis y blanqueamiento sin enviar mensajes ni anotarlas automáticamente en espera.
- **La nota nunca falta sin aviso (11/12, pedido de Axel):** dos turnos quedaron en Smile Connect sin nota. Se probó contra la API real sobre un turno real (Smile 101526):
  - **Notas de más de 200 caracteres:** Smile Connect responde **500 `internal_error`** al crear y al editar el turno, aunque su OpenAPI dice 2.000. 200 entran, 201 no. Por eso `SMILE_NOTES_MAX` es 200, y la nota se acorta en orden: el origen («Sofi (Turnia)»), la obra social (sin rótulos ni «no lo dio»), y el motivo y la ficha de salud con «…». Con ficha de salud, el motivo conserva al menos 60 caracteres. El motivo completo queda en Turnia. Si la ficha no entra entera en una nota que ya tiene texto de recepción, se suma acortada.
  - **Día bloqueado:** si el consultorio bloqueó el día del turno, Smile Connect responde **409 `slot_unavailable`** a cualquier cambio, y la nota no se puede cargar ni a mano. Es el caso de Giuliana Dadone: el Dr. Mininni bloqueó del 28 al 31/12 después de que ella reservara.
  - **Qué hace Turnia:** si Smile da 500 con prestación, reintenta primero sin la prestación pero con la nota (clave `-con-nota`). Después de crear, relee el turno; si le falta la nota, la deja en la cola de notas, que la completa sola, porque la API sí acepta editarla en el mismo horario. Si no puede (un 409, o 5 intentos), avisa al 0022 con el texto para pegar, una vez por turno (clave `smile-nota:<turno>`).
  - **Migraciones:** `2026-12-11-notas-smile-pendientes` pasa por la cola los próximos turnos de Turnia. `2026-12-11-notas-smile-200` reintenta, con la nota corta, los que fallaron por largo. La cola va primero por los turnos más cercanos.
  - **Panel:** Conversaciones muestra si la nota entró.
- **Recuperar notas omitidas (27/11):** si la recuperación del alta básica omite `notes`, `smile_booking_notes_pending` conserva el texto que se intentó enviar. Se despacha primero la confirmación al paciente y luego se completa la nota en una cola independiente, también retomada por el cron. Nunca vuelve a crear, cancelar ni confirmar otra vez la reserva por un fallo de notas. Verifica paciente, profesional, consultorio y horario antes de editar y relee el resultado; agrega líneas faltantes sin borrar texto de recepción. Un motivo ya corregido por recepción o una nota sin espacio queda para revisar. Hasta cinco intentos, con espera propia, sin aviso técnico ni mensaje al paciente. El motivo sigue visible en Agenda y Lista de espera. No existe PATCH de solo notas ni control condicional en el OpenAPI actual: la actualización requiere reenviar horarios; no hay garantía absoluta contra cambios manuales en el instante de escritura.
- **Ficha completa del paciente nuevo (26/11, aviso de Smile Connect):** cuando Sofi da un turno a alguien que no está en Smile Connect, la ficha se crea con nombre, DNI, mail, celular, fecha de nacimiento, sexo, domicilio y obra social con plan y afiliado de la ficha de Turnia. La modalidad de atención del turno puede ser Particular aunque el paciente tenga una cobertura sin convenio; eso no reemplaza los datos de su ficha. Solo se usa la cobertura del turno si la ficha no tiene ninguna informada. Lo que no es válido se deja afuera. Si Smile Connect rechaza la ficha completa, el paciente se crea con lo básico, el turno sale igual y queda anotado qué rechazó (`smile_connect_changes.result.ficha_rechazada`). Desde diciembre de 2026 la API deja editar una ficha que ya existe: con la opción «Actualizar datos del paciente» prendida, lo que el paciente da después también llega a su ficha (ver abajo). Con la opción apagada, sigue yendo solo en la nota del turno.
- **Nota completa del turno (20/11, pedido de Axel):** cada turno que da Sofi lleva en las notas de Smile Connect la prestación, la obra social con plan y afiliado, el motivo y lo importante de la ficha de salud. Si el paciente completa la ficha después, se suma sola a la nota. Ver «Qué va en la nota del turno», abajo.

**Bloqueos:** resuelto en diciembre de 2026. La clave nueva que se cargó en producción tiene `events:read` (se verificó contra la API real), así que los bloqueos llegan por la API. Turnia lo sigue probando sola en cada sincronización: si la tarjeta «Bloqueos» dijera «Falta el permiso events:read», habría que revisar la clave. Sofi los respeta igual, porque verifica cada horario en vivo.

**Del 16/11:** se cargó la clave, se verificó la lectura y se desactivó el userscript de Tampermonkey. El resumen de Sofi a las 10 y «¿este turno lo diste vos?» por WhatsApp cubren la prestación y el motivo de los turnos de Sofi. El cliente se comparó con el OpenAPI vigente (`/api/v1/openapi`, v1.0.0).

## Lo que sumó Smile Connect en diciembre de 2026

Smile Connect sumó tres cosas a su API y Turnia ya las usa. **Las tres vienen apagadas.** Se prenden por clínica en Configuración → Agenda e integraciones → «Smile Connect por API» → «Más cosas que escribe en Smile Connect», después de hablarlo con el consultorio (el panel pide tildar «Lo hablé con el consultorio»). Escriben de verdad en los modos «Crear turnos» y «Crear, mover y cancelar», con `SMILE_CONNECT_WRITES=on`. En «Escritura de prueba» solo anotan lo que harían.

1. **Marcar confirmado** (`PATCH /appointments/{id}/confirmation`, permiso `appointments:confirm`). Cuando el paciente le confirma a Sofi un turno que está en Smile Connect, Turnia lo marca confirmado allá y recepción lo ve en la agenda (Smile Connect lo muestra como «Notified»).
   - Antes de escribir relee el turno. Si cambió de horario o de paciente, no lo marca y queda para revisar. Si está cancelado, no hace nada. Si ya figura avisado, confirmado o atendido, no lo toca.
   - Manda el horario que espera encontrar: si recepción lo movió en ese instante, Smile Connect lo rechaza.
   - Tope de 60 por hora. Si falla, reintenta hasta 5 veces (a los 1, 5, 15, 60 y 120 minutos).
2. **Actualizar datos del paciente** (`PATCH /patients/{id}`, permiso `patients:update`). Cuando en Turnia cambian el mail, el celular, el domicilio, la obra social (con plan y afiliado), el DNI, la fecha de nacimiento o el sexo de un paciente que está en Smile Connect, se pasan a su ficha. Para no pisar a recepción:
   - DNI, fecha de nacimiento y sexo solo se completan si allá están vacíos.
   - Mail, celular, domicilio y obra social se reemplazan si allá están vacíos o siguen igual a lo último que Turnia vio. Si recepción los cambió, no se tocan y queda para revisar.
   - El nombre solo se corrige si allá quedó «Paciente» o «Sin apellido».
   - Después de escribir, relee la ficha y comprueba que quedó bien.
   - Al vincular un paciente de Turnia con una ficha que ya existía en Smile Connect, se completa lo que le falta, con las mismas reglas.
   - Tope de 30 por hora y los mismos 5 intentos.
3. **Turnos con dos profesionales** (`professional_ids` al crear y al mover). Sofi da, mueve y cancela turnos con dos profesionales si los dos están vinculados. Antes de escribir comprueba que los dos estén libres en Smile Connect y después lo verifica allá. Con la opción apagada, esos turnos siguen yendo a recepción con una tarea.

Las confirmaciones salen apenas el paciente confirma; los datos del paciente, en la escritura de cada 10 minutos. Todo queda en el registro de cambios (`smile_connect_changes`, acciones `confirmar` y `editar_paciente`) con lo que había antes, y en la tarjeta se ve como «Marcar confirmado» y «Actualizar datos del paciente». Estas dos escrituras tienen sus propios topes y no cuentan para el freno de 15 cambios de turnos por hora. Si Smile Connect pide esperar (429), se espera. Al apagar una opción o quitar la clave, lo pendiente se descarta.

Sigue faltando de parte de Smile Connect: `updated_since` o webhooks (ver «Pedido a Smile Connect»).

Código: `src/lib/smile-connect-extras.ts` (confirmaciones y pacientes), `src/lib/smile-connect-patient-patch.ts` (qué datos se mandan) y `src/lib/smile-connect-push.ts` (dos profesionales).

## Qué ofrece la API de Smile Connect

La documentación OpenAPI es pública: `GET https://app.smileconnect.pro/api/v1/openapi`. Las claves son por clínica (`sc_live_…`), con permisos por operación.

**Se puede leer:**
- la clínica;
- los profesionales, con su consultorio por defecto;
- los consultorios;
- el horario semanal;
- las prestaciones con precio;
- la **disponibilidad por día**: ya descuenta turnos, bloqueos y feriados, y se puede pedir en celdas de 5 minutos;
- los **turnos**: hora, profesional, consultorio, paciente, asistencia y si está cancelado (los cancelados se siguen viendo);
- los **pacientes**: nombre, apellido, DNI, mail y teléfono (desde el 26/11, también nacimiento, sexo, domicilio, obra social, plan, afiliado, CUIT, cómo llegó y profesionales).

**Se puede escribir:**
- crear un paciente, con la ficha completa desde el 26/11 (`POST /patients`, permiso `patients:create`; no acepta campos fuera del OpenAPI);
- crear un turno (un consultorio y uno o, desde diciembre de 2026, dos profesionales);
- mover un turno (fecha, hora, profesional o consultorio; nunca el paciente);
- cancelar un turno (baja lógica).

Según la documentación, no cobra nada ni manda mensajes.

**Desde noviembre de 2026 también:**
- las **notas** y la **prestación** (`service_id`) de cada turno, al leer, crear y mover;
- los **bloqueos de agenda** (`/events`: vacaciones, fuera de servicio y otros), con el permiso `events:read`;
- las **prestaciones** (`/services`), con el permiso `services:read`.

**Desde diciembre de 2026 también:**
- **editar un paciente** (`PATCH /patients/{id}`, permiso `patients:update`);
- **marcar que el paciente confirmó** el turno (`PATCH /appointments/{id}/confirmation`, permiso `appointments:confirm`), mandando el horario que se espera encontrar;
- **dos profesionales** en un turno (`professional_ids`, al crear y al mover).

**No se puede:**
- borrar pacientes;
- marcar otra asistencia que no sea la confirmación (llegó, atendido, no vino);
- leer la historia clínica, los pagos o los mensajes.

**Límites:**
- 90 pedidos por minuto y 20 escrituras por minuto;
- 10.000 registros sensibles (turnos y pacientes) por día y **por clínica, compartidos entre todas sus claves**. Se reinicia a las 00:00 UTC (21:00 en la Argentina). Hasta el 9/12/2026 contaba el tamaño de página pedido aunque volviera vacía; desde el 10/12, solo las filas que devuelve;
- **9/12/2026:** el cupo se agotó a las 16:25 entre Turnia y otra app del consultorio («App Caja Consultorio», de la secretaria, que gastó la mitad; Mininni ya la ajustó). Smile respondió «Retry-After: 86400» y Turnia pausó las escrituras de Sofi 24 horas. Desde el 10/12, Turnia nunca espera más allá del reinicio del cupo (`smileRetryAt`), y la migración `2026-12-10-smile-espera-24h` borró esa pausa;
- **Si Smile Connect pide esperar, el paciente igual tiene respuesta (10/12):** durante la pausa salen los WhatsApp que ya estaban listos. Si la espera es de más de 15 minutos, cada paciente con un pedido pendiente (turno nuevo, cambio o cancelación) recibe «Recibimos tu pedido… la agenda está demorada… te confirmamos por este WhatsApp», una vez cada 12 horas por turno, y recepción recibe una tarea por cada turno nuevo, que se cierra sola si se confirma (`noticeDelayedRequests`);
- las claves vencen a los 30 días, salvo que se creen sin vencimiento.

## Qué se le pidió a Smile Connect (lo gestionó Mininni): hecho

Smile Connect sumó las tres cosas que se le pidieron:
1. las notas del turno;
2. la prestación;
3. los bloqueos.

Turnia ya usa las tres:
- **Al escribir:** manda la nota completa del turno (ver «Qué va en la nota del turno») y la prestación de Smile Connect cuando se llama igual que la de Turnia. Lo detecta solo con la revisión del OpenAPI (cada 6 horas y en la copia diaria).
- **Al leer:** trae las notas y la prestación de cada turno, y los bloqueos.

## Qué va en la nota del turno

Desde el 26/11 la ficha de un paciente nuevo ya lleva obra social, plan y afiliado, pero la API no deja editar una ficha existente y la cobertura puede cambiar de un turno a otro. Por eso esos datos siguen yendo en las notas del turno, que en la práctica aceptan hasta 200 caracteres (el OpenAPI dice 2.000; ver «La nota nunca falta sin aviso») (`src/lib/smile-connect-note.ts`). Ejemplo:

```
Consulta de implantes · Lo dio Sofi (Turnia)
Obra social: OSDE · Plan: 310 · Afiliado: 61234567801
Motivo: se me movió un implante de abajo
Ficha de salud: Alergias a drogas o medicamentos; Toma anticoagulantes; Otros: hipotiroidismo
```

- **Prestación:** el nombre propio del turno («Consulta de implantes») o la prestación. Si el turno lo cargó el equipo desde el panel, dice «Lo cargó el consultorio en Turnia».
- **Obra social:** la del turno o, si no tiene, la de la ficha. El plan y el afiliado salen de la ficha del paciente, solo si es la misma cobertura.
  - Lo que falta se dice («Plan: no lo dio», «Afiliado: no lo dio», «Obra social: no la dio»), para que recepción lo pida.
  - Particular: «Obra social: Particular».
  - Si la cobertura ya trae el plan («OSDE 210»), no se pide aparte.
- **Motivo:** lo que anotó Sofi al reservar. Si no entra todo, se acorta el motivo; la obra social y la ficha van enteras.
- **Ficha de salud:** lo que marcó con SI y lo que contó aparte. Si todavía no la terminó, dice «Ficha de salud (incompleta)». Si no marcó nada: «no marcó ninguna enfermedad ni medicación». Sin ficha en Turnia, no se menciona: puede tener la de papel en el consultorio.
- **Prestación de Smile Connect (`service_id`):** se manda si el OpenAPI la acepta y hay una sola prestación de Smile Connect con el mismo nombre (sin importar mayúsculas ni acentos). Las prestaciones se guardan en la conexión (`api_services`), así que confirmar un turno no suma pedidos a Smile Connect.

**La ficha se completa casi siempre después de dar el turno** (Sofi la ofrece al confirmarlo). Cuando cambia lo que va en la nota, los próximos turnos que dio Turnia quedan marcados (`appointments.smile_notes_refresh`) y la escritura les suma la línea:
- solo en el modo «Crear, mover y cancelar», con notas en la API, dentro del freno de cambios por hora;
- de a un turno, leyéndolo antes en Smile Connect: si recepción lo movió, espera a que la sincronización lo traiga; si lo canceló, no toca nada;
- sin borrar nada de lo que escribió recepción: reemplaza solo la línea de la ficha que había escrito Turnia; si recepción la cambió, agrega la nueva abajo;
- queda en el registro como «Sumar ficha de salud», con cómo estaba la nota antes;
- si no se puede (otro paciente, dos profesionales, la nota está llena), avisa a los celulares del consultorio con la línea para copiarla a mano.

**Mover no reescribe la nota** (ni en el flujo de Guerra–Mininni ni en el otro): puede tener lo que sumó recepción.

## Cómo funciona en Turnia

Panel → Configuración → Calendario → **Smile Connect por API**. Solo Turnia (admin) carga la clave y cambia el modo.

| Modo | Qué hace |
| --- | --- |
| Apagada (por defecto) | Nada. La clave queda guardada, cifrada. |
| Solo lectura | Trae la agenda y Sofi ofrece y reserva solo lo libre en Smile Connect (con bloqueos y feriados). No escribe nada. |
| Escritura de prueba | Además anota qué escribiría, con la verificación previa, pero sin escribir. |
| Crear turnos | Sofi confirma altas simples después de crearlas y verificarlas en Smile Connect. Recepción coordina cambios, cancelaciones y visitas combinadas. |
| Crear, mover y cancelar | Sofi y el panel crean, mueven y cancelan turnos simples después de verificarlos en Smile Connect. Las visitas combinadas y las restricciones del consultorio van a recepción. |

La escritura real necesita, además, **`SMILE_CONNECT_WRITES=on` en Vercel**. Sin esa variable, «Crear turnos» y «Crear, mover y cancelar» funcionan como «Escritura de prueba».

**Lectura** (`src/lib/smile-connect-link.ts`):
- **Sincronización dosificada para el cupo diario** (con la automatización de cada 10 minutos, `/api/automations/calendario`):
  - de ayer a 4 días: cada 30 minutos en el horario de atención, con una hora de margen (desde el 18/11; antes, de 7 a 22), y cada 2 horas fuera de él;
  - de 4 a 60 días: cada 8 horas.
- **Usa el mismo sincronizador que el userscript** (`syncSmileConnect`). Los bloqueos llegan por `/events` si la clave tiene `events:read`; sin ese permiso va con `skipBlocks`, para no borrar los que ya están en Turnia.
- **Pacientes nuevos:** se leen de a 30 por vuelta.
- **Freno:** si de golpe desaparecen más de 5 turnos, no aplica nada y lo muestra en el panel.
- **Tope propio:** 8.000 lecturas por día, contadas en `smile_connect_connections.api_reads`.
- **Disponibilidad en vivo (`smileBusy`):**
  - lo que no figura libre en Smile Connect cuenta como ocupado para Sofi, al consultar y al reservar (al reservar, se pregunta en el momento);
  - para ofrecer horarios, guarda 2 minutos lo leído; si Smile Connect falla, puede usar datos recientes. Al confirmar, la comprobación en vivo es obligatoria.
- **Copia diaria** (de 3 a 6 de la mañana): pacientes y turnos de 30 días atrás a 120 adelante. Se guardan las últimas 14 en `smile_connect_backups`.

**Escritura** (`src/lib/smile-connect-push.ts`). Es la data operativa del consultorio; hay que asumir que no tiene backup:
- Sofi confirma un turno nuevo solo después de comprobar en Smile Connect el identificador, paciente, horario, profesional y consultorio del alta. Si hay un turno que lo pisa, revierte su propia alta. Si falta respuesta, queda una tarea de recepción y el pedido no se anuncia como confirmado.
- **Sin bucles:**
  - un trigger (`turnia_smile_mark`) marca para escribir solo los cambios que hace Turnia;
  - lo que trae o escribe la sincronización va marcado con `turnia.smile_quiet` y nunca vuelve a Smile Connect.
- **De a un turno, con verificación justo antes:**
  - que el turno de Smile Connect siga a nombre del mismo paciente y en el mismo horario;
  - que tenga un solo profesional;
  - que el horario nuevo siga libre.

  Si algo no coincide, no se toca: queda «para revisar» en el panel y llega un aviso por WhatsApp.
- **Mover = mover el mismo turno de Smile Connect**, nunca cancelar y crear otro. Al reprogramar, `appointments.replaced_by` liga el turno viejo con el nuevo.
- **Pacientes:**
  - se busca por DNI y después por celular, nunca por nombre solo;
  - si no está, se crea con la ficha completa (con lo básico, si Smile Connect la rechaza), sin modificar nunca uno existente.
- **Sin duplicados:** `Idempotency-Key` por turno y por paciente.
- **Registro:** cada cambio queda en `smile_connect_changes`, con cómo estaba antes. Se ve en el panel, en «Detalle».
- **Freno automático:** con más de 15 cambios en una hora se frena la escritura y hay que reanudarla desde el panel.
- **Fuera de la API, siempre «para revisar»:** atendido y ausente no se escriben, y los turnos con dos profesionales se derivan a mano.

## Smile Connect, fuente de la verdad (18/11/2026)

El consultorio no carga ni marca nada en Turnia. Lo que cambia en Smile Connect llega solo, con estos tiempos:

| Qué cambia en Smile Connect | Cómo llega a Turnia | Cada cuánto |
| --- | --- | --- |
| Turnos nuevos, movidos o cancelados, y la asistencia (de ayer a 4 días) | Sincronización cercana | 30 minutos en el horario de atención (según los horarios de los profesionales, con una hora de margen); 2 horas fuera de él y los días que no atiende nadie |
| Turnos de 4 a 61 días | Sincronización lejana | 8 horas |
| Asistencia, cancelaciones o cambios cargados tarde (hasta 30 días atrás) y turnos de 61 a 120 días | Copia diaria aplicada a Turnia (`mirrorSmileBackup`) | Una vez por día, después de la copia (de 3 a 6) |
| Pacientes nuevos (aunque no tengan turno) | Copia diaria, leyendo solo desde el último id (la API pagina por id) | Una vez por día |
| Cambios en los pacientes que ya existían (nombre, DNI, mail, celular y, desde el 26/11, nacimiento, sexo, domicilio y obra social con plan y afiliado) | Copia con la lista completa | Dos veces por semana (cada 3 días y medio) |
| Horario semanal de cada profesional | `syncSmileHours`, a sus horarios de Turnia | 6 horas, y con «Sincronizar ahora» |
| Bloqueos de agenda (vacaciones, fuera de servicio) | Las dos sincronizaciones y la copia, si la clave tiene `events:read` | Igual que los turnos |
| Notas y prestación del turno | A las notas del turno en Turnia (la prestación, adelante) | Igual que los turnos |

**Reglas para no romper nada:**
- **Horarios:**
  - se copian solo las franjas comunes: las de «solo urgencias» o de algunas prestaciones las arma Turnia y no se tocan;
  - un profesional que en Turnia no tiene ningún horario no se habilita solo, porque qué ofrece Sofi lo configura Turnia. Queda anotado en el panel para revisar;
  - si Smile Connect no devuelve el horario de alguien, no se le borra nada (lo libre se verifica igual en vivo);
  - el 18/11 la conversión dio exactamente lo que se cargó a mano ese día (Mininni de lunes a viernes, el jueves hasta 18:30; Coldeira de lunes a miércoles; Fernández los jueves), así que el primer pase no cambia nada.
- **Pacientes:**
  - la primera vez que se ve a un paciente, solo se anota cómo está en Smile Connect (`patient_external_ids.smile_data`). Lo que Turnia ya sabe, como el WhatsApp desde el que escribe, no se pisa con un dato viejo;
  - desde ahí, cada cambio que se haga en Smile Connect pasa a Turnia;
  - **ficha completa (26/11):** lo que Turnia no tiene (nacimiento, sexo, domicilio, obra social, plan, afiliado) se completa con la copia. Lo que ya tiene no se pisa la primera vez, porque la ficha de Smile Connect puede ser vieja y la obra social que le dio a Sofi, nueva. Desde ahí, si recepción cambia la obra social allá, pasa a Turnia con su plan y afiliado (los de la anterior se reemplazan). Un dato que se borra allá no se borra en Turnia;
  - si cambia el celular, el anterior queda vinculado para que Sofi lo siga reconociendo;
  - una ficha de Turnia unida a dos de Smile Connect no se toca;
  - los pacientes que Turnia no tiene entran de a 1.000 por copia;
  - **por qué la lista completa va dos veces por semana:** es lo que más gasta del cupo diario (100 lecturas cada 100 pacientes). Leída todos los días, se comía el cupo y la sincronización cercana pasaba a cada hora y la lejana a una vez por día.
- **Bloqueos:**
  - sin el permiso `events:read`, los bloqueos de Turnia no se tocan y no se avisa nada al consultorio (no es un problema de la clave). Se vuelve a probar una vez por día;
  - un bloqueo de un profesional que Smile Connect ya no lista no entra, porque en Turnia quedaría como bloqueo de toda la clínica.
- **Turnos que «desaparecen» de una ventana:** que no aparezcan no prueba que se borraron. Recepción pudo moverlos a otro día fuera de la ventana. Antes de darlos de baja, se pregunta por cada uno a Smile Connect (1 lectura; son como mucho 5, porque con más se frena todo). Si sigue existiendo, se actualiza con su día nuevo. Si Smile Connect no contesta, la vuelta se corta sin dar de baja nada. En la copia diaria se busca primero en la propia copia.
- **Notas:**
  - en los turnos que vienen de Smile Connect, mandan las notas de Smile Connect;
  - en los que dio Turnia (Sofi o el panel) y recepción copió allá, se conserva el motivo del paciente, que usa el resumen de las 10. Antes se pisaba con el nombre del consultorio.
- **Copia diaria:**
  - se aplica en la vuelta siguiente a la copia, no en la misma;
  - si de golpe faltan más de 5 turnos en una ventana, esa ventana no se aplica;
  - si falla, queda el error en el panel y se prueba con la copia del día siguiente.
- **Agenda del panel:** con Smile Connect prendido ya no pide marcar asistencia. Dice cuántos turnos pasados siguen sin marca en Smile Connect y cuántos de Turnia no aparecen allá (por ejemplo, un turno de Sofi que recepción no copió).

**Avisos técnicos a Axel (26/11): solo indisponibilidades operativas.** Se avisa cuando la escritura queda frenada, se rechaza la clave necesaria para operar o la API falla en dos comprobaciones actuales. Una copia atrasada o un error histórico no bastan para afirmar una caída.

Los horarios copiados, los profesionales para revisar, las copias diarias, la antigüedad de la clave y el permiso opcional `events:read` se consultan en el panel; no generan WhatsApp ni email técnico. Si WhatsApp falla, se usa n8n como respaldo. La aceptación de n8n conserva la deduplicación y no causa otro email cada hora; no se confunde con una entrega confirmada de Gmail. Solo se reintenta el aviso si ningún canal lo aceptó.

**Comparación con buenas prácticas (18/11/2026).** Se revisaron guías de integraciones por consulta periódica de una API y de sincronización en los dos sentidos con un sistema que manda: Merge, Truto, Jenifer Ciuciu-Kiss («Incremental API Sync») y cómo lo hacen Weave y NexHealth con los sistemas de los consultorios.

| Buena práctica | Cómo está |
| --- | --- |
| Un solo sistema que manda («source authority»), con dueño por campo | Sí. Manda Smile Connect; el motivo de los turnos de Sofi es de Turnia |
| Escrituras idempotentes y verificadas después de escribir | Sí (`Idempotency-Key` y verificación en Smile Connect antes de confirmar) |
| Sin bucles: lo que se trajo no vuelve | Sí (`turnia.smile_quiet` y el trigger `turnia_smile_mark`) |
| No borrar por una respuesta a medias | Sí: ventana incompleta, freno con más de 5 faltantes y, desde el 18/11, pregunta por cada faltante |
| Respetar los límites (`Retry-After`, reintentos espaciados, cupo) | Sí, con reserva para confirmar turnos |
| Frecuencia según cuánto cambia cada dato | Sí: turnos cercanos 30 min, lejanos 8 h, horarios 6 h, pacientes 2 veces por semana. Weave sincroniza la disponibilidad cada 15 a 20 minutos; Sofi la mira en vivo |
| Conciliación periódica completa | Sí (copia diaria aplicada a Turnia) |
| Medir la frescura y avisar | Sí, avisos a Axel por WhatsApp (y n8n de respaldo) |
| Probar en sombra antes de escribir de verdad, con interruptor y freno automático | Sí («Escritura de prueba», `SMILE_CONNECT_WRITES`, freno con más de 15 cambios por hora) |
| Traer solo lo que cambió (`updated_since` o webhooks, como NexHealth) | **Listo en Turnia; falta que Smile Connect lo sume a su API** (ver «Pedido a Smile Connect»). Turnia lo detecta solo en el OpenAPI y lo usa en cuanto aparece |
| Historial de corridas para diagnosticar | Sí (`smile_connect_runs`): tipo, duración, lecturas y resultado de cada paso. En el panel, «Historial de sincronizaciones»; se borra a los 30 días |
| Avisos que llegan aunque la demo pública esté pausada | Sí: los avisos internos a Axel ya no dependen del selector de la demo; si el WhatsApp falla, van a n8n (`axel.aviso`) |
| Renovar las claves cada tanto | Sí: la clave es sin vencimiento para que no se corte sola, y a los 6 meses Axel recibe el recordatorio de renovarla |

### Pedido a Smile Connect para el 10/10 (actualizado el 9/12)

**Estado al 9/12/2026:** Smile Connect sumó editar pacientes, marcar la confirmación y turnos con dos profesionales (puntos 1, 3 y 4; ver «Lo que sumó Smile Connect en diciembre de 2026»), y la clave nueva tiene `events:read` (punto 5). **Solo falta el punto 2: `updated_since` o webhooks.** Turnia ya está lista y lo usa en cuanto aparezca.

**Recuperación de pedidos ante errores transitorios (26/11).** Un 500, timeout o caída temporal se guarda con método, ruta y referencia del proveedor, sin consultas ni credenciales. Cada pedido tiene su propia espera en `appointments.smile_retry_at`: 3, 15, 60, 120, 300 y luego 600 segundos, hasta ocho intentos. El primer reintento corto se hace en la petición; los siguientes los recoge la automatización de calendario de cada diez minutos. No se bloquean otros pedidos por el 500 de uno. Los 429 conservan la espera y el cupo del proveedor. En el tercer fallo se avisa al consultorio; al agotarse los intentos queda una tarea de revisión y el paciente recibe un aviso sin prometer confirmación.

Si `POST /appointments` devuelve `500 internal_error` al incluir notas o prestación, primero busca el turno exacto (paciente, profesional, inicio y fin). Si ya existe lo recupera; si no existe y vuelve a comprobar que el horario está libre, prueba el alta básica con una clave idempotente propia. Conserva paciente, profesional, consultorio y horario; los campos omitidos y la referencia del error quedan en el registro, y la prestación y el motivo siguen disponibles en Turnia y en el resumen al equipo. Si la lectura falla, encuentra duplicados o el horario se ocupó, no hace este segundo POST. También verifica el alta básica antes de confirmar.

En «Para revisar en Smile Connect», el administrador puede **Reintentar este pedido**: reabre solo una reserva futura y pendiente, de la clínica seleccionada, con las mismas claves idempotentes. Antes de crear se concilia el paciente, profesional, inicio y fin exactos con Smile Connect; una confirmación exige leer el turno y verificar que no se superpone. Si se recupera, se resuelve la tarea y vence el aviso pendiente antiguo para no mandar después «sigue pendiente». Las transacciones abortadas por deadlock o serialización se revierten y se reintentan completas; nunca se continúa en una transacción abortada.

El texto que se les mandó el 26/11 (lo mandó Mininni):

> Hola, equipo de Smile Connect. ¡Gracias por sumar los campos nuevos al alta de pacientes! Ya los estamos usando: cada paciente nuevo que agenda Sofi entra con nacimiento, obra social, plan y afiliado. Para que la integración quede completa les pedimos, por orden de importancia:
>
> 1. **Editar un paciente: `PATCH /patients/{id}`** (permiso `patients:update`), con los mismos campos del alta. Hoy, si un paciente que ya existe cambia de obra social o de celular, o le faltan datos, solo lo puede corregir recepción a mano.
> 2. **Traer solo lo que cambió: `updated_since` (fecha y hora ISO 8601) en `GET /appointments` y `GET /patients`**, con los creados, modificados y cancelados (también la asistencia) desde ese momento. También sirve un webhook firmado (HMAC) por cada cambio. Hoy tenemos que releer la agenda entera cada 30 minutos: los cambios de recepción tardan en llegar y se gasta el cupo diario.
> 3. **Marcar la confirmación del paciente en el turno** (por ejemplo, `attendance: "Confirmed"` en el `PATCH`), para que cuando el paciente le confirma a Sofi por WhatsApp, recepción lo vea en la agenda.
> 4. **Turnos con dos profesionales al crear y mover** (`professional_ids` en vez de `professional_id`). Hoy esos turnos los carga recepción.
> 5. **Revisar el permiso `events:read` de nuestra clave:** `GET /events` nos devuelve 403 aunque la clave se creó con todos los permisos.
>
> ¡Gracias!

**Qué hace Turnia cuando aparezca `updated_since`** (lo detecta solo en el OpenAPI, con la revisión diaria o al cargar la clave):
- **Cambios:** cada 10 minutos de día y cada 30 de noche, trae solo lo que cambió, con páginas de 20 (el cupo cuenta el tamaño de página). Incluye la asistencia marcada tarde y los cambios de pacientes.
- **Marca de agua:** avanza solo si todo se aplicó y se pide con 2 minutos de margen.
- **Ventanas:** pasan a ser una conciliación (la cercana cada 3 horas, la lejana cada 12) y siguen siendo las que dan de baja lo borrado.
- **Aviso de agenda atrasada:** a los 90 minutos sin cambios traídos.
- **Si Smile elige otro nombre de parámetro o un webhook:** es un cambio chico en `scSupportsDelta` y `pullSmileChanges` (`src/lib/smile-connect-api.ts` y `src/lib/smile-connect-link.ts`).

**Falta para Guerra–Mininni:**
- el control en producción por computer use (tarea 10 de `TAREAS_COMPUTER_USE.md`);
- de Smile Connect, solo `updated_since` o webhooks;
- prender las tres opciones nuevas cuando lo hable con el consultorio (Configuración → Agenda e integraciones → «Smile Connect por API»).

La clave la dio Mininni con todos los permisos que ofrece Smile Connect. El control del 19/11 confirmó un rechazo **403 al leer `/events`** con esa misma clave. **Resuelto en diciembre de 2026:** la clave nueva lee `/events` sin problema. El usuario pidió conservarla: hay que revisar la habilitación de esa operación con Smile Connect antes de decidir una renovación. Desde el PR #238, el panel distingue 403 de 404 y «Sincronizar ahora» vuelve a probar sin cambiar la clave; un 404 de la ruta no se diagnostica como falta de permisos.

Pruebas: `src/test/smile-connect-api.integration.test.ts`, bloque «Smile Connect como fuente de la verdad». Cada regla tiene una verificación de mutación: sin ella, su prueba falla.

## Confirmación en el mismo mensaje por chat (25/11/2026)

Por WhatsApp o web, reservar, mover o cancelar ya no termina siempre en «pendiente»: la herramienta escribe el pedido en Smile Connect al momento y espera hasta `SMILE_CHAT_WAIT_MS` (7 s por defecto; 0 vuelve al flujo anterior). Si Smile Connect confirma a tiempo, Sofi lo dice en su respuesta y el aviso al paciente de ese pedido queda en `en_chat` (no sale). Si el horario se ocupó o lo tiene que revisar recepción, también lo dice. Lo que no llega a tiempo sigue solo, con el aviso posterior de siempre. Por teléfono se sigue comprobando con `consultar_estado_turno`; desde el panel, sin espera.

## Avisos al consultorio por WhatsApp (`src/lib/clinic-notices.ts`)

**Qué avisa:** cuando Sofi da, mueve o cancela un turno a pedido de un paciente, les llega el detalle a los celulares cargados en Panel → Configuración → «Avisos por WhatsApp».

**Qué lleva el aviso:**
- día y hora, y profesional;
- prestación y el motivo que contó el paciente;
- paciente, celular y DNI;
- al mover, el horario anterior; al cancelar, el motivo de la cancelación.

**Cómo funciona:**
- Cada celular elige qué avisos recibe y tiene un botón de «aviso de prueba».
- Lo que hace el propio equipo (panel o WhatsApp con acceso total) no se avisa.
- Salen por la línea de WhatsApp del consultorio o por la general de Turnia.
- Si fallan, se reintentan cada 10 minutos (hasta 5 veces o un día).

También avisan cuando algo quedó «para revisar en Smile Connect».

## QA del 18/11/2026: lista para otras clínicas

QA de toda la integración, contra un Smile Connect simulado. Nunca contra el real, porque la Sofi de Guerra–Mininni está en producción. Lo que se encontró y se corrigió:

- **El mejor flujo era solo de Guerra–Mininni.** La confirmación diferida (el pedido queda guardado y se confirma por WhatsApp después de verificarlo), los horarios verificados en cada consulta y mover o cancelar verificando en Smile Connect estaban atados a su id. Ahora es una opción por conexión (`smile_connect_connections.api_deferred`), prendida por defecto. Guerra–Mininni no cambia; una clínica nueva arranca igual. Con `false`, Sofi confirma dentro de la reserva (flujo anterior, que sigue probado).
- **Familias que comparten celular.** Si el paciente no tenía DNI en Smile Connect, se tomaba la única ficha con ese celular: el turno de un hijo podía quedar a nombre de la madre, y el vínculo quedaba guardado. Ahora, por celular, también tiene que coincidir el nombre (primer nombre y apellido).
- **DNI repetido en Smile Connect.** Antes se creaba una tercera ficha. Ahora queda para recepción, sin crear nada.
- **El cupo diario de lecturas (10.000, Turnia usa 8.000).**
  - **El problema:** con unos 146 turnos en la ventana cercana, cada sincronización gasta 200 lecturas (dos páginas de 100). Con 35 por día, más la ventana lejana y la copia, se podía pasar el tope a media tarde. Desde ahí, las confirmaciones de los pacientes esperaban hasta las 21, cuando se renueva.
  - **Qué se hizo:**
    - siempre quedan 1.000 lecturas para confirmar y verificar los turnos de Sofi (`WRITE_RESERVE`);
    - la sincronización cercana se espacia según lo que queda del cupo y del día;
    - la lejana y la copia corren solo si alcanzan;
    - una lectura rechazada no gasta cupo.
- **Clave vencida o revocada.** Antes solo se veía en el panel, y Sofi derivaba todos los pedidos sin que nadie se enterara. Ahora avisa por WhatsApp a los celulares de avisos del consultorio, y a n8n (`smile.clave`), una vez cada 12 horas.
- **Profesionales.**
  - **Cambio de nombre en Smile Connect.** Antes, si cambiaban el nombre de un profesional (o los nombres no coincidían), cada sincronización creaba otro profesional en Turnia. Ahora manda el vínculo guardado.
  - **Vínculo a mano.** Se puede vincular a mano desde el panel (profesional y consultorio).
  - **Un solo consultorio.** Si el profesional no tiene consultorio por defecto y la clínica tiene uno solo, se usa ese.
- **Zona horaria.** Al cargar la clave, avisa si la de Smile Connect no coincide con la del consultorio en Turnia.
- **Ventana incompleta.** Si una vuelta no pudo leer todos los pacientes nuevos (se leen de a 30), ya no da de baja en Turnia un turno que sigue en Smile Connect.

- **Horarios verificados para Sofi (18/11/2026).** En una charla real Sofi dijo que Mininni no tenía lugar hasta diciembre y sí quedaban algunos. Cada día tarda de 3 a 5 segundos en `/availability`; se consultaban de a cuatro con un tope de 12 segundos, y los días que no llegaban a revisarse contaban como llenos. Ahora:
  - se consultan solo los días en que el profesional atiende en Turnia, seis a la vez, los más cercanos primero, con un tope de 14 segundos (Sofi espera 20);
  - un día que no se pudo verificar sigue sin ofrecerse, pero la herramienta lo devuelve en `dias_sin_revisar` y le dice a Sofi que vuelva a buscar desde ahí en vez de decir que no hay turnos.
  - Medido contra la API real: del 18/11 al 2/12 (nueve días de lunes a jueves) en 7,7 segundos.

Pruebas: `src/test/smile-connect-qa.integration.test.ts`, con una verificación de mutación: sin cada arreglo, su prueba falla.

**También resuelto el 18/11:** las tres opciones que seguían atadas a Guerra–Mininni en el código ahora son de cada clínica:
- **la verificación de identidad** para gestionar un turno desde otro número (`clinics.verify_appointment_access`, en Turnos y urgencias);
- **la ficha de salud** (`clinics.health_form`, en Consultorio);
- **los días del resumen** (`clinics.summary_last_weekday`, en Equipo por WhatsApp).

Guerra–Mininni recibió sus valores con una migración de una sola vez y no cambia. El código ya no tiene el id de ninguna clínica.

## Para sumar otra clínica con Smile Connect

1. **Clave:** que el consultorio cree en Smile Connect una clave **sin vencimiento**, con los permisos de lectura (incluidos `events:read` y `services:read`) y de escritura de abajo (incluidos `patients:update` y `appointments:confirm`).
2. **Cargarla:** Turnia la carga en Configuración → Agenda e integraciones → «Smile Connect por API».
3. **Revisar lo que muestra:**
   - el nombre de la clínica;
   - que no haya aviso de zona horaria;
   - que cada profesional activo quede vinculado con su consultorio. Si no, «Vincular» a mano.
4. **Avisos:** cargar los celulares en «Equipo por WhatsApp» (le llegan los avisos, incluido el de la clave) y mandar uno de prueba.
5. **Opciones de la clínica** (Configuración → Turnos y urgencias, Consultorio y Equipo por WhatsApp): la verificación de identidad desde otro número, la ficha de salud si la usa (en Consultorio) y los días del resumen.
6. **Probar por etapas:** seguir los pasos 5 a 8 de abajo («Solo lectura», «Escritura de prueba», «Crear turnos», «Crear, mover y cancelar»), con el consultorio mirando su Smile Connect.
7. **Controlar el cupo:** mirar «Lecturas de hoy» los primeros días. Si llega cerca de 7.000, la sincronización se espacia sola.

## Para activarlo

1. ~~Mergear el PR~~ (hecho el 16/11; el esquema se aplica solo en el build).
Los pasos 3 a 8 están, listos para una IA con computer use, en la **tarea 7** de [`TAREAS_COMPUTER_USE.md`](TAREAS_COMPUTER_USE.md).

2. ~~Que el consultorio cree en Smile Connect una clave **sin vencimiento**~~ (hecho el 16/11):
   - **para leer:** `clinic:read`, `professionals:read`, `boxes:read`, `availability:read`, `appointments:read`, `patients:read`, `events:read` y `services:read` (los dos últimos, desde noviembre de 2026; la clave del 16/11 no los tiene);
   - **para escribir:** además, `patients:create`, `appointments:create`, `appointments:reschedule` y `appointments:cancel`;
   - **para las opciones de diciembre de 2026:** `patients:update` (actualizar datos del paciente) y `appointments:confirm` (marcar confirmado). La clave de diciembre ya los tiene.
3. Panel → Calendario → «Smile Connect por API» → pegar la clave. Revisar el nombre de la clínica y los profesionales vinculados.
4. Cargar los celulares de los avisos y mandar un aviso de prueba.
5. **«Solo lectura» unos días:**
   - ver que la agenda coincida;
   - ver que Sofi no ofrezca horarios ocupados;
   - después de la primera sincronización, desinstalar el userscript de Tampermonkey (ya no hace falta).
6. **«Escritura de prueba» unos días:** revisar en el registro que lo que escribiría sea correcto.
7. Con el consultorio mirando su Smile Connect:
   - poner `SMILE_CONNECT_WRITES=on` en Vercel y elegir «Crear turnos»;
   - probar con un paciente ficticio en un horario que elijan ellos;
   - avisar a recepción que deje de copiar a mano los turnos de Sofi.
8. Después de unos días sin problemas, «Crear, mover y cancelar».
9. **Opciones de diciembre de 2026**, de a una y con el consultorio al tanto: «Marcar confirmado», «Actualizar datos del paciente» y «Turnos con dos profesionales» (en «Más cosas que escribe en Smile Connect»).

**Para apagar al instante:** modo «Apagada» (o quitar la clave). Lo pendiente de escribir se descarta.

## Pruebas

- `src/test/smile-connect-qa.integration.test.ts`: el QA del 18/11 (otra clínica, familias, DNI repetido, cupo, clave rechazada, profesionales, zona horaria).
- `src/test/smile-connect-api.integration.test.ts`: contra un Smile Connect simulado en memoria. Cubre la clave, la lectura, la disponibilidad, los modos, crear, mover, cancelar, las verificaciones, el freno, la idempotencia, las notas y la copia diaria.
- `src/test/smile-connect-extras.integration.test.ts`: las tres opciones de diciembre de 2026 (marcar confirmado, actualizar datos del paciente y turnos con dos profesionales), contra un Smile Connect simulado.
- `src/lib/smile-connect-patient-patch.test.ts`: qué datos del paciente se mandan y cuáles no, para no pisar a recepción.
- `src/test/clinic-notices.integration.test.ts`: los avisos, con WhatsApp simulado.
- `src/lib/smile-connect-api.test.ts`: las conversiones.

El 14/11 también se verificó **solo lectura** contra el Smile Connect real del consultorio, en una base local que después se borró:
- **profesionales:** se vincularon solos por nombre;
- **turnos y pacientes:** entraron completos y la segunda vuelta trajo los pendientes sin duplicar nada;
- **horarios:** los que ofrecería Sofi estaban todos libres en Smile Connect (y respetó un feriado);
- **escrituras:** cero.
