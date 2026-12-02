// Prospección a odontólogos: mensajes, links y reglas de seguimiento. Sin base de datos, para
// usarlo igual en el servidor, en el navegador y en los tests.

import { addDaysKey, weekdayOfKey } from "@/lib/time";

export const OUTREACH_STATUSES = ["por_contactar", "contactado", "respondio", "reunion", "cliente", "no_interesa", "sin_canal", "baja"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export const STATUS_LABEL: Record<OutreachStatus, string> = {
  por_contactar: "Por contactar",
  contactado: "Contactado",
  respondio: "Respondió",
  reunion: "Reunión",
  cliente: "Cliente",
  no_interesa: "No le interesa",
  sin_canal: "Sin WhatsApp",
  baja: "Pidió no recibir más",
};

export const STATUS_TONE: Record<OutreachStatus, "gray" | "green" | "yellow" | "red" | "blue"> = {
  por_contactar: "gray",
  contactado: "blue",
  respondio: "yellow",
  reunion: "green",
  cliente: "green",
  no_interesa: "gray",
  sin_canal: "red",
  baja: "red",
};

/** Estados que salen de la cola: ya no se les escribe. */
export const CLOSED: OutreachStatus[] = ["no_interesa", "sin_canal", "baja", "cliente"];

export const CHANNELS = ["whatsapp", "instagram", "telefono", "persona", "email"] as const;
export type OutreachChannel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<OutreachChannel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  telefono: "Llamada",
  persona: "En persona",
  email: "Email",
};

/** Tres toques como mucho: el primero y dos seguimientos. */
export const MAX_TOUCHES = 3;

/**
 * De quién es el teléfono: su celular, el celular del consultorio (el WhatsApp que figura en su web,
 * lo lee la recepción) o un fijo. Los dos últimos reciben el mensaje pensado para la recepción.
 */
export const PHONE_KINDS = ["movil", "consultorio", "fijo"] as const;
export type PhoneKind = (typeof PHONE_KINDS)[number];
export const PHONE_KIND_LABEL: Record<PhoneKind, string> = { movil: "Celular", consultorio: "Celular del consultorio", fijo: "Fijo" };

/** Lo atiende el consultorio (la recepción), no la persona. */
export const isBusinessLine = (kind: PhoneKind | null) => kind === "consultorio" || kind === "fijo";

/**
 * El rubro de cada prospecto: odontólogos (desde el 26/10) o clínicas estéticas (desde el 02/12). Cada
 * rubro tiene su cola, sus métricas, sus metas y sus mensajes; la demo `/p/<código>` se arma con los
 * tratamientos del rubro.
 */
export const VERTICALS = ["odontologia", "estetica"] as const;
export type Vertical = (typeof VERTICALS)[number];
export const VERTICAL_LABEL: Record<Vertical, string> = { odontologia: "Odontólogos", estetica: "Clínicas estéticas" };
/** El rubro de un texto («estetica», «Clínicas estéticas», «Medicina estética»); null si no se reconoce. */
export function parseVertical(raw: string | null | undefined): Vertical | null {
  const t = (raw ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/estetic|aesthet|dermato|cosmiat|cosmetolog|\bspa\b/.test(t)) return "estetica";
  if (/odonto|dental|dentist/.test(t)) return "odontologia";
  return null;
}
export const isVertical = (v: unknown): v is Vertical => typeof v === "string" && (VERTICALS as readonly string[]).includes(v);

export type OutreachPerson = {
  code: string;
  /** El rubro: decide los mensajes y la demo. Sin el dato, odontología. */
  vertical?: Vertical;
  name: string;
  greeting: string;
  title: string;
  business_name: string;
  zone: string;
  address: string;
  specialty: string;
  phone: string | null;
  phone_kind: PhoneKind | null;
  instagram: string | null;
  website: string | null;
  touches: number;
  /** Cuándo se le mandó el Paso 1 (el saludo de WhatsApp, sin link). No cuenta como toque. */
  greeted_at?: string | null;
  /** Cuándo se le mandó el Paso 2 (el gancho que pide permiso para pasar el link). Tampoco cuenta como toque. */
  permission_at?: string | null;
  /** Estética: ya se mandó el único recordatorio de permiso, sin compartir todavía la demo. */
  permission_reminded_at?: string | null;
  /** Cuándo respondió por última vez (lo que leyó la lectura de WhatsApp o lo que se registró a mano). */
  last_reply_at?: string | null;
};

