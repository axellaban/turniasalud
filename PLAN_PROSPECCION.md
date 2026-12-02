# Prospección: odontólogos de Mar del Plata y Miramar

Actualizado: 02/12/2026 (lista 5: clínicas estéticas). Estrategia, plan de la semana del 26 al 30/10 (meta: 250 primeros contactos) y cómo usar Panel → Prospección. **No contiene datos de contacto**: la lista se entrega aparte y vive solo en la base de Turnia.

## La táctica, en cinco líneas

1. **A la recepción, como puente al que decide (desde el 09/11).** Los teléfonos que tenemos resultaron ser los de los consultorios: los lee la recepción. La secuencia le habla a ella, le pide permiso antes de mandar el link y le pide que se la reenvíe a los doctores (ver «Los mensajes»). Antes del 09/11 la idea era escribirle a la persona que decide.
2. **El teléfono que publica cada uno.** El listado público del Círculo Odontológico de Mar del Plata da el teléfono que cada odontólogo publica para sus pacientes (139 celulares, 137 números).
3. **La demo es el mensaje.** Cada uno tiene su link (`/p/<código>`). La vista previa de WhatsApp muestra **el nombre de su consultorio** en un chat, y al abrirlo cae en una sola pantalla: la esfera de Sofi que le pide que le hable como si fuera un paciente (el chat, arriba a la derecha) y la ficha de su consultorio abajo. Sofi lo atiende como su recepción y da turnos con **su nombre**. Es el «esto es para mí» que separa un mensaje de un spam.
   - **Qué sabe Sofi en esa demo:** su consultorio, su dirección, su nombre como profesional y, en los 208 que figuran en Doctoralia, **sus tratamientos** (implantes, ortodoncia, estética, endodoncia, odontopediatría, prótesis, periodoncia, cirugía): suman su turno de primera vez y el ejemplo de su página y de la vista previa es sobre su tratamiento principal. Horario de ejemplo (lunes a viernes de 9 a 18); precios y obras sociales no los sabe y lo dice.
   - **Con web:** desde el 07/11 la demo de su link no lee la web (tardaba alrededor de un minuto): se arma al tocar la esfera con los datos de su ficha. Hoy ninguno de la lista tiene web cargada.
4. **La recepción como aliada.** Los mensajes le hablan de lo que le duele a ella: las preguntas repetidas de obras sociales, precios y horarios, y los mensajes acumulados del fin de semana. Sofi cubre esas horas, no la reemplaza.
5. **Ahora, por la temporada.** En diciembre llegan los turistas a Mar del Plata y Miramar: más urgencias y más consultas por WhatsApp a cualquier hora, justo cuando la secretaria se toma vacaciones. El seguimiento usa ese gancho.

## La lista (407 personas)

Se entrega como `lista-odontologos-mdp-miramar.csv` (fuera del repo) y se importa en Panel → Prospección → Importar lista.

| Grupo | Personas | Números | Canal |
|---|---:|---:|---|
| Celular propio | 139 | 137 | WhatsApp a la persona. Prioridad 1 (7): además muestran que invierten en su consultorio (Doctoralia con agenda u opiniones, implantes, ortodoncia, estética) |
| Celular de un consultorio con varios odontólogos | 32 | 14 | Un solo mensaje por número, a la recepción y a nombre del que más señales tiene (suele ser el dueño) |
| Teléfono fijo | 196 | 139 | **Fuera de la prospección (31/10, pedido del usuario: solo WhatsApp).** No entran en la cola ni cuentan en los números ni en las métricas, aunque se los haya intentado contactar; se ven solo con el filtro «Teléfono fijo». Si alguno abre su demo o responde, vuelve a contar. Para sumarlos hay que conseguirles un celular y cargarlo en su ficha |
| Sin teléfono (Doctoralia, con señales) | 40 | — | Buscar su Instagram desde la ficha |

La cola de «Para hoy» solo trae números con WhatsApp: los 151 celulares (propios y de consultorio). Cuando se terminan, hay que conseguir celulares nuevos (de la web, Google o el Instagram de los fijos y de los que no tienen teléfono) o sumar zonas.

