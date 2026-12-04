// Tratamientos de una clínica estética (02/12/2026, la prospección de clínicas estéticas): arman los
// turnos de su demo (/p/<código>), el ejemplo de su página y la vista previa de WhatsApp. Es el par de
// dental-services.ts. Puro: lo usan la demo (servidor), la página pública y los tests.

export type AestheticService = {
  key:
    | "toxina"
    | "hialuronico"
    | "bioestimuladores"
    | "hilos"
    | "mesoterapia"
    | "laser"
    | "facial"
    | "corporal"
    | "prp"
    | "dermatologia";
  /** Cómo se dice en una frase: «toxina botulínica», «depilación láser». */
  label: string;
  /** El turno que suma a la demo. */
  turno: string;
  duracion_min: number;
  re: RegExp;
};

// En orden de cuánto se consultan por WhatsApp desde un anuncio: el primero que aparece es el del ejemplo.
export const AESTHETIC_SERVICES: AestheticService[] = [
  { key: "toxina", label: "toxina botulínica", turno: "Aplicación de toxina botulínica", duracion_min: 30, re: /botox|botul[ií]nic|toxina|\btox\b/i },
  { key: "hialuronico", label: "ácido hialurónico", turno: "Relleno con ácido hialurónico", duracion_min: 45, re: /hialur[oó]nic|relleno|filler|labios|armonizaci|ojeras|p[oó]mulo|rinomodel|mandibul|ment[oó]n/i },
  { key: "bioestimuladores", label: "bioestimuladores", turno: "Bioestimuladores de colágeno", duracion_min: 45, re: /bioestimul|sculptra|radiesse|col[aá]geno|harmonyca|infini/i },
  { key: "hilos", label: "hilos tensores", turno: "Hilos tensores", duracion_min: 60, re: /hilos/i },
  { key: "mesoterapia", label: "mesoterapia", turno: "Mesoterapia y skinboosters", duracion_min: 40, re: /mesoterap|skinbooster|profhilo/i },
  { key: "laser", label: "depilación láser", turno: "Sesión de depilación láser", duracion_min: 30, re: /l[aá]ser|depilaci/i },
  { key: "facial", label: "tratamientos faciales", turno: "Limpieza facial profunda", duracion_min: 60, re: /facial|peeling|hydra|dermapen|microneedl|cosmiatr|cosmetolog|limpieza/i },
  { key: "corporal", label: "tratamientos corporales", turno: "Tratamiento corporal (evaluación)", duracion_min: 45, re: /corporal|criolip|celulitis|radiofrecuencia|hifu|lipo|drenaje|modelad/i },
  { key: "prp", label: "plasma rico en plaquetas", turno: "Plasma rico en plaquetas", duracion_min: 45, re: /plasma|prp|capilar/i },
  { key: "dermatologia", label: "dermatología", turno: "Consulta dermatológica", duracion_min: 30, re: /dermatol/i },
];

/** Los tratamientos que se reconocen en el texto, sin repetir y en el orden de arriba. */
export function aestheticServices(text: string | null | undefined): AestheticService[] {
  if (!text) return [];
  return AESTHETIC_SERVICES.filter((s) => s.re.test(text));
}

/** Sin tratamientos reconocidos, la demo ofrece los que más se piden. */
export const DEFAULT_AESTHETIC_KEYS: AestheticService["key"][] = ["toxina", "hialuronico", "facial", "laser"];

/** Los tratamientos de la demo: los suyos o, si no se sabe, los más pedidos. */
export function aestheticDemoServices(text: string | null | undefined): AestheticService[] {
  const own = aestheticServices(text);
  return own.length ? own : AESTHETIC_SERVICES.filter((s) => DEFAULT_AESTHETIC_KEYS.includes(s.key));
}

/** «toxina botulínica, ácido hialurónico y depilación láser». */
export function aestheticPhrase(services: AestheticService[]): string {
  const labels = services.map((s) => s.label);
  return labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} y ${labels.at(-1)}`;
}

/**
 * La conversación de ejemplo de su página y de la vista previa de WhatsApp: una paciente que llega de un
 * anuncio y pregunta por su tratamiento principal. Sin precios ni promesas: la demo no los inventa. Los horarios
 * son de tarde: muchas clínicas estéticas abren después del mediodía.
 */
export function aestheticExample(services: AestheticService[], professional: string, short = false): { paciente: string; agente: string } {
  const with_ = professional ? ` con ${professional}` : "";
  switch (services[0]?.key) {
    case "toxina":
      return { paciente: "Hola! Vi el anuncio del botox, ¿cuánto sale y tienen turno?", agente: `¡Hola! Sí: tengo el martes a las 17${with_} para la evaluación y la aplicación. ¿Te lo reservo?` };
    case "hialuronico":
      return { paciente: "Hola! Quería info del relleno de labios, ¿tienen turno esta semana?", agente: `¡Hola! Sí: el jueves a las 18${with_}. Primero se evalúa tu caso. ¿Te lo reservo?` };
    case "laser":
      return { paciente: "Hola! ¿Cuánto sale la depilación láser de piernas?", agente: `¡Hola! Depende de la zona: en la primera sesión te evalúan. Tengo el miércoles a las 16. ¿Te lo reservo?` };
    case "corporal":
      return { paciente: "Hola! Vi el anuncio de tratamientos corporales, ¿cómo es?", agente: `¡Hola! Empezamos con una evaluación${with_}: tengo el miércoles a las 18. ¿Te la reservo?` };
    default:
      return {
        paciente: "Hola! Quería hacerme una limpieza facial, ¿tienen turno?",
        agente: short ? `¡Hola! Sí: el martes a las 17${with_}. ¿Te lo reservo?` : `¡Hola! Soy Sofi. Tengo el martes a las 17 o el jueves a las 18${with_}. ¿Cuál te queda mejor?`,
      };
  }
}

/** Lo que se le sugiere escribirle a Sofi en su demo: lo que preguntan las pacientes de un anuncio. */
export function aestheticChatSuggestions(treatment: string): string[] {
  return [treatment, "¿Duele? ¿Cuánto dura el efecto?", "¿Tienen turno esta semana a la tarde?"];
}