/**
 * La secuencia de WhatsApp (09/11). Los números de los consultorios los lee la recepción, así que
 * todos los mensajes le hablan a ella (no hay versión para el celular de la persona):
 * - Paso 1, el abridor: confirma que es la recepción y, cuando responde, habilita los links.
 * - Paso 2, el gancho de permiso: cuando responde el Paso 1. Sin link: pregunta si se lo puede pasar.
 * - Paso 3, la entrega y el puente al médico: cuando dice que sí. El link de su demo y el pedido de
 *   reenviárselo a los doctores.
 * - Seguimiento 1: si no respondió el Paso 2 en 24 h, el link directo igual.
 * - Seguimiento 2: a las 24 h del link, si no habló más (un audio de unos 12 segundos; este es el guion).
 * - Seguimiento 3: a las 48-72 h, el «Caballo de Troya»: dos mensajes, el segundo listo para que la
 *   recepción lo reenvíe a los doctores. Después no se le escribe más.
 * - Feedback de no interesados: a quien respondió que no, una vez, cierra la charla y pide en una línea por qué.
 * Los Pasos 1 y 2 no cuentan como uno de los tres mensajes: los tres son el link (Paso 3 o
 * Seguimiento 1), el Seguimiento 2 y el 3. Una línea con «---» separa dos mensajes que salen uno
 * después del otro.
 */
