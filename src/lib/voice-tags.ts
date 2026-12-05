// Marcas de expresión de la voz de ElevenLabs. Con el modelo eleven_v4_turbo (src/lib/agent/setup.ts) el modo
// expresivo viene prendido y el LLM puede escribir marcas como [slow], [laughs] o [sighs]: la voz las interpreta
// (no las lee), pero quedan en el texto de la respuesta. Mejora del laboratorio 37308c06: en el registro de las
// llamadas se leían «[slow] Sí, le decía…» o «Carlos, [slow] hasta el siete…», que suenan a etiqueta del sistema.
// Se sacan de lo que se guarda y de lo que se manda por WhatsApp (ahí no hay voz que las interprete: una nota de
// voz se arma con otro modelo, que sí las leería).

/** Una o varias marcas seguidas entre corchetes: solo letras, espacios, comas y guiones (no un link de Markdown). */
const TAGS = /(?:[ \t]*\[\p{L}[\p{L} ,'-]{0,40}\](?!\())+[ \t]*/gu;

/** El texto sin las marcas de expresión de la voz. Puro. */
export function withoutVoiceTags(text: string): string {
  if (!/\[\p{L}/u.test(text)) return text;
  return text.replace(TAGS, (match: string, offset: number, whole: string) => {
    const before = whole[offset - 1];
    const after = whole[offset + match.length];
    // Al principio o al final de una línea, o pegada a un signo: sin espacio. Entre palabras: uno.
    if (before === undefined || before === "\n" || after === undefined || after === "\n" || /[,.;:!?…)]/.test(after)) return "";
    return " ";
  });
}
