# Migración de Turnia a una base gratuita — 14/12/2026

> **15/12/2026 · baja de Neon autorizada y ejecutada:** Turnia y Mindlin ya usan sus Supabase Free independientes y fueron verificadas. Vercel confirmó la eliminación de la instalación Neon y de las dos bases antiguas; las apps siguieron respondiendo correctamente. La instalación queda temporalmente `Deletion Pending` mientras se liquida el consumo previo, según el cierre de facturación de Marketplace. Se conservaron respaldos cifrados; ya no hay copia de recuperación en Neon. Ver [registro del cierre](MIGRACION_BASE_GRATUITA_2026-12-14.md).

## Retiro de Neon — 15/12/2026

- Axel autorizó eliminar Neon al confirmar Turnia y Mindlin migradas y verificadas. Se verificó `/api/health`: HTTP 200, `database:ok`, y la salud de Mindlin: HTTP 200, configuración completa. El endpoint viejo de Turnia estaba `idle` desde el corte y ya no atendía estas consultas.
- Vercel confirmó `Integration Deleted` de `icfg_NtoOR4Y5MhCfzGCD8VdpNkOn`, incluidos únicamente `mute-queen-25152948` (Turnia) y `shy-cloud-83860819` (Mindlin). La organización Neon dejó de estar disponible. Se retiraron las variables antiguas y el puente temporal; las cuatro conexiones de Supabase se conservaron solo en Production, manteniendo los previews aislados de esa base.
- Respaldo completo adicional de Turnia antes de retirar el origen: Actions [49635387376](https://github.com/axellaban/turniasalud/actions/runs/49635387376), correcto, descargado y autenticado AES-GCM; 95.383.729 bytes cifrados. Se conserva fuera del repo con permisos restringidos, junto con la copia inicial cuya restauración ya fue verificada. Los respaldos diarios/semanales siguen habilitados.
- Después de retirar Neon, Turnia conservó HTTP 200 con `database:ok`, y Mindlin HTTP 200 con configuración completa. No se enviaron mensajes ni se dieron, movieron o cancelaron turnos para comprobarlo.
- El panel muestra temporalmente `Deletion Pending`: la instalación está en cierre de facturación, no conserva bases operativas. Vercel prevé 24 horas para recibir la factura final; la medición previa mostraba USD 15,33 en diciembre, sujeta al cierre. https://vercel.com/docs/integrations/create-integration/billing#refunds-after-installation-deletion.
- **Recuperación:** ya no se puede volver a Neon ni usar las conexiones antiguas. Restaurar el respaldo cifrado a una base aislada, verificarlo y coordinar un nuevo cambio si fuera necesario. El registro histórico de abajo describe el traslado anterior, no un origen que siga disponible.

---


Axel autorizó migrar Turnia a una opción gratuita y pidió conservar el funcionamiento de producción. Mindlin queda en su Neon actual. **Completada el 14/12/2026 a las 22:53 de Buenos Aires: producción usa Supabase Free. Mindlin sigue en su Neon.**

## Destino y bloqueo de capacidad

Se intentó crear Supabase Free en la cuenta de Axel desde Vercel. El proveedor lo impide porque `axellaban` alcanzó sus dos proyectos activos gratuitos. No se aceptó un plan pago.

- `amoblaia`: activo, organización homónima. No modificar.
- `supabase-lorito`: activo, organización de Vercel `laban's projects`, referencia `mvjtfofczavaewtozjqh`, conectado a `enviaunlorito`. El panel mostró 83 MB, 0 usuarios de Auth en el ciclo y 216 solicitudes en la última hora. Las solicitudes pueden incluir administración e infraestructura: estos datos **no prueban que la aplicación esté en desuso**.
- `n8n`: organización con un proyecto pausado. No cuenta para el cupo y no se reactivó.

Antes de pausar otro proyecto, Axel debe confirmar cuál puede quedar inactivo. El registro `TRASPASO_CONFIGURACION.md` ya indica no pausar ni modificar los demás proyectos. Pausar conserva los datos, pero la aplicación dependiente deja de poder consultar esa base. Mientras Turnia ocupe el lugar, no se pueden tener los tres proyectos activos en Free.

**Decisión posterior de Axel:** usar su cuenta `labanarzubi@gmail.com` para Supabase y conservar los proyectos actuales. Axel confirmó ese correo y se dejó cargado en el formulario de alta, sin enviar el registro. Verificar el cupo real de esa cuenta y la propiedad antes de provisionar la base; la conexión de Turnia continúa en Neon. Si hace falta crear una cuenta, el registro inicial lo completa Axel: la sección 4.2 de https://supabase.com/aup prohíbe las altas automatizadas sin permiso del proveedor. Una cuenta existente puede iniciar sesión normalmente.

## Preparación realizada

- Código de producción verificado: `56189336538cce0b88369d3cdf5c2c95e0c0deee`, despliegue `dpl_3YE2RnxM8hpwJ3ecTjA1ZhfNTMGo`. El proyecto usa PostgreSQL por TCP con `postgres`, transacciones y `prepare:false`; contempla Supabase, sin el driver HTTP de Neon.
- Origen: Neon `mute-queen-25152948`, rama `br-cold-wildflower-b6ubnhi1`, PostgreSQL 18.7. Inventario de solo lectura: 90 tablas en `public`; `pg_database_size` devolvió 144.203.776 bytes. La métrica de almacenamiento del proveedor consultada antes rondaba 168 MB y tiene otro corte/alcance.
- Respaldo consistente de `public` con `pg_dump` 19, formato custom, sin propietarios ni permisos: 95.199.378 bytes. Guardado temporalmente fuera del repositorio con acceso restringido; no compartir ni subir a Git. Tomar una copia nueva y controles del mismo snapshot antes del corte definitivo.
- Extensiones del origen: `plpgsql`, `btree_gist`, `pgcrypto`, `pg_session_jwt`. El volcado por esquema no incluye las definiciones de extensiones: preparar las necesarias en destino y comprobar dependencias; no instalar la extensión de autenticación de Neon a ciegas.
- Hay 11 políticas RLS `turnia_server_access` para el rol `turnia_server`; no usan JWT. Preparar el rol correspondiente sin darle acceso público ni una clave nueva por defecto. Conservar RLS y comprobar que los roles anónimos de Supabase no puedan leer las tablas.
- Pruebas con Node 24 y datos ficticios en un PostgreSQL 16 local aislado, sin credenciales de producción ni llamadas a ElevenLabs/Smile Connect reales: tipos y lint pasaron; la corrida completa pasó 1.155 pruebas y tuvo un timeout de 5 s en una prueba del Laboratorio. El archivo de esa prueba se repitió con 20 s de límite y pasó sus 12 pruebas sin cambiar el código. El build también pasó. Esto valida el comportamiento actual con proveedores simulados; todavía no valida una conexión al proveedor de destino.
- Se restauró el archivo completo en un PostgreSQL 17.12 local separado, protegido por contraseña y accesible solo desde la computadora: importación correcta en 10,95 s, 90 tablas y 11 políticas. Se generó un manifiesto privado con SHA-256 del archivo, recuentos y huellas por tabla: 23.376 filas en esa copia. No confundirla con una copia final ni con una importación a Supabase; producción siguió recibiendo cambios después del snapshot.
- En bases sintéticas separadas de esa restauración, PostgreSQL 17 pasó las 109 pruebas de `db.integration`, `reschedule.integration` y `smile-connect-api.integration`, con los proveedores simulados. Ninguna prueba usó los datos de pacientes del respaldo. El PostgreSQL temporal se detiene al terminar la comprobación.
- Axel informó que recuperó la línea con otra IA. Esta migración no modifica ni reinicia WAHA.

## Alternativas revisadas

- **Supabase Free:** 500 MB, región São Paulo, pooling; el tamaño actual cabe. Resolver cupo y respaldo externo antes del cambio.
- **Prisma Free:** 200.000 sentencias al mes; al agotarlas deja de aceptar consultas. Una muestra corta del origen registró 18 transacciones confirmadas en 1,56 minutos, descontando la consulta de diagnóstico; extrapoladas rondarían 498.000/mes. Transacciones y sentencias facturables no son equivalentes, y la muestra no es una medición mensual. Hay riesgo suficiente para no elegirlo sin una medición mayor y reducción comprobada del consumo.
- **Aiven Free:** 1 GB, backups, 20 conexiones, sin pooler ni elección de región. Requiere validar latencia y conexiones agregadas de Vercel antes de considerarlo para esta aplicación.

## Pasos del cambio (completados el 14/12, ver cierre al final)

1. Resolver el destino gratuito sin afectar una aplicación no autorizada.
2. Importar y verificar todas las tablas, datos, secuencias, índices, funciones, triggers, políticas y permisos contra el mismo snapshot. Probar la biblioteca real y las transacciones en destino con escrituras sintéticas revertidas.
3. Preparar respaldo externo y restauración verificable; medir tamaño, conexiones y tiempos de respuesta con margen para crecer.
4. Preparar una publicación de producción sin asignarle los dominios automáticamente. No conectar producción a una base vacía.
5. Resolver la copia final y las escrituras en curso (incluidos webhooks y trabajos diferidos), para evitar que queden cambios en dos bases. No asumir que basta con cambiar `DATABASE_URL`.
6. Hacer el corte, verificar salud, panel, agenda y colas; mantener el origen disponible para volver atrás. No borrar Neon ni cancelar la instalación compartida con Mindlin.
7. Tras observar estabilidad, retirar únicamente el consumo de Turnia del origen y actualizar el informe de costos. No prometer ahorro ya materializado antes del corte.

Fuentes oficiales revisadas:
- https://supabase.com/docs/guides/platform/billing-on-supabase
- https://supabase.com/pricing
- https://www.prisma.io/postgres/free-postgresql-hosting
- https://aiven.io/docs/products/postgresql/concepts/pg-free-tier
- https://aiven.io/pricing/postgresql
- https://vercel.com/docs/deployments/promoting-a-deployment

## Destino provisionado y pruebas del corte

- Axel creó/ingresó manualmente con `labanarzubi@gmail.com`. Se verificó esa identidad en el perfil de Supabase y el cupo de la organización Free `a13i`.
- Proyecto `turniasalud`, referencia `fatqpzrfbzmatdgouqkh`, PostgreSQL 17.12 en São Paulo. No se contrató ningún plan pago. Data API desactivada y sin permisos de lectura para `anon`/`authenticated`.
- Importación correcta: 90 tablas, 11 políticas, 126.383.795 bytes físicos en ese momento. Las 23.376 filas del snapshot coincidieron individualmente por clave primaria y huella de contenido. Una actualización posterior agregó las novedades recibidas mientras se preparaba el traslado.
- `DATABASE_HANDOFF_URL` fue un secreto temporal exclusivo de Production. El control quedó en `destination`; la publicación final conecta directamente a Supabase y la variable quedó vacía (puente desactivado). No restaurar su valor en la app actual: el origen ya no es la base operativa.
- El puente conserva los objetos de consulta perezosos de postgres.js y sus fragmentos SQL. Cada consulta/transacción sostiene una barrera compartida hasta terminar; el operador toma la barrera exclusiva, copia el delta, verifica todas las huellas y cambia la fase en la misma transacción de control. Los procesos anteriores deben haber drenado durante al menos el máximo de 300 segundos antes del corte.
- El delta no ejecuta los triggers de negocio del destino al copiar: conserva exactamente sus estados, restituye índices/constraints y verifica las FK antes del commit. Esto evita volver a poner turnos antiguos en la cola de Smile Connect.
- Seis pruebas de integración nuevas con dos bases locales descartables pasaron: fragmentos/JSON, rollback, trabajo en curso, errores sin fallback al origen, bigint sin pérdida, swaps únicos, FK, triggers y rechazo de escrituras tardías. Typecheck, lint y build pasaron. No se crearon ni modificaron turnos de pacientes como prueba.

## Respaldo y recuperación

Workflow `.github/workflows/database-backup.yml`, habilitado únicamente después del corte mediante `TURNIA_DATABASE_BACKUP_ENABLED=true`:

- Diario a las 04:00 de Buenos Aires: esquema y datos completos, excepto el contenido de dos tablas de medios comerciales regenerables (`sales_outreach_previews`, `web_audios`). No excluye datos clínicos, conversaciones, agenda, configuraciones ni listas de espera.
- Domingos: copia completa, incluidos esos medios. También permite lanzar una copia completa manual. La distinción evita consumir los 5 GB de egreso Free copiando las mismas imágenes/audio en hexadecimal todos los días.
- AES-256-GCM con clave aleatoria de 32 bytes; GitHub conserva solo archivos cifrados y manifiestos sin datos personales durante siete días. La prueba sintética verificó descifrado autenticado y rechazo/borrado de la salida si se altera el archivo.
- Conexión y clave en secretos de Actions; copia de recuperación local con permisos 0700/0600 en `~/.config/turnia/migration-20261214/`. Nunca subir ese directorio al repositorio ni pegarlo en un chat.
- Restaurar primero en una base aislada: `node scripts/database-backup.mjs decrypt archivo.enc archivo.dump` con `TURNIA_BACKUP_KEY` en el entorno privado. Preparar extensiones/rol `turnia_server`, filtrar la creación/comentario de `public` del TOC, y usar `pg_restore --no-owner --no-acl`. Verificar permisos y huellas antes de conectar una app.
- Una copia diaria permite recuperar todos los datos de operación de ese día; para recuperar también medios comerciales, extraer únicamente los datos de esas dos tablas de la última copia completa semanal. Los medios creados después de esa copia pueden regenerarse.

## Herramienta de operación (no ejecutar sin revisar el destino)

`scripts/database-handoff.mjs` requiere un directorio privado `TURNIA_MOVE_TASKDIR` con `source.json` y `destination-session.json`, cada uno con `{ "url": "..." }`. Para mutaciones exige también `TURNIA_ALLOW_DATABASE_MOVE=1`. Modos: `inspect`, `precopy`, `install`, `guards`, `cutover`. `cutover` no cambia dominios ni variables: solo confirma la fase tras el delta verificado. Si falla antes de confirmar, Neon sigue siendo el origen y no debe promoverse la publicación final. Los errores se guardan solo en el directorio privado, nunca en CI o Git.

Después de aceptar escrituras en Supabase, **no alcanza con promover un despliegue viejo para volver a Neon**: primero hay que detener/drenar las escrituras en el destino, copiar y verificar el delta inverso y recién entonces cambiar la conexión. No borrar el origen ni la instalación compartida con Mindlin.

## Cierre de producción — 14/12/2026, 22:53–23:00 Buenos Aires

- PR #366 integrado en `main` (`d3313b3`) con CI completo en verde. Publicación final `dpl_C9EZJ5NUoMr4CXgUFbbhuUR9c8Uf`, preparada sin dominios, comprobada y promovida. Los despliegues normales vuelven a asignar dominios automáticamente.
- Copia final consistente: **90 tablas, 23.486 filas**, cero diferencias por clave primaria/huella antes de habilitar el destino. Delta final: ocho filas cambiadas, cero borradas. La barrera exclusiva y el cambio de fase tardaron **11,476 s**. Un intento anterior se abortó por dos consultas abiertas; la fase siguió en `primary` y solo se reintentó cuando habían terminado.
- `DATABASE_URL` y `POSTGRES_URL`: pooler transaccional de Supabase (6543), solo Production. Las dos variantes de sesión/no-pooling usan el pooler de sesión (5432). Se retiró el acceso a producción de las variables de conexión usadas por previews; las pruebas usan bases aisladas locales/CI. Las variables heredadas de Neon que el código no usa no habilitan ninguna consulta.
- `DATABASE_HANDOFF_URL` vacío: la app final no consulta el control en Neon. El origen quedó protegido contra escrituras tardías mediante guardas y conserva sus datos como referencia de recuperación. No promover despliegues viejos ni ejecutar scripts con una conexión local antigua.
- Salud de producción HTTP 200, `database:ok`, unos 0,8 s desde esta computadora. Sesión autenticada de Mininni: agenda, conversaciones, lista de espera e integraciones devolvieron 200 sin error de render. No se enviaron mensajes ni se dieron/movieron/cancelaron turnos como prueba. WAHA no se modificó.
- Posverificación en Supabase: 90 tablas, 11 políticas, ninguna constraint sin validar, ningún trigger de usuario desactivado y cero tablas legibles por `anon`. Tamaño físico consultado: **126.949.043 bytes**, aproximadamente 127 MB de los 500 MB del plan.
- Respaldo automático completo ejecutado y descargado desde Actions (`49441185072`): SHA del cifrado y autenticación GCM correctos; restauración real en PostgreSQL 17 aislado, 90 tablas, 11 políticas y cero constraints sin validar. Copia cifrada inicial conservada también en el directorio privado local de recuperación.
- Respaldo posterior al corte (`49442181132`) terminado correctamente. Diario operativo a las 04:00 y completo los domingos, siete días de retención. Revisar el estado en Actions → Encrypted database backup.
- No se canceló Neon Launch porque lo comparte Mindlin. El consumo acumulado del mes no desaparece; medir el consumo residual de Turnia después de drenar los procesos anteriores. El origen sigue ocupando almacenamiento hasta que se acuerde retirarlo, sin volver a usarlo desde la app.

Seguimiento: comprobar crecimiento/egreso de Supabase y el consumo residual de Neon tras unos días. Free no ofrece capacidad ilimitada ni backups del proveedor; el respaldo externo probado es parte de esta configuración.