export const TEMPLATE_KEYS = [
  "whatsapp_abridor", "whatsapp_permiso", "whatsapp_permiso_turno", "whatsapp_permiso_profesional", "whatsapp_entrega", "whatsapp_entrega_profesional",
  "whatsapp_hablaste_doctor", "whatsapp_sin_respuesta", "whatsapp_seguimiento", "whatsapp_reenviable", "whatsapp_feedback", "whatsapp_feedback_sistema",
  "whatsapp_feedback_desconfianza", "instagram", "llamada",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export type Templates = Record<TemplateKey, string>;

export const TEMPLATE_LABEL: Record<TemplateKey, { title: string; hint: string }> = {
  whatsapp_abridor: {
    title: "WhatsApp · Paso 1: el abridor",
    hint: "Va siempre primero y sin link: confirma que es la recepción y, cuando responde, habilita los links. Que un desconocido mande un link de entrada es lo que hace que WhatsApp bloquee el número.",
  },
  whatsapp_permiso: {
    title: "WhatsApp · Paso 2: el gancho de permiso",
    hint: "Cuando responden el Paso 1 («Hola, sí, ¿qué necesitás?»). Sin link: pide permiso para pasarlo.",
  },
  whatsapp_permiso_turno: {
    title: "WhatsApp · Paso 2, si creen que sos un paciente",
    hint: "Cuando contestan el Paso 1 como a un paciente («¿Es por un turno?», «¿Para cuándo?»). Aclara que no y sigue como el Paso 2. Sin link; tampoco cuenta como uno de los tres. Chapa Labs lo sugiere solo en «Responder».",
  },
  whatsapp_permiso_profesional: {
    title: "WhatsApp · Paso 2, si contesta el profesional",
    hint: "Cuando el Paso 1 lo contesta el odontólogo en persona («Soy la Dra. …», «Soy Camila, ¿qué necesitabas?»). Le habla directo a él, no a la recepción. Sin link; no cuenta como uno de los tres. Chapa Labs lo sugiere solo en «Responder».",
  },
  whatsapp_entrega: {
    title: "WhatsApp · Paso 3: la entrega y el puente al médico",
    hint: "Cuando dicen «Dale, pasame» o «Sí, a ver». Lleva el link de su demo y le pide que se lo reenvíe a los doctores.",
  },
  whatsapp_entrega_profesional: {
    title: "WhatsApp · Paso 3, si es el profesional",
    hint: "Cuando el profesional dice «Dale, pasame». Lleva el link de su demo, sin el «reenviáselo a los doctores». Cuenta como el primero de los tres.",
  },
  whatsapp_hablaste_doctor: {
    title: "WhatsApp · Paso 3, si preguntan si ya hablaste con el doctor",
    hint: "El filtro típico de la recepción («¿Ya hablaste con la Dra. por esto?»): contesta con transparencia y entrega el link. Cuenta como el primero de los tres.",
  },
  whatsapp_sin_respuesta: {
    title: "WhatsApp · Seguimiento 1: sin respuesta al Paso 2",
    hint: "A las 24 horas, si clavó el visto en el Paso 2 y no pidió el link: el link directo igual.",
  },
  whatsapp_seguimiento: {
    title: "WhatsApp · Seguimiento 2: a las 24 h del link",
    hint: "Si no habló más después del link. Va como audio de unos 12 segundos: este es el guion (y el texto, si sale escrito).",
  },
  whatsapp_reenviable: {
    title: "WhatsApp · Seguimiento 3: el mensaje para reenviar",
    hint: "A las 48-72 horas. Son dos mensajes (los separa la línea «---»): el segundo queda solo, para que lo mantengan apretado y lo reenvíen a los doctores. Después no se le escribe más.",
  },
  whatsapp_feedback: {
    title: "WhatsApp · Feedback de no interesados",
    hint: "A quien respondió que no le interesa: una sola vez, cierra la charla y le pide en una línea por qué. No cuenta como uno de los tres mensajes.",
  },
  whatsapp_feedback_sistema: {
    title: "WhatsApp · Feedback, si ya tienen un sistema",
    hint: "Cuando el «no» ya trae el motivo («ya contamos con un sistema»): no le pregunta por qué, le pregunta cuál usan. Una sola vez; no cuenta.",
  },
  whatsapp_feedback_desconfianza: {
    title: "WhatsApp · Si desconfían del link",
    hint: "Cuando dicen que no abren links o que parece una estafa: no insiste con el link y ofrece mostrarla en una llamada corta. Una sola vez; no cuenta.",
  },
  instagram: { title: "Instagram: mensaje directo", hint: "Sin link: los pedidos de mensaje con links se filtran. Si contesta, le pasás el link." },
  llamada: { title: "Llamada: guion", hint: "No se envía: es para leer mientras llamás. El objetivo es conseguir el WhatsApp de quien decide." },
};

/** Separa dos mensajes que salen uno después del otro (como en Follow-up de Chapa Labs). */
export const MESSAGE_BREAK = "\n---\n";
/** Los mensajes de un texto con «---» entre medio (uno solo si no tiene). */
export const splitMessages = (text: string) => text.split(/\n[ \t]*-{3,}[ \t]*\n/).map((t) => t.trim()).filter(Boolean);

export const DEFAULT_TEMPLATES: Templates = {
  whatsapp_abridor: "Buenas! Hablo con la recepción de {destinatario}?",
  whatsapp_permiso:
    "Qué tal! Soy Axel. Sé que en recepción viven a mil con el WhatsApp, así que les armé gratis una ayudante virtual cargada con los datos de {destinatario}.\n\n" +
    "Sirve para que conteste sola las preguntas repetidas (si atienden tal obra social, cuánto sale, a qué hora abren) fuera de hora, así no llegan el lunes a la mañana con 100 mensajes atrasados.\n\n" +
    "Seguro tiene algún error porque la armé rápido con la info que encontré en internet. Te paso el link por acá y la probás 20 segundos como paciente a ver si le pifié en algo?",
  whatsapp_permiso_turno:
    "No, tranqui, no es por un turno! Soy Axel. Sé que en recepción viven a mil con el WhatsApp, así que les armé gratis una ayudante virtual cargada con los datos de {destinatario}.\n\n" +
    "Contesta sola las preguntas repetidas (si atienden tal obra social, cuánto sale, a qué hora abren), también fuera de hora, así no llegan el lunes a la mañana con 100 mensajes atrasados.\n\n" +
    "Seguro tiene algún error porque la armé rápido con la info que encontré en internet. Te paso el link por acá y la probás 20 segundos como paciente a ver si le pifié en algo?",
  whatsapp_permiso_profesional:
    "Qué tal! Soy Axel. Te armé gratis una ayudante virtual para el WhatsApp del consultorio, cargada con tus datos.\n\n" +
    "Contesta sola las preguntas repetidas (si atienden tal obra social, cuánto sale, a qué hora abren), también fuera de hora, y te rellena los huecos de turnos que se cancelan sobre la hora.\n\n" +
    "Seguro tiene algún error porque la armé rápido con la info que encontré en internet. Te paso el link por acá y la probás 20 segundos como si fueras un paciente?",
  whatsapp_entrega:
    "Acá tenés: {link}\n\n" +
    "Mandale un audio o escribile haciéndole alguna pregunta difícil como si fueras un paciente real!\n\n" +
    "Si ves que responde bien, reenviale el link a los doctores: además de sacarte preguntas repetidas a vos, a ellos les rellena solos los huecos de turnos que se cancelan sobre la hora. Avisame si le encontraste algún error!",
  whatsapp_entrega_profesional:
    "Acá tenés: {link}\n\n" +
    "Mandale un audio o escribile una pregunta difícil como si fueras un paciente real!\n\n" +
    "Si te gusta cómo responde, en 15 minutos te muestro cómo quedaría con tu agenda. Avisame si le encontrás algún error!",
  whatsapp_hablaste_doctor:
    "No, todavía no! Primero armé la prueba gratis con los datos públicos del consultorio, para que la puedan chusmear ustedes en recepción antes de molestar a {destinatario}. Acá tenés el link: {link}\n\n" +
    "Hacele una pregunta difícil como si fueras un paciente. Si ves que responde bien, ahí sí se la pasás!",
  whatsapp_sin_respuesta:
    "Buenas! Sé que en recepción no paran un segundo, así que te dejo directo acá la prueba que armé para {destinatario} por si querés chusmear en 20 segundos si cargué bien los datos: {link}",
  whatsapp_seguimiento:
    "Buenas! Che, te consulto rápido: pudiste hacerle alguna pregunta difícil al link que te pasé ayer o mostrárselo a los doctores? Avisame si le pifié en alguna obra social así ya lo corrijo!",
  whatsapp_reenviable:
    "Buenas! Para no robarte más tiempo a vos en recepción, te dejo acá abajo un resumen cortito listo por si querés tocar \"Reenviar\" y pasárselo directo al WhatsApp de los doctores así lo evalúan ellos:" +
    MESSAGE_BREAK +
    "Hola Doc! Nos armaron esta prueba gratis cargada con los datos del consultorio: {link} . Es una asistente de IA para el WhatsApp que responde dudas de pacientes y obras sociales 24/7 sin menús robóticos, agenda turnos y rellena sola los huecos de cancelaciones. Probala haciéndole una pregunta como paciente.",
  whatsapp_feedback: "Gracias por contestarme. No te escribo más. Si me decís en una línea por qué no te sirve, me ayudás un montón.",
  whatsapp_feedback_sistema: "Genial, gracias por contarme! No te escribo más. Si me decís en una línea qué sistema usan hoy, me ayudás un montón.",
  whatsapp_feedback_desconfianza:
    "Te entiendo, hacés bien en cuidarte con los links. No te mando nada más por acá. Si en algún momento te da curiosidad, te la muestro en una llamada de 5 minutos, sin tocar nada.",
  instagram:
    "Hola {saludo}! Soy Axel, de Turnia. Armé una demo de Sofi con tu consultorio: contesta el WhatsApp cuando estás atendiendo o fuera de horario y da los turnos sola. Te paso el link para probarla? Es un minuto.",
  llamada:
    "Hola, qué tal? Es el consultorio de {destinatario}? Soy Axel, de Turnia. Le preparé una demo de una asistente que contesta el WhatsApp del consultorio y da turnos cuando nadie puede atender. Me pasás un WhatsApp para mandársela? Si es el de {saludo}, mejor: así la prueba directo.",
};

/**
 * Los de fábrica para las clínicas estéticas (02/12, `PLAN_PROSPECCION.md` → «Lista 5»). Misma secuencia que
 * la de odontólogos, más corta. La demo es **a pedido**: el Paso 2 ofrece armarla con sus tratamientos y
 * precios. `{acceso_demo}` lleva el número, la palabra clave y el enlace a Sofi; sin esa línea, el enlace web.
 */
export const DEFAULT_TEMPLATES_ESTETICA: Templates = {
  // Honesto desde el primer mensaje: quién es, que no es un paciente y una pregunta de una palabra. «¿Hablo
  // con…?» sonaba a paciente (PLAN_PROSPECCION.md → «Cómo mejorar el WhatsApp en frío»).
  whatsapp_abridor:
    "Hola! Soy Axel, de Turnia, no es por un turno 🙂 Una pregunta rápida para {consultorio}: las consultas que entran por whatsapp a la noche o el finde, las contestan al otro día o alguien las mira antes?",
  whatsapp_permiso:
    "Gracias! Armo asistentes que contestan esas consultas en segundos, a cualquier hora, con los tratamientos y precios de la clínica, y dan el turno.\n\n" +
    "Te preparo una demo gratis por whatsapp con los datos de {consultorio} para que la pruebes como paciente?",
  whatsapp_permiso_turno:
    "No, tranqui, no es por un turno! Soy Axel: armo asistentes que contestan el whatsapp de la clínica en segundos, a cualquier hora, con sus tratamientos y precios, y dan el turno.\n\n" +
    "Te preparo una demo gratis por whatsapp con los datos de {consultorio} para que la pruebes como paciente?",
  whatsapp_permiso_profesional:
    "Gracias! Armo asistentes que contestan las consultas del whatsapp en segundos, también de noche y el finde, con tus tratamientos y precios, y dan el turno.\n\n" +
    "Te preparo una demo gratis por whatsapp para que la pruebes como paciente?",
  whatsapp_entrega:
    "Lista! Preparé a Sofi con los datos de {consultorio}.\n{acceso_demo}\n\n" +
    "Podés preguntarle por tratamientos, precios o un turno, y mandarle audios. Los turnos son de prueba.\n\n" +
    "Después contame por este chat qué te pareció 🙂",
  whatsapp_entrega_profesional:
    "Lista! Preparé a Sofi con los datos de tu clínica.\n{acceso_demo}\n\n" +
    "Podés preguntarle por tratamientos, precios o un turno, y mandarle audios. Los turnos son de prueba.\n\n" +
    "Si te sirve, coordinamos 15 minutos y vemos cómo usarla en tu clínica.",
  whatsapp_hablaste_doctor:
    "Todavía no! Preparé esta demo con los datos de {consultorio} para que la vean ustedes primero.\n{acceso_demo}\n\n" +
    "Podés escribirle o mandarle audios. Los turnos son de prueba.\n\n" +
    "Si te gusta, pasásela a quien decide.",
  whatsapp_sin_respuesta: "Hola! Te interesa que te prepare la demo para probarla por whatsapp?",
  whatsapp_seguimiento: "Hola! Pudiste probar a Sofi? Podés escribirle o mandarle un audio. Si respondió algo que no coincide con la clínica, avisame.",
  whatsapp_reenviable:
    "Hola! Te dejo abajo un resumen para reenviarle a quien decide en la clínica:" +
    MESSAGE_BREAK +
    "Hola! Nos prepararon esta demo gratis de Sofi con los datos de {consultorio}.\n{acceso_demo}\n\n" +
    "Contesta consultas por whatsapp sobre tratamientos, precios y turnos. También podés mandarle audios. La agenda es de prueba.",
  whatsapp_feedback: DEFAULT_TEMPLATES.whatsapp_feedback,
  whatsapp_feedback_sistema: DEFAULT_TEMPLATES.whatsapp_feedback_sistema,
  whatsapp_feedback_desconfianza: DEFAULT_TEMPLATES.whatsapp_feedback_desconfianza,
  instagram:
    "Hola! Soy Axel, de Turnia (no es por un turno 🙂). Armo asistentes que contestan el whatsapp de la clínica en segundos, con sus tratamientos y precios, y dan el turno. Te preparo una demo gratis con los datos de {consultorio} para que la pruebes?",
  llamada:
    "Hola, es {consultorio}? Soy Axel, de Turnia. Armo asistentes que contestan el whatsapp de la clínica en segundos, con sus tratamientos y precios. Me pasás el whatsapp de quien decide para mandarle una demo gratis con los datos de su clínica?",
};

/** Los de fábrica del rubro. */
export const defaultTemplates = (vertical: Vertical = "odontologia"): Templates => (vertical === "estetica" ? DEFAULT_TEMPLATES_ESTETICA : DEFAULT_TEMPLATES);

export const TEMPLATE_VARIABLES = [
  ["{del_consultorio}", "«del Consultorio Odontológico Pérez» o «del consultorio de la Dra. Pérez»"],
  ["{destinatario}", "«la Dra. Pérez» o el nombre completo"],
  ["{consultorio}", "nombre del consultorio en la demo"],
  ["{link}", "su demo"],
  ["{acceso_demo}", "número, palabra clave y enlace a Sofi, o enlace web si no está habilitada"],
  ["{saludo}", "nombre de pila"],
  ["{nombre}", "nombre completo"],
  ["{zona}", "ciudad"],
] as const;

/** Las ayudas de estética describen la entrega actual, sin cambiar la secuencia odontológica. */
export function templateLabels(vertical: Vertical): typeof TEMPLATE_LABEL {
  if (vertical !== "estetica") return TEMPLATE_LABEL;
  const labels = Object.fromEntries(Object.entries(TEMPLATE_LABEL).map(([key, value]) => [key, {
    title: value.title.replace(/whatsapp/gi, "whatsapp"),
    hint: value.hint.replace(/whatsapp/gi, "whatsapp"),
  }])) as typeof TEMPLATE_LABEL;
  labels.whatsapp_abridor.hint = "Te presenta, aclara que no sos paciente y pregunta cómo atienden las consultas. Sin enlaces.";
  labels.whatsapp_permiso.hint = "Cuando responden el saludo. Ofrece preparar una demo gratis por whatsapp, sin enviar todavía el acceso.";
  labels.whatsapp_permiso_profesional.hint = "Cuando contesta la persona responsable de la clínica. Le habla directamente, sin pedirle que reenvíe el mensaje.";
  labels.whatsapp_entrega.hint = "Cuando aceptan probarla y ya cargaste sus datos. {acceso_demo} incluye el número de Sofi, la palabra clave y el enlace a su whatsapp. Es el mismo texto de «Copiar invitación».";
  labels.whatsapp_entrega_profesional.hint = "Entrega directa a quien decide. Incluye el acceso a Sofi y ofrece una charla para ver cómo usarla en su clínica.";
  labels.whatsapp_hablaste_doctor.hint = "Contesta «Todavía no» y comparte el acceso a Sofi para que la recepción pueda probarla primero.";
  labels.whatsapp_sin_respuesta.hint = "A las 24 horas sin respuesta, vuelve a preguntar si les interesa la demo. No afirma que ya está preparada ni manda el acceso sin que lo pidan.";
  labels.whatsapp_seguimiento.title = "whatsapp · Seguimiento 2: después de compartir la demo";
  labels.whatsapp_seguimiento.hint = "Al día hábil siguiente de la entrega. Pregunta si probaron a Sofi por texto o audio y pide feedback.";
  labels.whatsapp_reenviable.hint = "Son dos mensajes separados por «---». El segundo incluye todo lo necesario para que otra persona pruebe la misma clínica por whatsapp. Después no se insiste.";
  labels.instagram.hint = "Sin enlaces. Ofrece una demo gratis; si aceptan, se prepara y se comparte el acceso a Sofi.";
  return labels;
}

/** Los mensajes guardados en el panel, completando con los de fábrica los que falten. */
export function mergeTemplates(saved: unknown, vertical: Vertical = "odontologia"): Templates {
  const out = { ...defaultTemplates(vertical) };
  if (saved && typeof saved === "object") {
    for (const key of TEMPLATE_KEYS) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === "string" && value.trim()) out[key] = value;
    }
  }
  return out;
}