- **Fuentes:** [Círculo Odontológico de Mar del Plata](https://comp.org.ar/listado-de-profesionales/) (392 profesionales con dirección y teléfono; se usaron Mar del Plata, Miramar, Batán, Sierra de los Padres, Otamendi y Santa Clara del Mar) y [Doctoralia](https://www.doctoraliar.com/odontologo/mar-del-plata) (425 perfiles: especialidades, opiniones, agenda online y si pagan la plataforma).
- **Cruce:** apellido y nombre (padres e hijos comparten apellido, dirección y teléfono: cada perfil se asigna a una sola persona) y dirección. De Doctoralia sale cómo se presenta cada uno (Dr. o Dra.); a los demás se los saluda por el nombre, sin adivinar.
- **Celular o fijo:** por cómo está escrito (con 15, o 223 seguido de 3, 5 o 6). Si WhatsApp dice que el número no está, se marca «No tiene WhatsApp» y se sigue por llamada o Instagram.
- **Consultorios con web** (`consultorios-con-web-mdp-miramar.csv`, 26/10, fuera del repo): los del tablero viejo rearmados desde cada web y Páginas Amarillas. Suma 5 dueños de consultorios con web y 8 odontólogos con fijo (5 de Miramar). A 12 que ya estaban les carga la web (su demo pasa a leerla), el nombre real del consultorio y el WhatsApp que publica. Se importa con «Reemplazar los datos de los que ya están por los del archivo» marcado. Afuera: redes y prepagas (siempre decide una administración), webs que ya no existen y un consultorio de 7 odontólogos sin dueño identificable (ProDent: preguntar por WhatsApp quién lo dirige y cargarlo a mano).
- **Los primeros 50 del tablero viejo** (el artefacto de la otra cuenta, con números de consultorios): al abrir el chat, WhatsApp muestra si ya había una conversación. En ese caso, «Ya le había escrito» en vez de mandar: pasa directo al seguimiento.

## Lista 3: Mar del Plata, Miramar y alrededores, sin la lista 1 (268 personas, 02/11)

La que sigue a la lista 1, en la misma zona. Se entrega como `lista-mdp-miramar-nuevos.csv` (fuera del repo) y se importa sin marcar «Reemplazar». Vienen ordenados: primero los celulares, empezando por Mar del Plata.

| Grupo | Personas | Dónde |
|---|---:|---|
| Celular (propio o del consultorio) | 111 | Mar del Plata 64, Necochea 22, Balcarce 8, Pinamar 6 y la Costa. Prioridad 1 (21): celular y señales (atiende por WhatsApp, implantes, ortodoncia o estética, opiniones en Doctoralia) |
| Fijo | 157 | Mar del Plata 97, Balcarce 12, Ayacucho 10, Necochea 9, Pinamar 7, Villa Gesell 7, Miramar 3 |

- **Por qué hay gente nueva en la misma zona:** la lista 1 salió del Círculo Odontológico de Mar del Plata y de Doctoralia. Esta sale de las cartillas de las prepagas, donde están también los que no son socios del Círculo.
- **Fuentes:**
  - Cartillas de OSDE de la filial Mar del Plata (18 planes, PDF públicos en osde.com.ar, vigentes a 2026): 529 odontólogos de la zona, con celular en muchos casos y varios «Solo WhatsApp».
  - [Cartilla de verano 2022 de Swiss Medical](https://www.swissmedical.com.ar/smgnewsite/pdf/prepaga/cartilla_de_verano/2022/cartilla_de_verano_2022.pdf): 133 de la zona. Es vieja: los que solo salen de ahí llevan una nota.
  - [Plantel de odontología del HPC](https://www.hpc.org.ar/odontologia/odontologia/) y [Páginas Amarillas](https://www.paginasamarillas.com.ar) (solo personas, no marcas).
  - Doctoralia de Mar del Plata, Miramar, Santa Clara, Pinamar, Villa Gesell, Necochea y Balcarce, para cruzar.
- **Sin la lista 1:**
  - Afuera los 340 que están en el Círculo de Mar del Plata, por nombre o por número.
  - Afuera los 42 que tienen señales en Doctoralia y no están en el Círculo (los «sin teléfono» de la lista 1).
  - Un número, una fila; cada persona una sola vez aunque esté en varias cartillas (queda dicho en «señales»).
  - No se cruza con los «consultorios con web» ni con los primeros 50 del tablero viejo: si aparece alguno, el panel avisa que el número ya tiene contacto.
- **Miramar casi no suma** (3): sus odontólogos ya estaban todos en el Círculo.
- **Zona:** Mar del Plata, Batán, Sierra de los Padres, Miramar y Otamendi, Mar Chiquita (Santa Clara, Coronel Vidal), Balcarce, Necochea y Quequén, Lobería, Villa Gesell, Pinamar, Madariaga, Maipú, Ayacucho y la Costa. Tandil y Dolores quedaron afuera.

## Lista 4: alrededores de Mar del Plata, con los que pagan anuncios primero (258 personas, 08/11)

Para la semana del 9/11, cuando a la base le quedaban 10 celulares sin contactar. Se entrega como `lista-4-alrededores-mdp.csv` (fuera del repo) y se importa en Panel → Prospección → Importar lista, **sin marcar «Reemplazar»**. No repite a nadie de las 709 personas que ya estaban en la base (listas 1 y 3 y consultorios con web): se cruzó por cada teléfono, por nombre y por apellido con la misma inicial en la misma ciudad.

| Grupo | Personas | Dónde |
|---|---:|---|
| Con WhatsApp, alrededores | 117 | Tandil 53, Necochea 21, la Costa 24 (Santa Teresita, San Bernardo, Mar de Ajó, San Clemente, Mar del Tuyú, Las Toninas), Pinamar y Villa Gesell 14, Chapadmalal, Balcarce, Maipú, Dolores |
| Con WhatsApp, Mar del Plata | 37 | Consultorios que no estaban en las listas 1 y 3 (salen de Google Maps). Van con prioridad 3, después de los alrededores, salvo los 5 que pautan en Instagram y Facebook (prioridad 1) |
| Fijos | 104 | Tandil 29, Necochea 22, Mar del Plata 13, Villa Gesell 8, Pinamar 7 y otros. Quedan fuera de la cola, como siempre |

- **Prioridad 1 (14 con WhatsApp):** los que pagan anuncios y los que muestran más inversión. Cinco hacen **Google Ads** confirmado en el [Centro de Transparencia de Anuncios de Google](https://adstransparency.google.com/?region=AR) (anuncios vistos en la Argentina entre junio y noviembre de 2026): cuatro por el dominio de su web y uno por el texto del anuncio. Seis pautan en Instagram y Facebook ([Biblioteca de Anuncios de Meta](https://www.facebook.com/ads/library/)): cinco en Mar del Plata y uno en Tandil (y un fijo más de Mar del Plata). En «Señales» queda la fecha del último anuncio, y en Chapa Labs llevan la marca «Google Ads» o «Meta Ads» y van primeros entre los nuevos.
- **Cómo se confirmó Google Ads:** coincidir el nombre no alcanza. Buscando por nombre aparecieron homónimos que anuncian otras cosas, así que se miró cada anuncio. Solo cuenta si el anuncio lleva a su web o si dice su nombre y «odontología».
- **Fuentes:**
  - Google Maps, unas 260 búsquedas por localidad y especialidad (sin sesión, Maps muestra hasta 20 resultados por búsqueda). De ahí salen la web, el Instagram y el WhatsApp que publica cada web.
  - Cartillas de OSDE de la filial Buenos Aires Centro (Tandil), PDF públicos con vigencia al 07/11/2026, con el celular propio de muchos odontólogos.
  - [Cartilla de OSPUNCPBA](https://www.ospuncpba.com.ar/) (obra social de la UNICEN): odontólogos de Tandil y Necochea con teléfono.
- **Celular o fijo:** es celular si viene con 9 o con 15, si está en el link de WhatsApp de su web, o si el número local empieza con 3, 5 o 6. En Tandil (249), los celulares de las cartillas empiezan con 40 a 42, 45 a 47 o 449, y los fijos con 43 o 440 a 448. A 17 se los marcó celular solo por eso, con una nota en la ficha: si WhatsApp dice que el número no existe, «No tiene WhatsApp». Ojo: Maps muestra muchos celulares sin el 9. Por ejemplo, alguien que publica «0223-15-448-…» aparece en Maps como «+54 223 448-…». Por eso algunos «fijos» pueden tener WhatsApp.
- **Sin nombre del odontólogo (55 con WhatsApp):** el saludo va al consultorio («¿Hablo con el consultorio de …?») y la nota dice que, si responde, hay que preguntar quién lo dirige. Los que tienen nombre genérico en Google («Consultorio Odontológico») van con prioridad 3 y una nota para cambiar el saludo antes de mandar.
- **Afuera:** el Círculo Odontológico de Balcarce, mecánicos dentales, laboratorios, hospitales y centros de salud. También dos marcas de una misma clínica que pauta en Google e Instagram, que es de alguien que ya estaba en la base (va en el recontacto, abajo), Benito Juárez (queda lejos) y la cartilla de IOMA (casi no publica odontólogos).
- **En Chapa Labs:** la planilla de Turnia no tiene columna «Lista», así que Chapa la toma de «Fuente», que empieza con «Lista 4». Se puede filtrar en «Por segmento → Lista» y buscar «lista 4».

## Volver a hablarles a los que pagan anuncios (Mar del Plata y Miramar, 08/11)

Se entrega como `recontactar-ads-mdp-miramar.csv` (fuera del repo). Son los de la base de Mar del Plata y Miramar que **pagan anuncios**: 15 en total, 13 ya contactados. Quien paga por cada consulta es el más interesado en no perder las que llegan fuera de horario.

- **Cómo se buscaron:**
  - El [Centro de Transparencia de Anuncios de Google](https://adstransparency.google.com/?region=AR) por SerpApi, por el dominio de cada web conocida: la de la ficha, o la de Google Maps cruzada por teléfono (54 fichas). Para los contactados sin web se buscó su ficha en Maps. SerpApi trae quién paga, cuántos días estuvieron al aire los anuncios y a qué web llevan.
  - La [Biblioteca de Anuncios de Meta](https://www.facebook.com/ads/library/), por palabras («odontología», «dentista», «implantes», «ortodoncia» con Mar del Plata y Miramar), cruzando las páginas con la base.
  - En sus webs, la etiqueta de conversiones de Google Ads y el píxel de Meta.
  - No se cuentan los anuncios de una clínica o una red donde la persona solo atiende (por ejemplo, un sanatorio).
- **Qué hay:** 11 con Google Ads (3 de ellos también en Instagram y Facebook), 3 solo con anuncios en Instagram y Facebook (varios son anuncios «Chateá con nosotros» que llevan a su WhatsApp) y 1 con el píxel de Meta en su web. Por estado: 5 saludados sin respuesta, 8 con la demo enviada (5 ya usaron los tres WhatsApp) y 2 por contactar. En dos casos el anuncio es de la clínica o la red donde atienden: ahí quien decide es el dueño, y figura en la nota.
- **Qué falta:** SerpApi no busca por nombre de anunciante, solo por dominio, y el Centro de Transparencia frenó la búsqueda directa por nombre. Así que quien pauta sin web propia (con su ficha de Google) puede no aparecer. Las búsquedas de Google con anuncios («dentista Mar del Plata», etc.) no mostraron ninguno el domingo a la madrugada: se repiten el lunes 9/11 en horario de atención.
- **El ángulo:** «ya pagás por cada consulta; las que llegan a la noche o el finde se enfrían hasta que alguien contesta». No es un cuarto WhatsApp: a quien ya usó los tres, se le habla por otro canal (llamada, Instagram de su consultorio, email o visita). La columna «otros_canales» trae el Instagram, el email o el WhatsApp de su web.
- **Marcarlos en el panel:** `marcar-ads-en-turnia.csv` (código, nombre y señales) se importa en Panel → Prospección → Importar lista **con «Reemplazar» marcado**. Solo cambia «Señales»: queda «Hace Google Ads» o «Hace anuncios en Instagram y Facebook» con la fecha, delante de lo que ya decía. En Chapa Labs aparecen con la marca y se encuentran buscando «ads».

## Lista 5: clínicas estéticas, las 100 de menor esfuerzo y mayor resultado (02/12)

Primer rubro fuera de la odontología. Se entrega como `clinicas-esteticas-top100.csv` (fuera del repo, trae la columna «rubro») y se importa en Panel → Prospección → **Clínicas estéticas** → Importar lista, sin marcar «Reemplazar». Desde el 02/12 tiene su propia pestaña, sus mensajes y su demo (ver «Prospección por rubro» y «El playbook» más abajo).

- **De dónde salen:** Google Maps (por SerpApi), 4 búsquedas («clínica estética», «medicina estética», «centro de estética», «armonización facial») en 18 zonas: siete barrios de CABA, el corredor norte (Vicente López y Olivos, San Isidro y Martínez, Tigre y Nordelta, Pilar), el sur y el oeste del conurbano, La Plata, Mar del Plata, Córdoba, Rosario, Mendoza y Neuquén. Salen 689 lugares; sin dentistas, peluquerías, academias ni hospitales quedan 656, y 593 sin repetir (una fila por web o por nombre, aunque tengan varias sedes).
- **Cómo se filtró, en orden:**
  1. **Sin chatbot con IA.** Se abrió cada web (436) con un navegador y se buscaron los widgets (Tidio, ManyChat, Cliengo, Botmaker, GoHighLevel, Landbot, Chatbase, Botpress y otros). Solo 10 tienen uno, y quedan afuera. El chat de Wix o de HubSpot (lo atiende una persona) no descalifica. **No se puede ver desde afuera si su WhatsApp ya tiene un bot**: se descubre en el primer mensaje.
  2. **Que paguen anuncios.** Google Ads confirmado en el [Centro de Transparencia de Anuncios](https://adstransparency.google.com/?region=AR) por el dominio de su web (anuncios de los últimos 90 días), y en su web la etiqueta de conversiones de Google Ads o el píxel de Meta. Las plataformas de turnos (AgendaPro, tuturno.io, agendamas.app, agora.red) no cuentan como su dominio.
  3. **Fuera:** cadenas (el mismo nombre en tres zonas o más), las de Uruguay, Chile y Paraguay que aparecían en las búsquedas, y las que ya tienen chatbot.
- **El puntaje:** anuncios (hasta 50 puntos: Meta activo 30 y 10 más si el anuncio lleva a WhatsApp, Google Ads de los últimos 90 días 25, solo el píxel 12 o solo la etiqueta 8), tamaño por reseñas de Google (de 30 a 400, 15 puntos: con movimiento y sin una gerencia que decida; más de 1.000 suele ser una red), medicina estética (10: ticket alto, el lead vale más), un celular o WhatsApp publicado (10), puntaje de 4,6 o más (4), dos o tres sedes (3: un mismo dueño con más volumen), agenda online (2) y domingo cerrado (2).
- **Niveles:** **A** = pauta confirmada (Google Ads activo o, cuando esté, Meta Ads activo) y WhatsApp publicado (prioridad 1). **B** = solo el píxel o la etiqueta en la web, o pauta confirmada sin celular (prioridad 2). **C** = sin señales de pauta (prioridad 3; no entra en las 100).
- **Qué hay en las 100:** 24 A y 76 B. 81 de medicina estética. 28 con Google Ads activo, 71 con el píxel de Meta. 71 con celular o WhatsApp y 29 solo con fijo (a esos, por Instagram: 79 lo publican en su web). 22 usan agenda online, casi siempre AgendaPro.
- **Por zona (A y B, 115 en total):** CABA 39, corredor norte 31, sur del conurbano 11, Córdoba 10, Mendoza 7, Rosario 5, La Plata 4, Mar del Plata 3. **La cabeza de playa es CABA norte y el corredor norte** (Palermo, Recoleta, Belgrano, Núñez, Vicente López, Olivos, San Isidro, Nordelta y Pilar): ahí está el 60 % de las que pautan, se pueden visitar en el día y se conocen entre sí. Mar del Plata casi no pauta en estética.
- **Falta confirmar Meta Ads clínica por clínica** (Biblioteca de Anuncios de Meta por SerpApi, `meta_ad_library`): SerpApi frenó por límite de uso el 02/12. Cuando se haga, una B con anuncios activos pasa a A, y un anuncio «Enviar mensaje de WhatsApp» suma: es justo el lead que Sofi atiende.
- **Otras dimensiones que conviene sumar:** tiempo de respuesta de su WhatsApp (escribirles a la noche como paciente y medir cuánto tardan: es el mejor filtro y el mejor gancho), seguidores y actividad de Instagram (su canal principal), cuántos profesionales atienden y si el anuncio manda a WhatsApp o a un formulario.

### Prospección por rubro (02/12)

Panel → Prospección tiene dos pestañas arriba de todo: **Odontólogos** y **Clínicas estéticas**. Cada rubro tiene lo suyo:

- **Cola, números y filtros:** «Para hoy», «Esperando respuesta», «Interesados», «Todos», las zonas y las cuatro métricas de arriba cuentan solo al rubro elegido.
- **Metas:** cada rubro tiene la suya. Estética arranca con 20 primeros contactos por día y 100 por semana, porque cada mensaje lleva más trabajo.
- **Mensajes:** Mensajes y metas tiene los mensajes de cada rubro, en su pestaña.
- **Importar:** se elige el rubro de la lista, o se usa la columna «rubro» del archivo. A quien ya estaba no se le cambia el rubro, salvo marcando «Reemplazar» con la columna en el archivo.
- **Ficha:** se puede cambiar el rubro. Además tiene el campo nuevo **«Datos para la demo»**: tratamientos con precio, horarios y formas de pago.
- **Demo `/p/<código>` de una clínica estética:**
  - Dice «la ficha de tu clínica» y muestra sus tratamientos estéticos (`src/lib/demo/aesthetic-services.ts`: toxina botulínica, ácido hialurónico, bioestimuladores, hilos, mesoterapia, láser, faciales, corporales, plasma y dermatología). Si no se reconoce ninguno, muestra los cuatro más pedidos.
  - El ejemplo es una paciente que llega desde un anuncio.
  - La vista previa de WhatsApp dice «Sofi, contestando las consultas de tus anuncios».
  - Al cerrar, el botón es «Pasárselo a quien decide», en lugar de «a los doctores».
  - Sofi usa los «Datos para la demo» tal cual se cargaron. Lo que no figura ahí no lo inventa.
  - Si ahí figura el horario («Horario: lunes a viernes de 14 a 20 h»), la agenda de la demo ofrece turnos en ese horario.
  - Desde el 02/12 la demo abre en el chat, en los dos rubros (versión C de `EMBUDO.md`).
- **Qué sigue siendo solo de odontólogos:**
  - **Follow-up, la cola de Chapa Labs y «Mandar audio»:** sus versiones y sus audios le hablan a la recepción del consultorio. En la pestaña de estética no aparecen los botones.
  - **`npm run embudo`:** sigue contando a todos juntos. Para separar el embudo, en PostHog cada evento `prospect_*` lleva `prospect_vertical`.
  - **En Chapa Labs:** la planilla y `?vista=filas` suman la columna «Rubro» al final.
- **Datos:** `sales_outreach.vertical` (`odontologia`, por defecto, o `estetica`), `sales_outreach.demo_info` y `sales_settings.outreach_by_vertical`. Lo prueba `src/test/outreach-rubros.integration.test.ts`.

### Demo de estética dentro de WhatsApp (02/12)

Axel entrega desde el **0022, a mano y sin WAHA**. Sofi atiende la demo desde el **5483**, reservado exclusivamente para demos entrantes.

1. En la ficha de la clínica, completar «Datos para la demo» (tratamientos, precios, horarios y pagos).
2. En **Demo en WhatsApp**, copiar la invitación. Incluye el número y la **palabra clave** de la clínica: SOFI más su nombre, todo junto (SOFIAUREA). También trae un enlace de WhatsApp que ya la escribe.
   - **Desde el 02/12, sin palabra clave no se activa:** el nombre solo («AUREA») recibe la indicación de mandar la palabra clave.
   - **Las primeras invitaciones siguen andando:** «DEMO AUREA», «código aurea» y «#aurea».
   - **Con la demo abierta,** un mensaje como «Sofi gracias» sigue la charla.
3. Quien la prueba manda ese mensaje al 5483. Sofi abre la misma ficha que usa la demo web y sigue ahí por texto y notas de voz, sin volver a pedir el código en cada mensaje.
4. Los turnos son de prueba. Cada chat tiene su propia agenda y cambiar de código cambia de clínica. `SALIR` termina la demo y ofrece el WhatsApp personal de Axel para seguir.

El enlace web `/p/<código>` sigue disponible como alternativa. Para la entrega por WhatsApp se usa la invitación de la ficha, en lugar del texto anterior que compartía el enlace web. No se envía nada automáticamente al preparar o copiar la invitación.

**Textos aprobados el 02/12:** «whatsapp» va en minúscula. Mensajes y metas controla la invitación, sus variantes y los seguimientos. `{acceso_demo}` se reemplaza por el número, la palabra clave y el enlace; `{link}` también usa el destino de whatsapp al compartir desde la ficha. La tarjeta muestra la vista previa y permite copiar la entrega para recepción, para quien decide o la respuesta «Todavía no».

### El playbook: demo a pedido

**La decisión: demo a pedido, no la demo armada que se manda en frío.**

- **Lo que pasó con los odontólogos:** con la demo armada y mandada en frío, de 149 demos enviadas se abrieron 19 (13 %) y hablaron con Sofi 11 (`EMBUDO.md`, al 08/11). El link sin pedirlo es lo que menos se abre, y por eso el 09/11 se pasó a pedir permiso antes de mandarlo.
- **Por qué en estética, más todavía:** lo primero que pregunta una paciente que viene de un anuncio es el precio. Una demo genérica contesta «eso lo confirma la recepción», que es justo el problema que les queremos resolver.
- **Qué gana la demo a pedido:**
  - **Precios reales:** armada con sus tratamientos y precios (salen de su web o su Instagram), la demo los contesta, y eso es lo que impresiona.
  - **Un sí antes del link:** el «dale, armala» es un compromiso chico, y quien pidió algo lo abre.
  - **Poco trabajo:** con 100 clínicas y quizá 15 a 25 que digan que sí, son 10 minutos por cada una.

**Los pasos.** Los textos están en Mensajes y metas → Clínicas estéticas; acá, el resumen:

1. **Paso 1, el saludo (sin link):** «Hola! Soy Axel, de Turnia, no es por un turno 🙂 Una pregunta rápida para {clínica}: las consultas que entran por whatsapp a la noche o el finde, las contestan al otro día o alguien las mira antes?».
   - Dice quién es y que no es un paciente, y hace una pregunta de una palabra (ver «Cómo mejorar el WhatsApp en frío»).
   - Si viste su anuncio en la Biblioteca de Meta, nombralo.
2. **Paso 2, cuando responden (sin link):** «Gracias! Armo asistentes que contestan esas consultas en segundos, a cualquier hora, con los tratamientos y precios de la clínica, y dan el turno. Te preparo una demo gratis por whatsapp con los datos de {clínica} para que la pruebes como paciente?».
   - Si contesta la dueña o la médica, va la versión «si contesta el profesional».
   - **Sin datos de estudios en el mensaje** (decisión de Axel, 02/12): corto y directo.
3. **Si dice que sí (hasta 30 minutos):**
   - Abrís su ficha y cargás en «Datos para la demo» 5 a 10 tratamientos con precio, los horarios y las formas de pago. Lo sacás de su web, de los destacados de Instagram o de su lista de precios. Si no publican precios, se le pregunta: «¿me pasás 3 o 4 precios de lo que más te consultan?».
   - En «Especialidad» van sus tratamientos («botox, labios, láser»): arman los turnos de su demo.
   - Mientras no estén cargados, la ficha avisa antes del link.
4. **Paso 3, la entrega:** presenta a Sofi, comparte `{acceso_demo}`, invita a texto y audios y aclara que los turnos son de prueba. Quien la prueba vuelve al chat con Axel para contarle qué le pareció. Para el profesional, ofrece coordinar una charla de quince minutos sin prometer integrar su agenda en ese tiempo.
5. **Seguimiento 1:** si no contestó el Paso 2 en 24 horas, pregunta si le interesa la demo. No afirma que ya está preparada ni manda el acceso sin que lo pidan. Se registra una sola vez como «recordatorio de permiso», sin contar una demo enviada. Después se espera la respuesta, sin insistir ni iniciar seguimientos de demo. Al responder se habilita la entrega.
6. **Seguimientos 2 y 3:**
   - Al día hábil siguiente: pregunta si probó a Sofi, por texto o audio, y pide feedback.
   - A los dos días: el mensaje listo para reenviar a quien decide, con el número, la palabra clave y el enlace de la misma clínica.
   - Después no se escribe más.
7. **Cuando responde que le gustó:** coordinar quince minutos por videollamada para ver cómo usarla en su clínica. Primero conocer qué agenda usa; la integración se acuerda después. Mismo cierre que en odontología (`COMERCIAL_AGUSTIN.md`).

**Cómo subir la respuesta:**

- **Primero las de nivel A:** las que tienen Google Ads activo. Dentro de ellas, las que pautan en Meta con anuncios que llevan a WhatsApp, cuando eso esté confirmado.
- **Horario:** de 10 a 12 y de 15 a 17. Es cuando la recepción contesta el WhatsApp de la clínica. Nunca después de las 20.
- **Si el Paso 1 lo contesta la dueña o la médica:** va el Paso 2 «si contesta el profesional».
- **Si solo tienen fijo (29 de las 100):** el mensaje de Instagram, que es el mismo ofrecimiento, sin link.
- **Personalizar el Paso 2 con su anuncio:** si se vio el anuncio en la Biblioteca de Meta, nombrarlo («vi el anuncio de botox de noviembre»). Es lo que más sube la respuesta y lleva 30 segundos.
- **No exagerar ni inventar:** sin «vi que tardan en contestar» si no se midió, y sin clientes ni números.
- **Vara para la primera semana** (supuesto para planificar, no un dato): 20 por día, 100 en la semana.
  - Apuntá a 25 o 30 respuestas, 15 que pidan la demo y 5 reuniones.
  - Si con 40 enviados respondieron menos de 6, cambiá el Paso 1 o el horario, no el canal.

### Qué queda

- **La demo de estética por WhatsApp (02/12, en armado con otra IA):**
  - Una Sofi de clínicas estéticas en un WhatsApp propio.
  - La clínica le escribe con su palabra clave y se activa la demo con su base de conocimiento: la de «Datos para la demo» y la ficha.
  - Cuando esté, `{link}` de los mensajes de estética pasa a ser el link de WhatsApp con la palabra clave escrita (`wa.me/<número>?text=<palabra clave>`). Los textos ya están escritos para que sirvan con la página o con el WhatsApp.
  - Falta definir el número y cómo se arma la palabra clave de cada clínica.
- **AUREA, armada en el 5483 (02/12):** palabra clave SOFIAUREA. Se carga sola en producción con `supabase/data/2026-12-02-demo-aurea.sql`, que aplica `scripts/migrate-db.mjs` después del esquema. Trae la ficha, los «Datos para la demo» (25 tratamientos con precio de su AgendaPro pública, horario de lunes a viernes de 14 a 20 y las dos médicas) y el código «aurea». No lleva teléfono ni email. Si AUREA ya estaba cargada, solo completa lo que faltaba.
- **Integración con AgendaPro:** 22 de las 100 lo usan. Sin integración, Sofi da turnos en los horarios que se le reserven (lo mismo que se dice de Doctoralia y Dentalink).
- **Follow-up y «Mandar audio» para estética:** versiones y audios propios del rubro, para operarla también desde Chapa Labs (`/prospecting/turnia`).
- **`npm run embudo` por rubro.**
- **Confirmar Meta Ads** clínica por clínica cuando SerpApi se libere.

## Lista 2: otras ciudades (Tucumán, La Rioja, Bahía Blanca, La Plata; 1.247 personas, 02/11)

Para cuando se termine la zona de Mar del Plata (lista 3). Se entrega como `lista-odontologos-2-sin-repetidos.csv` (fuera del repo; reemplaza a `lista-odontologos-bahia-laplata-costa.csv`, que no hay que importar) y se importa sin marcar «Reemplazar». Vienen ordenados: primero los celulares.

| Grupo | Personas | Canal |
|---|---:|---|
| Celular (propio o del consultorio) | 518 | WhatsApp. San Miguel de Tucumán 210, La Rioja 121, Bahía Blanca 55, Yerba Buena 28, La Plata 18 y pueblos de esas zonas. Prioridad 1 (27): celular y señales (Doctoralia con opiniones, implantes, ortodoncia o estética, o su WhatsApp publicado) |
| Fijo | 729 | WhatsApp si el fijo lo tiene; si no, llamada o Instagram. Prioridad 3 |

- **Sin repetir:**
  - Afuera todo lo de la zona de Mar del Plata y alrededores (listas 1 y 3), y en el resto cualquiera que coincida con el Círculo de Mar del Plata por número o por nombre: 236 en total. Con la lista 3 no comparte ni números ni nombres.
  - Un número, una fila: cuando varios comparten número (padres e hijos, socios de un consultorio) queda uno solo, y los demás van en las notas. Unidos: 50.
  - La misma persona en dos fuentes (Bahía Blanca: Círculo y guía) queda una vez, con el otro teléfono en «otros teléfonos».
- **Fuentes:**
  - [Círculo Odontológico del Sur](https://www.circuloodontologicodelsur.com.ar/listado-de-nuestros-socios/), de Bahía Blanca: 283 socios con matrícula, dirección y teléfono (Bahía Blanca, Punta Alta, Coronel Suárez, Pringles, Pigüé, Tres Arroyos y pueblos de la zona).
  - [Círculo Odontológico de La Rioja](https://circuloodontologicolr.com.ar/index.php?link=4&ti=1): 207 socios con dirección, mail, y celular («Móvil») en 127.
  - [Padrón odontológico del IPSST](https://ipsst.gov.ar/prestaciones-de-salud/prestaciones-basicas/practicas-ambulatorias/autorizacion-en-linea/odontologia/padron-odontologico/) (obra social provincial de Tucumán): 496 odontólogos con localidad, dirección, teléfono y mail.
  - [Páginas Amarillas](https://www.paginasamarillas.com.ar/buscar/la-plata-buenos-aires/q/odontologos/): «odontólogos» en 26 localidades de la provincia de Buenos Aires. Casi todos son fijos de avisos gratuitos viejos.
  - [Doctoralia](https://www.doctoraliar.com/odontologo/bahia-blanca): solo para cruzar (Dr. o Dra., tratamientos, opiniones, nombre del consultorio). Coinciden 474.
- **Afuera:** prepagas, hospitales, policlínicos, mecánicos dentales, asociaciones, consultorios sin nombre propio con fijo y apellidos sueltos con fijo.
- **Celular o fijo:** con 15 o con 9, o publicado como «Móvil», celular. Si no, por el número local: los fijos empiezan con 4 desde la renumeración. A 331 (casi todos de Tucumán, que escriben 381-5… o 381-6… sin 15) se los marcó celular por el número, con una nota en la ficha. El área sale de cómo está escrito o de la ciudad, porque 298 (General Roca) y 2983 (Tres Arroyos) no se distinguen por los dígitos.
- **Saludo:** el nombre de pila sale de los padrones (con coma entre apellido y nombre) o de Doctoralia; en Tucumán y en la guía, de los nombres conocidos («María del Valle» queda junto). Si no se pudo saber (76, casi todos consultorios; 24 con celular), queda vacío y el panel usa la primera palabra: revisalo antes de mandar.
- **La táctica no cambia**, pero el gancho es el WhatsApp fuera de horario (la temporada solo vale para Monte Hermoso).
- **Quedan por probar:**
  - Santa Fe (1.ª circunscripción) publica [el padrón con los consultorios y su teléfono](https://www.colodont1.org.ar/padron-de-colegiados/) (1.290 colegiados), pero el sitio empezó a devolver error y no se pudo bajar: probar de nuevo, despacio.
  - Salta publica socios con teléfono detrás de una verificación anti-robots.
  - Los círculos de Tandil, Necochea, Balcarce, la Costa y La Plata no publican listado (tienen mail en [FOPBA](https://fopba.org.ar/circulos-y-asociaciones/)).

## La semana (26 al 30/10)

| Día | Nuevos | Qué más |
|---|---|---|
| Lunes | 50 celulares propios (empieza por la prioridad 1) | Contestar en el día a quien responda |
| Martes | 50 celulares propios | 10 a 15 llamadas a fijos de prioridad 2 para conseguir el WhatsApp |
| Miércoles | 50: los últimos celulares y los 14 consultorios | Seguimientos del lunes (aparecen solos en «Para hoy») |
| Jueves | 40: Miramar y fijos | **Miramar en persona a la mañana** (13 odontólogos, más 2 en Otamendi; filtro «Miramar»), con el celular y su demo abierta. Seguimientos del martes |
| Viernes | 60: fijos e Instagram | Seguimientos. Cerrar reuniones para la semana siguiente |

- **Horarios:** de 8:30 a 9:30 (antes del primer paciente) y de 13 a 14:30 (corte del mediodía). Nunca después de las 21.
- **Ritmo:** de a uno, como sale de la cola. Cada mensaje tiene su nombre y su link, así que no hay dos iguales.
- **En paralelo, una vez:** escribirle al Círculo Odontológico de Mar del Plata (Moreno 2860, (0223) 494-6600) para ofrecer una charla corta para socios («WhatsApp e IA en el consultorio») o un beneficio en su sección de convenios. Un «sí» del Círculo vale por 400 mensajes.

**Vara para la semana** (supuestos para planificar, no datos): con 250 contactos, apuntá a 25 respuestas y 8 reuniones. Si el martes a la noche, con 100 enviados, respondieron menos de 5, **cambiá el primer mensaje, no el canal** (variante abajo).

## Los mensajes: la secuencia de WhatsApp (09/11)

**Siempre a la recepción.** Los teléfonos que tenemos son los de los consultorios: los lee la recepción. Desde el 09/11 no hay mensajes «a la persona» (el saludo con su nombre de pila, la presentación a su celular). Todos le hablan a la recepción, nombran al odontólogo con `{destinatario}` («la Dra. Moreta», «el Dr. Arias» o el nombre que tenga) y buscan que se la pase a los doctores. Se editan en Panel → Prospección → Mensajes y metas (o desde Chapa). Los de fábrica:

| Paso | Cuándo | Texto (resumen) | ¿Cuenta como uno de los tres? |
|---|---|---|---|
| **Paso 1 · El abridor** (`whatsapp_abridor`) | Primero, sin link | «Buenas! Hablo con la recepción de {destinatario}?» | No (queda `greeted_at`) |
| **Paso 2 · El gancho de permiso** (`whatsapp_permiso`) | Cuando responden el Paso 1 («Hola, sí, ¿qué necesitás?»). Sin link | «Qué tal! Soy Axel. Sé que en recepción viven a mil con el WhatsApp, así que les armé gratis una ayudante virtual cargada con los datos de {destinatario}…» y «¿Te paso el link por acá y la probás 20 segundos como paciente a ver si le pifié en algo?» | No (queda `permission_at` y «permiso» en la historia) |
| **Paso 3 · La entrega y el puente al médico** (`whatsapp_entrega`) | Cuando dicen «Dale, pasame» o «Sí, a ver» | «Acá tenés: {link}», que le haga una pregunta difícil como paciente y que, si responde bien, se la reenvíe a los doctores | Sí, el primero |
| **Seguimiento 1** (`whatsapp_sin_respuesta`) | 24 h después del Paso 2 si no respondió. Texto | «Buenas! Sé que en recepción no paran un segundo, así que te dejo directo acá la prueba que armé para {destinatario}…: {link}» | Sí, el primero (en lugar del Paso 3) |
| **Seguimiento 2** (`whatsapp_seguimiento`) | 24 h después del link (el día hábil siguiente), si no habló más. Audio de unos 12 segundos | «Buenas! ¿Cómo va? Che, te consulto rápido: ¿pudiste hacerle alguna pregunta difícil al link que te pasé ayer o mostrárselo a los doctores?…» | Sí, el segundo |
| **Seguimiento 3 · El mensaje para reenviar** (`whatsapp_reenviable`) | 48-72 h después (dos días hábiles). Dos mensajes | Uno a la recepción («te dejo acá abajo un resumen cortito listo por si querés tocar "Reenviar"…») y, aparte, el que reenvían: «Hola Doc! Nos armaron esta prueba gratis cargada con los datos del consultorio: {link} …» | Sí, el tercero. Después no se escribe más |
| **Feedback de no interesados** (`whatsapp_feedback`) | A quien respondió que no le interesa, una vez | «Gracias por contestarme. No te escribo más. Si me decís en una línea por qué no te sirve, me ayudás un montón.» | No (pasa a «No le interesa») |

- **Que no parezcan de IA (02/12):** los mensajes de fábrica de los dos rubros siguen las reglas de Sofi por WhatsApp (`src/lib/agent/prompt.ts`): sin «¿» ni «¡», una idea por párrafo, hasta tres párrafos, una sola pregunta y al final, un emoji como mucho y sin fórmulas («quedo a disposición»). Lo vigila un test (`outreach-messages.test.ts`). Además, se pasan por **Slop Monstruo** (`.claude/skills/slop-monstruo`: `python3 .claude/skills/slop-monstruo/slop_monstruo.py <archivo>`). Al 02/12, estética da 5/5 y odontología 5/5 con una excepción justificada: «20 segundos como paciente» es lo que tarda la prueba, no una cifra inventada. Si se edita un mensaje en el panel, conviene pasarlo por el checker antes de guardarlo.
- **Dos mensajes en un texto:** una línea con `---` los separa (`MESSAGE_BREAK`, `splitMessages`). «Audios y mensajes» los manda uno después del otro (con «escribiendo…» entre medio); el panel abre el chat con el primero y deja copiar el segundo; Follow-up de Chapa los muestra como «Mensaje 1 de 2» y «2 de 2».
- **Quién respondió** (decide el Paso 2, el 3 o el Seguimiento 1): la hora del último mensaje suyo que leyó la lectura de WhatsApp (`sales_whatsapp_chats.last_received_at`) o una respuesta registrada a mano (Follow-up → respuesta, o «Respondió» en el panel). Lo que anota la propia lectura no cuenta: su hora no es la de la respuesta (`lastReplySql` en `src/lib/sales/outreach.ts`).
- **Cómo se registra:** `recordTouch` sigue el orden: el primer WhatsApp es el Paso 1, el segundo el Paso 2 y desde ahí, uno de los tres. Un envío que dice su paso (desde Chapa con la plantilla, en lote con `step`, o desde «Audios y mensajes») registra el link como uno de los tres aunque no figure el Paso 2. PostHog: `prospect_greeting_sent`, `prospect_permission_sent`, `prospect_pitch_sent` y `prospect_followup_sent`.
- **Cadencia:** el Paso 2 apenas responde; el Seguimiento 1 al día hábil siguiente del Paso 2 (y en «Audios y mensajes», recién a las 24 h); el Seguimiento 2 al día hábil siguiente del link; el 3, dos días hábiles después.
- **La variable `{del_consultorio}`** («del Consultorio Odontológico Pérez», «de AB Consultorios» o «del consultorio de la Dra. Pérez») queda para quien prefiera nombrar el consultorio.
- **Los textos anteriores** (`whatsapp_saludo`, `whatsapp_1`, `whatsapp_consultorio`, `whatsapp_2`, `whatsapp_3`, `whatsapp_demo`) ya no se usan; si alguno estaba editado, queda guardado en la base sin efecto.
- **Instagram:** sin link (los pedidos de mensaje con links se filtran); si contesta, le pasás el link.
- **Llamada:** el objetivo es el WhatsApp de la persona que decide.

**Variante si responden poco** (pregunta primero, sin link):

> Hola {saludo}, ¿cómo estás? Soy Axel, de Turnia. Una pregunta rápida: cuando estás atendiendo, ¿quién le contesta el WhatsApp a los pacientes que escriben para pedir turno? Armé una asistente que lo hace sola, con tu agenda. Si querés, te paso una demo con tu consultorio: es un minuto.

## Cómo mejorar el WhatsApp en frío (02/12)

Una revisión de la secuencia actual con los números que hay y con lo que dicen los estudios de prospección en frío. Las variantes se prueban en Panel → Follow-up como versión «a prueba», que la recibe la mitad de la etapa. Así se compara con datos y no a ojo.

### Dónde se pierde hoy

| Paso | Dato | Lectura |
| --- | --- | --- |
| Saludo → respuesta | 215 saludos al 08/11 y 14 respuestas reales en la lectura del 08/11 (unas 6 de cada 100). El 09/11, 3 de 6 contestaron como si fuera un paciente («¿Es por un turno?») | Para WhatsApp en frío, 3 a 5 de cada 100 es lo normal y 10 a 20 con personalización de verdad ([Sendr](https://www.sendr.ai/blog/b2b-whatsapp-cold-outreach-guide), [SBL](https://sbl.so/whatsapp/whatsapp-cold-outreach-reply-rates/)). Hay margen para duplicarlo |
| Demo enviada → abierta | 149 → 19 (13 %) | El link es donde más se pierde |
| Abierta → habló con Sofi | 19 → 11 (58 %) | La demo funciona cuando la abren |

**El cuello de botella está antes de la demo:** en que respondan y en que abran el link.

### Qué cambiar, de más a menos impacto

1. **Un saludo honesto, con motivo y una pregunta fácil, en vez de «¿Hablo con la recepción de…?».**
   - **El problema:** el saludo de hoy suena a paciente. La mitad de las respuestas eran «¿es por un turno?», y cuando aparece la venta se siente un engaño.
   - **El riesgo:** el bloqueo de quien se sintió engañado es lo que más castiga a un número. Con más de 2 bloqueos cada 100 chats, WhatsApp restringe la cuenta ([wha.tools](https://wha.tools/blog/how-to-warm-up-whatsapp-number)).
   - **Qué dice la evidencia:** el primer mensaje que funciona tiene cinco partes ([Sellinger](https://sellinger.ai/blog/whatsapp-cold-outreach-b2b), [SBL](https://sbl.so/whatsapp/whatsapp-cold-outreach-b2b-guide/)):
     - quién sos;
     - por qué le escribís;
     - algo concreto de su consultorio;
     - una pregunta que se conteste con una palabra;
     - una salida fácil.
2. **Algo real de su consultorio en la primera línea:** el tratamiento que figura en Doctoralia, el anuncio que pauta, el barrio o la temporada. La personalización que va más allá del nombre casi duplica las respuestas: 17 contra 7 de cada 100 ([Woodpecker, citado por Whali](https://whali.com/blog/cold-email-mistakes-reply-rate)). Las señales ya están en la ficha («Señales», «Especialidad»).
3. **Entibiar antes de escribir:** una llamada de 30 segundos a la recepción («les mando por WhatsApp una prueba armada para la Dra. X, ¿a qué número?») o seguirlos y escribirles por Instagram. El contacto tibio responde unas 3 veces más que el frío en el mismo canal ([Sendr](https://www.sendr.ai/blog/b2b-whatsapp-cold-outreach-guide)). Probarlo con una tanda de 30 de prioridad 1.
4. **Menos pasos hasta el link:** hoy son saludo, permiso y link, y en cada paso se pierde gente. La variante A de abajo junta el saludo y el permiso en un solo mensaje honesto.
5. **Contestar en minutos a quien responde:**
   - **El dato:** quien intenta contactar dentro de la primera hora tiene casi 7 veces más chances de tener una conversación real con quien decide ([Harvard Business Review, 2011](https://hbr.org/2011/03/the-short-life-of-online-sales-leads), 1,25 millones de consultas). Otro estudio, citado por [Sopro](https://sopro.io/resources/blog/why-your-lead-response-times-could-be-killing-your-sales/), lo lleva a 21 veces entre 5 y 30 minutos.
   - **En la práctica:** la lectura de WhatsApp es diaria, así que mandá en tandas cuando puedas mirar el teléfono las 2 horas siguientes.
6. **Un audio corto después de la primera respuesta:** 15 a 20 segundos, con su nombre. Es lo más difícil de confundir con un envío masivo. Hoy el audio va recién en el Seguimiento 2.
7. **Cuidar el número:**
   - **Volumen:** no más de 20 a 25 chats nuevos por día y por línea.
   - **Textos:** dos o tres versiones del saludo que se alternan, nunca idénticos.
   - **Links:** ningún link en el primer mensaje.
   - **Perfil:** el de WhatsApp Business completo.
   - **Cuándo frenar:** el día que aparezcan 2 o 3 respuestas enojadas o bloqueos.
8. **Horario:** de martes a jueves, de 10 a 12 y de 15 a 17. Evitar el lunes a la mañana: la recepción está vaciando la cola del fin de semana y lo nuevo se pierde.

### Las variantes para probar (odontólogos, a la recepción)

Una por vez contra la actual, cada una con 100 a 150 saludos. Con 6 respuestas cada 100, hace falta ese tamaño para ver si una duplica a la otra.

- **A · Honesto y con permiso (junta el Paso 1 y el 2):**
  > Hola! Soy Axel, de Turnia, de Mar del Plata. No es por un turno 🙂 Le armé al consultorio {del_consultorio} una prueba gratis de una asistente que contesta el WhatsApp cuando están atendiendo o ya cerraron. ¿Te la paso para que la mires? Es un minuto.
  - Si dicen que sí, va el Paso 3 (el link).
  - Si no contestan en 24 horas, el Seguimiento 1 de siempre.
- **B · Pregunta de dolor primero:**
  > Hola! Soy Axel, de Turnia (Mar del Plata), no es por un turno. Una consulta rápida para recepción: los WhatsApp que entran a la noche y el fin de semana, ¿los contestan el lunes o alguien los mira antes?
  - Cuando responde, el Paso 2 se apoya en lo que dijo: «justo para eso armé…».
- **C · El tratamiento de Doctoralia** (para los que lo tienen cargado):
  > Hola! Soy Axel, de Turnia. Vi que {destinatario} hace implantes: armé una asistente que contesta por WhatsApp las consultas de implantes cuando están atendiendo y da el turno de evaluación. ¿Te la paso para que la pruebes?
  - Hoy no hay una variable para el tratamiento: se escribe a mano o se suma `{tratamiento}` si funciona.

**Qué no hacer:**
- Hacerse pasar por paciente.
- Decir «vi que tardan en contestar» sin haberlo medido.
- Mandar el mismo texto a todos.
- Mandar el link de entrada.

**Cómo leer el resultado:** respuestas sin contar las automáticas, sobre saludos enviados, por versión (Follow-up → Resultados). Después, demos abiertas sobre demos enviadas. Si la A gana en respuestas pero pierde en demos abiertas, el saludo atrae curiosos y no interesados.

**En clínicas estéticas:** el mismo criterio ya está en sus mensajes de fábrica (ver «El playbook: demo a pedido»). La variante que más rinde ahí es nombrar el anuncio que pautan.

## Audios de seguimiento (05/11)

La idea es mandar un audio a cada grupo del funnel de demos de Chapa Labs (`/prospecting/turnia` → Odontólogos). Al 05/11, con «Todo», los grupos son:

- **No abrieron la demo:** 137.
- **La abrieron sin hablar con Sofi:** 26.
- **Hablaron con Sofi:** 12.

Lo decidido, y abajo la herramienta para mandarlos.

**Guiones (15 a 20 segundos; el link va como texto debajo del audio):**

1. **No abrieron la demo:** «Hola Dra. [nombre], soy Axel, de Turnia. Te armé una recepcionista virtual que contesta el WhatsApp de tu consultorio y da turnos cuando estás atendiendo. Ya está lista con tu nombre: tocá el link y escribile como si fueras un paciente. Es un minuto.»
2. **La abrieron sin hablar con Sofi:** «Hola Dra. [nombre], Axel de Turnia. Lo bueno de la demo es escribirle a Sofi: probá mandarle "¿me dan un turno para mañana?" y mirá cómo contesta. Si querés, la probamos juntos en diez minutos.»
3. **Hablaron con Sofi:** «Hola Dra. [nombre], Axel de Turnia. ¿Qué te pareció Sofi? Estoy sumando los primeros consultorios de Mar del Plata como fundadores, con lugares limitados. ¿Lo charlamos 15 minutos esta semana?»

**Reglas que siguen valiendo:**
- El audio cuenta como uno de los tres mensajes.
- No se le escribe a quien pidió la baja.
- Nunca se dice «vi que la abriste».
- Registrar cada envío en el panel, para medir en el funnel qué audio funcionó.

**Grabar una vez y mandarlo a muchos.** Desde la app de WhatsApp no se puede sin que se note:
- Si se reenvía desde otro chat (aunque sea el chat con uno mismo), sale «Reenviado».
- Si se adjunta como archivo, llega como archivo de audio y no como nota de voz.

Como nota de voz nativa solo sale por API: WAHA permite mandar un `.ogg` (Opus) como nota de voz. Condiciones:
- Tiene que salir del mismo número desde el que se prospectó; si no, llega a un chat nuevo. Eso exige conectar ese número a WAHA, escaneando el QR.
- WAHA no es oficial y mandar el mismo audio a muchos expone al bloqueo. Hay que espaciarlo (unos 20 por día, con minutos entre cada uno).
- Una sola grabación no puede decir el nombre: saluda en general, y el nombre y el link van en un texto antes.

**Recomendación que se le dio al usuario:**
- Grupos 2 y 3 (38 personas): grabarlos a mano.
- Grupo 1: una sola grabación por WAHA, o solo texto.
- Hecho como MVP el 05/11: Panel → Prospección → **Mandar audio** (ver abajo).

Respetar las reglas de WAHA de `PENDIENTES.md`: no tocar las instancias existentes.

**Audios a mano (06/11):** en Chapa Labs (`/prospecting/turnia?vista=odontologos`), el botón «🎤 Audio» de cada fila registra que le mandaste un audio desde tu celular. Cuenta como uno de los tres mensajes, salvo que ese día ya hayas registrado un mensaje (el texto y el audio que salen juntos son uno solo). Queda la nota «Audio de seguimiento (a mano)» y la fecha en la columna «Audio enviado» de la planilla. API: `POST /api/prospeccion` con `{ type: "sent", channel: "whatsapp", format: "audio" }`.

### Panel → Prospección → Mandar audio (MVP, 05/11)

`/panel/prospeccion/audio`. Código en `src/lib/sales/voice-outreach.ts`; tablas `sales_voice_notes` y `sales_voice_sends`.

- **El audio:** se sube una vez. Lo mejor es grabarlo como nota de voz en el chat con uno mismo, exportarlo y subir el `.opus`/`.ogg`: sale tal cual (`convert: false`). Un `.m4a`, `.mp3` o `.webm` sale con `convert: true`, que depende de que ese WAHA convierta. Por eso primero «Mandármelo» a un número propio (no cuenta en el embudo ni en el tope).
- **A quién:** los tres grupos con las definiciones del embudo (no abrió = sin `opened_at` ni `demo_at`; abrió = `opened_at` sin `demo_at`; habló con Sofi = `demo_at`). Solo «Contactado», con 1 o 2 mensajes, celular y sin baja. Quien respondió se atiende a mano.
- **Cómo sale:** texto opcional antes (`{saludo}`, `{link}`), visto, unos segundos de «grabando audio…» y la nota de voz. De a uno, con una pausa al azar de 3 a 6 minutos que lleva la página (hay que dejar la pestaña abierta). Frena con dos errores seguidos.
- **La secuencia en «Audios y mensajes» (09/11, más tarde).** Las etapas son los pasos de la secuencia: `saludo` (Paso 1), `permiso` (Paso 2: respondió el saludo), `entrega` (Paso 3: respondió el Paso 2), `sin_respuesta` (Seguimiento 1: 24 h del Paso 2 sin respuesta) y, después del link, `no_abrio`, `abrio` y `hablo` (Seguimientos 2 y 3, según cuántos lleva), además de `no_interesa`. Antes del link sale solo texto; el Paso 1 y el 2 no pueden llevar link y el 3 y el Seguimiento 1 tienen que llevarlo (la API lo dice en `stage.link`). El seguimiento solo muestra a quien no respondió después de nuestro último mensaje y no recibió nada hoy. `POST { action: "sync" }` lee las respuestas en el momento (lo mismo que «Leer WhatsApp ahora», con su mínimo de 10 minutos). Un texto del seguimiento se guarda como `etapa:número` (`no_abrio:3`), así el Seguimiento 2 y el 3 pueden salir escritos los dos.
- **Todas las etapas desde Chapa (09/11).** La API (`/api/prospeccion/audio`) suma dos etapas antes de la demo: `saludo` (por saludar: «Por contactar», sin mensajes ni saludo; un número compartido aparece una vez, por la persona de mejor prioridad) y `presentacion` (saludado, falta la demo). El saludo es **solo texto y sin link** (se rechaza un audio o un link) y no pide confirmar la línea. La presentación tiene que llevar el link de su demo. En todas menos el saludo se puede mandar un audio, un texto o los dos (`note` vacío = solo texto). Sin audio y con el texto vacío sale el mensaje del panel que le toca (`whatsappTemplateKey`, a la persona o a la recepción). Cada envío pasa por `recordTouch` (el saludo queda como `greeted_at`; la presentación suma el primer mensaje) con `message_format` `audio` o `texto` y `voice_stage`, y la línea que lo mandó queda confirmada para esa persona. `sales_voice_sends` guarda la etapa (`stage`) y un texto sale una sola vez por etapa y persona. El cupo diario y la pausa son los mismos para audios y mensajes. El panel de Turnia sigue mostrando solo las tres etapas del seguimiento.
- **Quienes dijeron que no (09/11).** Etapa `no_interesa`: «No le interesa» en la base, o «Respondió» cuando la última respuesta que leyó la lectura diaria de WhatsApp es un «no, gracias», «no estamos interesados» o parecido (`NO_INTERESA_PATTERN`). Sale una vez, solo texto: «Gracias por contestarme. No te escribo más. Si me decís en una línea por qué no te sirve, me ayudás un montón.» Desde el 09/11 es la etapa **«Feedback de no interesados»** y su texto es el mensaje `whatsapp_feedback` de Mensajes y metas (se edita como los demás). No suma uno de los tres mensajes. Queda en la historia como «Pedido de feedback» y la persona pasa a «No le interesa». La línea cuenta como confirmada si la lectura diaria encontró que esa persona nos contestó ahí (vale para todas las etapas). La API devuelve `reply`, la última respuesta, para verla al elegir.
- **Reglas desde Chapa (07/11).** En «Mandar audios → Reglas de envío» se editan el cupo diario compartido, los contactos por tanda y las pausas mínima y máxima. Valores iniciales de 20 por día, 5 por tanda y 3 a 6 minutos. El cupo puede aumentarse desde el panel. Turnia guarda los ajustes en la base y aplica el cupo y la pausa mínima al reservar cada envío. Horario de 8 a 21 h de Buenos Aires. La misma nota queda reservada por contacto o teléfono para evitar duplicados.
- **Registro:** cada envío suma un mensaje (`recordTouch`, programa el seguimiento), deja la nota «Audio de seguimiento: «nombre»» en la historia y manda `prospect_followup_sent` con `message_format: "audio"` a PostHog.
- **Conexión (06/11):** se reutilizó `n8n/waha`, sesión `default`, vinculada al 0022 y sin webhooks. La variable de Production `WAHA_PROSPECCION` contiene `url`, `apiKey`, `session` y `phone`. El envío requiere coincidencia con `phone`. Para la prueba usar el 5483, donde ya se recibió una nota de voz nativa. Las sesiones de las clínicas se administran por separado.
- **Chapa Labs → Turnia → Odontólogos:** «Mandar audios» se autoriza con una sesión administradora de Turnia. Las etapas usan las mismas definiciones y el mismo cupo que el panel de Turnia. La elección del audio por etapa queda en el navegador. Se puede grabar o subir un archivo y escuchar el audio. Las grabaciones se guardan en formato Ogg/Opus para enviar la nota nativa. Los destinatarios se eligen a mano según el número con el que se inició cada chat. «Buscar sus chats» (`action: "detect"`, `syncVoiceSendersFromWaha`) lee `/api/{session}/chats` del WAHA emisor (los `@lid` se resuelven con `/lids`) y marca esa línea a cada contacto que tiene chat ahí, sin mandar nada. Con NOWEB necesita el historial (store) prendido en la sesión; si no, avisa y queda la confirmación a mano.

## Después de la demo: «Escribirle a Axel» (05/11)

Hasta el 05/11, al terminar la charla con Sofi solo aparecía «Conversación terminada.»: de 8 personas que hablaron con Sofi, ninguna pidió una llamada desde la demo. Lo que se cambió, con los datos de PostHog del 30/10 al 05/11:

- **Cierre de cada charla:** cuando termina una conversación en la que Sofi contestó (la corte la persona, Sofi o el tiempo), aparece en el chat una nota de Axel: «{Nombre}, ¿la dejamos atendiendo en {consultorio}?», con un solo botón, **Escribirle a Axel**. Abre el WhatsApp de Axel (+54 9 11 3023-5483, en `src/lib/sales/contacto-axel.ts`) con el mensaje escrito. Volver a llamar o escribir sigue a mano, en segundo plano.
- **Sofi entrega la posta:** en la demo del navegador, al final (después del turno de prueba o al despedirse) dice una vez «Esto fue la demo… tocá Escribirle a Axel en la pantalla». En las demos por WhatsApp o Telegram sigue «el equipo lo va a contactar».
- **Su página es una sola (desde el 07/11):** `/p/<código>` es la esfera de Sofi, el chat arriba a la derecha y la ficha de su consultorio abajo, antes y después de hablar con Sofi. «Escribirle a Axel» aparece al terminar cada charla y en la ficha («¿Preferís que te la muestre yo?»). Si la demo está pausada, al tocar la esfera aparece el aviso con el botón. Hasta el 07/11 había dos versiones: «Probar la demo» antes y «¿dejamos a Sofi atendiendo…?» después.
- **Voz en el celular, chat en la computadora:** en el celular 3 de 5 eligieron voz (y la única que respondió usó voz); desde la computadora los 3 pasaron al chat en segundos. Sin micrófono (permiso denegado), pasa sola al chat en vez de mostrar un error.
- **Sin caminos que compitan:** `/p/<código>` no tiene menú ni pie, solo el logo. En la demo ya armada de `/probar-demo`, el header no muestra «Pedí una demo» ni «Probá con tu web», y la página no cierra con el bloque «¿Listo para transformar…?».
- **En la ficha:** cada toque en «Escribirle a Axel» queda en su historia («Tocó «Escribirle a Axel» · WhatsApp · al terminar la demo») y su seguimiento pasa a hoy, aunque no haya mandado el mensaje. Uno cada 6 horas.
- **«Hablaron con Sofi» = conversaron:** la herramienta de audios usa la misma definición que Chapa Labs (`conversoSql` en `outreach.ts`: una conversación en la clínica de su demo en la que **la persona escribió o habló**), no el toque en «Probar la demo». Desde el 06/11 no cuenta la conversación que solo tiene el saludo de Sofi (abrió la llamada o el chat y se fue sin decir nada): antes contaba y marcaba «Interactuó» a quien no había interactuado.

**El cierre para la recepción (09/11).** La secuencia le escribe a la recepción, así que la demo de `/p/<código>` la suele probar ella (o un doctor al que se la reenviaron). El cierre ya no le habla al odontólogo por su nombre:
- **Una frase y el botón principal, «Reenviárselo a los doctores»:** «Si ves que responde bien, reenviáselo a los doctores: a ellos les rellena solos los huecos de turnos que se cancelan sobre la hora». El botón abre WhatsApp con el mensaje para los doctores ya escrito y se elige a quién mandárselo (`wa.me/?text=`). Es el segundo mensaje del Seguimiento 3, el de Mensajes y metas, con el link de su demo (`doctorsMessage`). Queda en su ficha como nota, una vez cada 6 horas, y en PostHog como `forward_doctors`.
- **Abajo, «Escribirle a Axel»:** con el mensaje «Hola Axel! Probé el simulador de {consultorio}. ¿Lo vemos funcionando con nuestros horarios y obras sociales?» (sin «soy…»: el chat ya dice quién es).
- **Por qué línea:** abre el chat con **la línea que le escribió**, para que la charla siga ahí: la última que le mandó algo por WAHA desde «Audios y mensajes», la que encontró la lectura de WhatsApp o la confirmada a mano (`demoContactLine`). Si se le escribió a mano sin registrar la línea, abre el WhatsApp Business de Axel (5483). Lo mismo en «¿Preferís que te la muestre yo?» y en la demo pausada.
- **`/probar-demo`** (la demo con la web de quien la pide) no cambia: ahí escribe la propia persona.

Qué mirar: `demo_closing_viewed` → `cta_clicked` con `cta_id = forward_doctors` o `talk_axel` (por `cta_location`) → respuestas en el WhatsApp de Axel.

## Panel → Prospección

- **Para hoy:** tres bloques. «Esperan la demo»: los que saludaste, con «Mandar la demo» para cuando te respondan; viene plegado. «Seguimientos de hoy»: a quienes les mandaste la demo y no respondieron (arriba, quienes la abrieron o probaron). «Nuevos para hoy»: por prioridad, hasta la meta del día (50). Los dos primeros se pliegan y despliegan tocando el título, y el panel recuerda cómo los dejaste. «Saludar por WhatsApp» abre WhatsApp Web (o la app en el celular) con el saludo escrito y queda registrado; ese mismo día pasa a «Esperan la demo». Desde «Mandar la demo» se programa el seguimiento. Si dos personas comparten número, el mensaje sale una sola vez.
- **Esperando respuesta**, **Interesados** (respondieron, abrieron o probaron su demo) y **Todos**, con filtros por zona, canal, estado y búsqueda.
- **Ficha:** el mensaje que toca, Instagram (copia el mensaje y abre el chat), llamada con guion, «Lo visité», estados, datos editables (saludo, consultorio, teléfono y de quién es —celular de la persona, celular del consultorio o fijo—, Instagram, web), notas e historia. «Buscar su Instagram» y «Buscar en Google» abren la búsqueda armada.
- **Google Sheets:** con «Conectar con Google», la prospección y los pedidos de demo quedan en una planilla de tu Drive que se actualiza sola con cada cambio (`GOOGLE_SHEETS.md`).
- **Importar por la API (08/11):** lo mismo que «Importar lista», de servidor a servidor: `POST /api/prospeccion` con `{ import: { csv, overwrite } }` y la clave de siempre (`Authorization: Bearer $METRICS_SECRET`). Así una IA puede importar la lista que arma sin pasar por el panel.
- **Importar de nuevo:** sin marcar nada, a los que ya están solo se les completa lo que falta. Con «Reemplazar los datos de los que ya están por los del archivo», lo que trae el archivo pisa lo cargado (nunca el nombre, el estado ni los contactos).
- **Deshacer contacto:** si tocaste WhatsApp para probar (o abriste el chat y no mandaste), «Deshacer contacto» borra ese último mensaje, llamada o visita; sin contactos, vuelve a «Por contactar» y no cuenta para la meta.
- **Su demo:** «Ver lo que recibe» abre la página como la ve el odontólogo, sin contar como visita. Cuando él la abre o la prueba, queda en la ficha y el seguimiento pasa a hoy. Si la prueba, también aparece en Pedidos de demo.
- **Estados:** Respondió, Reunión, Cliente, No le interesa, No tiene WhatsApp y **Pidió no recibir más**, que lo saca para siempre (también de las llamadas de Sofi).

## Panel → Follow-up (07/11, traído de habita.)

Una **next best action** por cada etapa del embudo de [`EMBUDO.md`](EMBUDO.md), con versiones medidas para ir mejorando los mensajes con datos. Está en el menú del equipo, debajo de Prospección.

| Etapa | Quiénes | Convierte cuando… |
| --- | --- | --- |
| Sin saludar | Por contactar, con celular, sin baja y sin que otro del mismo número ya haya recibido el mensaje (como «Para hoy») | se le manda el saludo |
| Saludado, sin demo | Recibieron el saludo, todavía sin la demo | se le manda la demo |
| Demo enviada, sin abrir | Recibieron su demo `/p/<código>` y no la abrieron | la abre |
| Abrió la demo, sin conversar con Sofi | La abrieron y no hablaron ni escribieron en la demo | conversa con Sofi |
| Conversó con Sofi, sin cuenta | Conversaron, sin acceso propio al panel | tiene un código de «Acceso del consultorio» sin revocar |
| Cuenta creada, sin actividad | Con cuenta, sin el criterio de cuenta activa en esta semana (3 pacientes y 1 turno de Sofi) | queda activa |
| Cuenta activa, sin pago | Activas, todavía no en «Cliente» | pasa a Cliente |

Cada persona está en su paso más alto; no se exige haber pasado por el anterior, como en `EMBUDO.md`. Quedan afuera los cerrados (No le interesa, No tiene WhatsApp, Pidió no recibir más), los que tienen la baja, los fijos sin respuesta y los clientes.

- **Versiones:** texto (con las variables de Prospección y `{panel}`), canal (WhatsApp o tarea), cuándo se dispara y los call to actions (Abrir WhatsApp, Link demo, Link panel, Copiar mensaje). Una versión guardada no se edita ni se borra: cambiar algo crea la siguiente. Por etapa hay una activa y, como mucho, una a prueba: la recibe la mitad de las personas de la etapa, siempre la misma mitad. La V1 de las tres primeras etapas es el mensaje de fábrica de Prospección.
- **Ejecutar:** arma el mensaje para esa persona. «Abrir WhatsApp con el mensaje» abre WhatsApp Web (o la app en el celular). «Confirmar envío» cuenta la ejecución y abre a la siguiente. «No se envió» pide el motivo y no cuenta.
- **Qué registra:** en las tres primeras etapas, confirmar es el mismo contacto que en Prospección (`recordTouch`: saludo, demo o seguimiento, con sus eventos de PostHog y el límite de tres mensajes), así que cuenta igual en `npm run embudo`. En las etapas siguientes queda como nota en su historia.
- **Números:** por versión, ejecuciones (envíos confirmados, una vez por persona), conversiones (hoy está en un paso más alto que al recibirla, sin plazo) y tasa. Con menos de 30 ejecuciones dice «muestra chica».
- **Extensión:** las franjas tienen `data-testid="followup-stage"` (con `data-stage`) y cada persona `data-testid="followup-item"` (con `data-outreach`, `data-status` y `data-version`). Los botones son `followup-execute`, `followup-message`, `followup-open`, `followup-confirm`, `followup-failed`, `followup-failed-reason`, `followup-failed-save`, `followup-link-demo` y `followup-link-panel`.
- **Datos:** `sales_followup_versions` y `sales_followup_executions` en `supabase/schema.sql`; la lógica, en `src/lib/sales/followup-stages.ts` (pura) y `src/lib/sales/followup.ts`.
- **habita.:** lo mismo en amoblaia, `/admin/follow-up` (`docs/FOLLOWUP.md`).

### La cola, operada desde Chapa Labs (08/11, fases 1 a 4 de habita.)

Chapa Labs (`/prospecting`, pestaña «Hoy» con Turnia y habita. juntas) opera una sola cola de Follow-up por `/api/prospeccion`, con la misma lógica que la de habita. y los datos de Turnia. Lógica en `src/lib/sales/followup-plan.ts` (pura) y `src/lib/sales/followup-queue.ts`.

- **Situación** de la conversación: sin respuesta, respondió el saludo, interesado, neutro, pregunta precios, pide más adelante, derivó, rechazo, no contactar, sin WhatsApp, número incorrecto. Sale del estado de Prospección; la marcada a mano vale mientras siga en el mismo paso del embudo, y también cambia el estado en Prospección (Respondió, No le interesa, Sin canal, Baja) para que este panel y el embudo digan lo mismo.
- **Grupos y prioridad:** respuestas y demos por enviar (alta), seguimientos (media), contactos nuevos (baja); se cambia a mano. Dentro de cada una: la prioridad de la lista, los que pagan anuncios y los que esperan hace más.
- **Bloqueos** (con el motivo a la vista): sin texto en la etapa, sin WhatsApp, posible duplicado (el número ya recibió un mensaje), tope diario de saludos (la meta del día de Prospección), fuera de horario (lunes a sábado de 8:30 a 21; los nuevos hasta las 20) y reprogramada.
- **Programadas:** los primeros pasos siguen la cadencia de Prospección (su «Próximo paso» en días hábiles); los siguientes salen 48 h después del último mensaje. Una respuesta se atiende enseguida.
- **Tomas:** al ejecutar, quien opera la toma 10 minutos (`sales_followup_claims`); la otra persona ve «Lo tiene Facu» y no puede tomarla ni confirmarla. Confirmar es idempotente, también si ya pasó de etapa.
- **Quién:** cada ejecución guarda quién la hizo (`sales_followup_executions.actor`); situación, prioridad, reprogramación, responsable y respuestas quedan en `sales_followup_audit`.
- **Resultados:** por versión (los de siempre), por quien ejecutó y el tiempo mediano entre saludo, demo enviada, demo visitada y demo probada.
- **API:** `GET ?vista=followup`, `GET ?vista=filas` (la planilla «Prospección» leída de la base, con la historia, la línea de cada uno y `whatsappInbox` para «Responder»: ver `CENTRO_COMERCIAL.md`) y `POST { by, followup: { op } }` con `claim`, `open`, `confirm`, `fail`, `release`, `situation`, `reply`, `replies`, `snooze`, `priority`, `owner`, `version-create` y `version-status`.
- **Respuestas de WhatsApp:** una vez por día se leen los chats de las dos líneas de WAHA (0022 y 5483) y cada respuesta nueva pasa a «Respuestas para atender» sola (ver `CENTRO_COMERCIAL.md` → «Lectura diaria de WhatsApp»). Se puede seguir registrando a mano.
- **Diferencias con habita.:** las esperas no se editan (son la cadencia de Prospección) y una versión no se edita (se crea la siguiente); no hay bandeja aparte de respuestas: una respuesta registrada queda en el grupo «Respuestas» con su texto. Panel → Follow-up sigue mostrando las etapas y las versiones como antes.

## Cuando responde

Lo que se promete al terminar la demo («{Nombre}, escribime y en 15 minutos probamos a Sofi, sin costo, con los horarios, tratamientos y obras sociales de tu centro», desde el 07/11) es esto: probarla con sus horarios, sus tratamientos y sus casos. **No** se promete su agenda real: si usa papel o un software que no integramos (Dentalink, Doctoralia), eso se resuelve en el setup.

1. **Pedile los datos por WhatsApp y cerrá el horario** (copiar y pegar):

   > ¡Genial, {nombre}! Para mostrarte a Sofi con tu consultorio, pasame:
   > 1. Días y horarios de atención (si son varios profesionales, los de cada uno).
   > 2. Los tratamientos que más te piden y cuánto dura cada turno (por ejemplo, consulta 30 min, limpieza 45).
   > 3. Obras sociales y prepagas que tomás, o si es solo particular.
   > 4. ¿Cómo llevás hoy la agenda? (papel, Google Calendar, un sistema…)
   >
   > ¿Te queda bien {día} a las {hora}? Son 15 minutos, por videollamada o paso por el consultorio.

   Si no contesta todo, alcanza con los horarios: el resto sale de la plantilla odontológica.

2. **Antes de la reunión (10 minutos, en el panel):**
   - Clínicas → buscá la demo que armó desde su link (sale con el nombre de su consultorio) → «Abrir configuración» → «Conservar esta demo». Si no armó ninguna: «+ Crear una clínica manualmente», especialidad Odontología (carga sola las prestaciones de la plantilla).
   - Configuración → Equipo y horarios (sus profesionales y horarios), Prestaciones (ajustá las duraciones que te pasó) y Coberturas.
   - Probar a Sofi → «Preparar el enlace» de WhatsApp: tené el QR a mano.

3. **En la reunión (15 minutos):**
   - 2 min: cuántos WhatsApp le entran fuera de horario y quién los contesta hoy.
   - 5 min: escanea el QR y le escribe a Sofi desde su celular, como un paciente («¿me das un turno para el jueves?», «¿atienden por OSDE?»). Ve que ofrece **sus** horarios y **sus** tratamientos, y el turno aparece en la Agenda del panel.
   - 3 min: la cuenta con sus números (cuánto vale un paciente nuevo y cuántos se pierden de noche).
   - 5 min: próximo paso. Programa Fundadores: queda operativa en 14 días (si no, se devuelve el setup); en el setup se conecta su WhatsApp y, si usa Google Calendar, su agenda. Oferta vigente: sin cotizar antes de la charla (`COMERCIAL_AGUSTIN.md`).
   - **Si atiende solo** (19/11): plan Consultorio, **US$ 99 por mes** (anual US$ 83), solo WhatsApp. **No le mandes `/pricing` antes de la charla**, y el link de Consultorio (`turniasalud.app/pricing/consultorio`, que no figura en `/pricing`) solo al cierre. Un solo precio para todos: en un barrio los colegas se conocen. El guion, en este orden:
     1. Diagnóstico: cuántos mensajes contesta entre paciente y paciente, cuántos le quedan sin respuesta de noche o el fin de semana, y la pregunta de permanencia: «si te funciona, ¿la idea es tenerlo a largo plazo?».
     2. Core Access como referencia, en una frase: «Las clínicas de 2 o 3 sillones usan Core Access, a US$ 290, porque suman la atención por teléfono; para tu estructura hoy no se justifica».
     3. Consultorio a US$ 99, recomendado por su estructura, no como «el plan barato».
     4. Si duda: «Por ser de los primeros de Mar del Plata y Miramar, el setup va bonificado si arrancamos antes del …», con un mínimo de 3 meses.
     5. Si sigue dudando por plata: el pago anual, US$ 83 por mes.
     6. Al cierre, el link de Consultorio por WhatsApp. Ya muestra el setup bonificado y las dos garantías (14 y 30 días). La garantía de los 100 pacientes es solo de Revenue Growth.
   - **Tipo de cambio:** siempre el **dólar MEP** del día, como dicen las dos páginas.

| Te dice | Respondé |
|---|---|
| ¿Cuánto cuesta? | Depende de cuántos mensajes y turnos manejan. Primero probala; si te sirve, en 15 minutos te armo la propuesta. |
| Ya tengo secretaria | No la reemplaza: cubre la noche, el fin de semana y los picos, y le deja los turnos dados. |
| Uso Doctoralia / Dentalink | La integración todavía no está: en el piloto Sofi da turnos en los horarios que le reserves. Decilo así. |
| ¿Y si se equivoca? | Usa solo lo que cargás; lo que no sabe lo deja como tarea para una persona y ves todas las conversaciones. |

## Reglas

- **Tu WhatsApp, no el chip de WAHA.** Usá WhatsApp Business con el perfil de Turnia (`public/marca/turnia-perfil.png`, descripción y web): un número con logo genera más confianza que uno anónimo.
- **De a uno y personalizado.** Si muchos bloquean o reportan, WhatsApp restringe el número. Si aparece un aviso de restricción, frená por ese día.
- **Baja inmediata y para siempre** ante cualquier «no me escribas». Tres mensajes como máximo (el Paso 1 y el 2 no cuentan), y siempre identificado.
- **Llamadas:** antes de llamar en volumen, revisá el Registro Nacional No Llame. Respetá cualquier «no».
- **No inventar** clientes, testimonios ni números. **No subir la lista al repo.**

## Qué sigue

- Prueba A/B del primer mensaje desde el panel.
- Recordatorio diario («hoy te tocan 12 seguimientos») por el canal que elija Axel.
- Encontrar el Instagram de los fijos y de los que no tienen teléfono (hoy es un botón de búsqueda por persona).
- Cuando haya saldo y autorización: Sofi llama a los que abrieron la demo y no respondieron (Panel → Comercial).
- Otras ciudades: misma lista y mismo proceso. Hecha la lista 2 (Tucumán, La Rioja, Bahía Blanca, La Plata, 02/11). La zona de Mar del Plata siguió con la lista 3 (cartillas de prepagas).
