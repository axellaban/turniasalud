# Migración de Turnia a una base gratuita — 14/12/2026

Axel autorizó migrar Turnia a una opción gratuita y pidió conservar el funcionamiento de producción. Mindlin queda en su Neon actual. **Todavía no se cambió ninguna conexión, plan, dominio ni base de producción.**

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

## Qué falta antes de cambiar producción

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