export function demoUrl(appUrl: string, code: string): string {
  return `${appUrl.replace(/\/$/, "")}/p/${code}`;
}

/** Forma de un código de demo (`perez-k3m7x`): minúsculas, números y guiones. */
export const DEMO_CODE = /^[a-z0-9][a-z0-9-]{2,39}$/;

/**
 * El código que hay al principio de un link de demo que llegó con algo pegado al final. Pasó en
 * producción: «…/p/perez-k3m7x):» daba «Página no encontrada», porque el enlace se llevó también
 * los signos escritos después. Devuelve null si no hay nada que limpiar o no queda un código.
 */
export function cleanDemoCode(raw: string): string | null {
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    /* Un % suelto: se limpia tal cual llegó. */
  }
  const code = (/^[a-z0-9][a-z0-9-]*/i.exec(text.trim())?.[0] ?? "").toLowerCase().replace(/-+$/, "");
  return code !== raw && DEMO_CODE.test(code) ? code : null;
}

/** «la Dra. Moreta» o «el Dr. Secreti» si sabemos cómo se presenta; si no, su nombre completo. */
export function recipientLabel(person: Pick<OutreachPerson, "name" | "title">): string {
  const surname = person.name.split(/\s+/).filter((w) => !/^[A-ZÁÉÍÓÚÑ]\.$/.test(w)).slice(-1)[0] ?? person.name;
  if (person.title === "Dra.") return `la Dra. ${surname}`;
  if (person.title === "Dr.") return `el Dr. ${surname}`;
  return person.name;
}

/** «el Dr. Emiliano Capris», «la Dra. Myriam Moreta» o, sin trato, el nombre solo. */
export function withArticle(title: string, name: string): string {
  return title === "Dra." ? `la Dra. ${name}` : title === "Dr." ? `el Dr. ${name}` : name;
}

/** «del Consultorio Odontológico Capris», «de la Clínica Dental Sur», «de ACHE Odontología». */
export function ofBusiness(name: string): string {
  if (/^(consultorio|centro|estudio|instituto)\b/i.test(name)) return `del ${name}`;
  if (/^(cl[ií]nica|unidad)\b/i.test(name)) return `de la ${name}`;
  return `de ${name}`;
}

/** Un nombre que ya es el de un consultorio («Consultorios Dentales», «Dental Studio»), no el de una persona. */
const BUSINESS_WORDS = /\b(consultorios?|cl[ií]nicas?|centro|odontolog[ií]a|dental|dentales|estudio|instituto|sonrisas?)\b/i;

/**
 * Cómo se nombra el consultorio en «la recepción …»: «del Consultorio Odontológico Moreta», «de AB
 * Consultorios» o, sin el nombre del consultorio, «del consultorio de la Dra. Moreta». Del nombre del
 * consultorio queda lo que va antes de « | » o « - » (en Google Maps suelen sumar la especialidad).
 */
export function ofPractice(person: Pick<OutreachPerson, "name" | "title" | "business_name">): string {
  const business = (person.business_name || "").split(/\s+[|–-]\s+/)[0].trim();
  if (business) return ofBusiness(business);
  if (!person.title && BUSINESS_WORDS.test(person.name)) return ofBusiness(person.name);
  return `del consultorio de ${recipientLabel(person)}`;
}

/** El nombre del consultorio o la clínica sin lo que Google Maps suma después de « | » o « - ». */
export const shortBusiness = (name: string | null | undefined) => (name || "").split(/\s+[|–-]\s+/)[0].trim();

export type DemoTemplateAccess = { keyword: string; phone: string; link: string };

export function renderTemplate(template: string, person: OutreachPerson, link: string, demo?: DemoTemplateAccess | null): string {
  const whatsapp = person.vertical === "estetica" ? demo : null;
  const values: Record<string, string> = {
    saludo: person.greeting || person.name.split(/\s+/)[0] || "",
    nombre: person.name,
    destinatario: recipientLabel(person),
    // En estética, el nombre de la clínica sin lo que suma Google Maps («Alma Estética | Botox · Láser» → «Alma Estética»).
    consultorio: person.vertical === "estetica" ? shortBusiness(person.business_name) || person.name : person.business_name || `el consultorio de ${person.name}`,
    del_consultorio: ofPractice(person),
    link: whatsapp?.link ?? link,
    acceso_demo: whatsapp
      ? `Escribile a Sofi al ${displayOutreachPhone(`+${whatsapp.phone.replace(/\D/g, "")}`)} y mandale ${whatsapp.keyword}.\n${whatsapp.link}\nTocá enviar para arrancar.`
      : `Probala acá: ${link}`,
    zona: person.zone,
  };
  return template
    .replace(/\{(saludo|nombre|destinatario|consultorio|del_consultorio|link|acceso_demo|zona)\}/g, (_, key: string) => values[key])
    // «a el Dr. Arias» → «al Dr. Arias»; «de el Dr.» → «del Dr.».
    .replace(/\b([Aa]|[Dd]e) el Dr\./g, "$1l Dr.");
}

/** Lo que se sabe para elegir el próximo mensaje de WhatsApp. */
export type SequenceFacts = Pick<OutreachPerson, "vertical" | "touches" | "greeted_at" | "permission_at" | "permission_reminded_at" | "last_reply_at">;

/** Respondió después del Paso 2 (lo que decide entre el Paso 3 y el Seguimiento 1). */
export const repliedToPermission = (p: SequenceFacts) => {
  const since = p.vertical === "estetica" && p.permission_reminded_at ? p.permission_reminded_at : p.permission_at;
  return Boolean(since && p.last_reply_at && Date.parse(p.last_reply_at) > Date.parse(since));
};

/** El Seguimiento 1 espera 24 horas desde el Paso 2. */
export const PERMISSION_WAIT_HOURS = 24;

/**
 * Qué mensaje de WhatsApp toca, siempre a la recepción: el Paso 1 (sin link), el 2 (pide permiso,
 * sin link), el 3 si respondió el 2 o el Seguimiento 1 si no, y los Seguimientos 2 y 3. `null`
 * cuando ya se le escribió tres veces.
 */
export function whatsappTemplateKey(person: SequenceFacts): TemplateKey | null {
  if (person.touches >= MAX_TOUCHES) return null;
  if (person.touches === 0 && !person.greeted_at) return "whatsapp_abridor";
  if (person.touches === 0 && !person.permission_at) return "whatsapp_permiso";
  if (person.touches === 0 && person.vertical === "estetica" && person.permission_reminded_at && !repliedToPermission(person)) return null;
  if (person.touches === 0) return repliedToPermission(person) ? "whatsapp_entrega" : "whatsapp_sin_respuesta";
  return person.touches === 1 ? "whatsapp_seguimiento" : "whatsapp_reenviable";
}

/** Los mensajes que no cuentan como uno de los tres (el Paso 1 y el Paso 2), con el detalle que dejan en la historia. */
export const NON_TOUCH_DETAIL = { whatsapp_abridor: "saludo", whatsapp_permiso: "permiso", whatsapp_permiso_turno: "permiso", whatsapp_permiso_profesional: "permiso" } as const;

/** Links de WhatsApp: wa.me (celular) y WhatsApp Web (computadora). */
export function whatsappLinks(phone: string, text: string): { web: string; app: string } {
  const digits = phone.replace(/\D/g, "");
  const encoded = encodeURIComponent(text);
  return { web: `https://web.whatsapp.com/send?phone=${digits}&text=${encoded}`, app: `https://wa.me/${digits}?text=${encoded}` };
}

/** «@dra.perez», «instagram.com/dra.perez/» o el link completo → «dra.perez». */
export function normalizeInstagram(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const fromUrl = /instagram\.com\/([^/?#\s]+)/i.exec(trimmed)?.[1];
  const handle = (fromUrl ?? trimmed).replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(handle) && !["p", "reel", "explore", "stories"].includes(handle) ? handle : null;
}

/**
 * Teléfono argentino para la ficha: +54 9 y área y número para celular (de la persona o del
 * consultorio), +54 y área y número para fijo. Acepta lo que se pega de una web (0223 15 412-3456,
 * 223 4123456, +54 9 223…).
 */
export function outreachPhone(raw: string | null | undefined, kind: PhoneKind | null = null): { phone: string; kind: PhoneKind } | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  let mobile: boolean | null = kind ? kind !== "fijo" : null;
  if (digits.startsWith("54")) {
    digits = digits.slice(2);
    if (digits.startsWith("9")) {
      digits = digits.slice(1);
      mobile = true;
    }
  } else if (digits.startsWith("0")) digits = digits.slice(1);
  // El 15 va después del área (2 a 4 dígitos) y marca un celular.
  for (const areaLength of [2, 3, 4]) {
    if (digits.length === 12 && digits.slice(areaLength, areaLength + 2) === "15") {
      digits = digits.slice(0, areaLength) + digits.slice(areaLength + 2);
      mobile = true;
      break;
    }
  }
  if (digits.length !== 10) return null;
  const isMobile = mobile ?? false;
  return { phone: `+54${isMobile ? "9" : ""}${digits}`, kind: isMobile ? (kind === "consultorio" ? "consultorio" : "movil") : "fijo" };
}

// Áreas de tres dígitos (Mar del Plata es 223); el resto del interior usa cuatro (Miramar, 2291).
const AREAS_3 = new Set("220 221 223 230 236 237 249 260 261 263 264 266 280 291 294 297 298 299 336 341 342 343 345 348 351 353 358 362 364 370 376 379 380 381 383 385 387 388".split(" "));

export function displayOutreachPhone(phone: string | null): string {
  if (!phone) return "—";
  const m = /^\+54(9?)(\d{10})$/.exec(phone);
  if (!m) return phone;
  const n = m[2];
  const area = n.startsWith("11") ? 2 : AREAS_3.has(n.slice(0, 3)) ? 3 : 4;
  const rest = n.slice(area);
  return `+54 ${m[1] ? "9 " : ""}${n.slice(0, area)} ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
}

/** Suma días hábiles (lunes a viernes) a una fecha aaaa-mm-dd. */
export function addBusinessDays(key: string, days: number): string {
  let out = key;
  let left = days;
  while (left > 0) {
    out = addDaysKey(out, 1);
    const weekday = weekdayOfKey(out);
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return out;
}

/**
 * Cuándo toca el próximo mensaje después del toque número `touches` (1, 2 o 3): el Seguimiento 2 al
 * día hábil siguiente del link y el 3 dos días hábiles después (48-72 h).
 */
export function nextFollowUp(today: string, touches: number): string | null {
  if (touches >= MAX_TOUCHES) return null;
  return addBusinessDays(today, touches === 1 ? 1 : 2);
}

/** El lunes de la semana de una fecha aaaa-mm-dd. */
export function weekStart(key: string): string {
  const weekday = weekdayOfKey(key);
  return addDaysKey(key, weekday === 0 ? -6 : 1 - weekday);
}

export function googleSearchUrl(person: Pick<OutreachPerson, "name" | "zone" | "vertical">, instagram = false): string {
  const rubro = person.vertical === "estetica" ? "estética" : "odontología";
  const query = instagram ? `site:instagram.com ${person.name} ${rubro} ${person.zone}` : `"${person.name}" ${rubro} ${person.zone}`;
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}
