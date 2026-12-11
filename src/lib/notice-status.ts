// Cómo se muestra en el panel lo que pasó con un turno pedido por Sofi y con los avisos que salen
// después por WhatsApp (clinic_notices). La confirmación de un turno que espera a Smile Connect no
// la escribe Sofi en el chat: la manda Turnia aparte, así que la transcripción no la muestra.

type Tone = "gray" | "green" | "yellow" | "red" | "blue";

export const PATIENT_NOTICE_KINDS = ["smile_paciente", "smile_confirmado", "smile_cancelado"] as const;

export type BookingState = {
  status: string;
  smile_sync: string | null;
  smile_deferred?: boolean | null;
  smile_error?: string | null;
};

/** El estado del turno en la agenda y en Smile Connect, en palabras del consultorio. */
export function bookingStateLabel(a: BookingState): { label: string; tone: Tone; detail: string | null } {
  if (a.status === "cancelado") return { label: "Cancelado", tone: "gray", detail: null };
  if (a.smile_sync === "revisar") {
    return {
      label: "Lo revisa recepción",
      tone: "red",
      detail: `Smile Connect no lo pudo confirmar${a.smile_error ? `: ${a.smile_error}` : ""}. No está confirmado.`,
    };
  }
  if (a.status === "confirmado") return { label: "Confirmado", tone: "green", detail: null };
  if (a.smile_sync === "pendiente" || a.smile_deferred) {
    return {
      label: "Esperando a Smile Connect",
      tone: "yellow",
      detail: `Todavía no está en Smile Connect. Turnia lo prueba cada 10 minutos y, cuando queda, le manda la confirmación por WhatsApp.${a.smile_error ? ` Último intento: ${a.smile_error}` : ""}`,
    };
  }
  return { label: "Pendiente", tone: "yellow", detail: null };
}

const KIND_LABEL: Record<string, string> = {
  smile_confirmado: "Confirmación del turno",
  smile_paciente: "Aviso sobre el pedido",
  smile_cancelado: "Cancelación del turno",
};

export const noticeKindLabel = (kind: string) => KIND_LABEL[kind] ?? "Aviso";

/** Si el aviso salió, va a salir o no va a salir. */
export function noticeStatusLabel(status: string): { label: string; tone: Tone; detail: string } {
  switch (status) {
    case "enviado":
      return { label: "Enviado", tone: "green", detail: "Salió por el WhatsApp del consultorio." };
    case "en_chat":
      return { label: "Lo dijo Sofi en el chat", tone: "green", detail: "El paciente volvió a escribir y Sofi le contó el resultado en la charla: el aviso no hacía falta." };
    case "pendiente":
      return { label: "Por salir", tone: "yellow", detail: "Sale en la próxima vuelta (cada 10 minutos)." };
    case "enviando":
      return { label: "Saliendo", tone: "yellow", detail: "Se está mandando." };
    case "error":
      return { label: "No salió, se reintenta", tone: "red", detail: "Falló el envío; se vuelve a probar en la próxima vuelta." };
    case "vencido":
      return { label: "No salió", tone: "red", detail: "No se mandó. Si quedó una tarea «Verificar entrega del aviso del turno», revisá el chat antes de reenviarlo." };
    default:
      return { label: status, tone: "gray", detail: "" };
  }
}

export type SmileNoteState = {
  smile_sync: string | null;
  smile_booking_notes_pending?: boolean | null;
  smile_booking_notes_attempts?: number | null;
  smile_booking_notes_error?: string | null;
};

/**
 * Si la nota del turno (prestación, obra social, motivo, ficha) llegó a Smile Connect. Solo para los
 * turnos ya escritos en Smile Connect. `supportsNotes` es lo que la API aceptaba en la última revisión.
 */
export function smileNoteLabel(a: SmileNoteState, supportsNotes: boolean | null): { label: string; tone: Tone } | null {
  if (a.smile_sync !== "ok" || supportsNotes === null) return null;
  if (a.smile_booking_notes_pending) {
    const tries = a.smile_booking_notes_attempts ?? 0;
    return tries >= 5
      ? { label: `La nota no entró en Smile Connect después de 5 intentos${a.smile_booking_notes_error ? ` (${a.smile_booking_notes_error})` : ""}. El motivo está en Turnia.`, tone: "red" }
      : { label: `La nota no entró al crear el turno en Smile Connect; se reintenta sola (${tries} de 5).`, tone: "yellow" };
  }
  if (!supportsNotes) {
    return { label: "La API de Smile Connect no está aceptando notas: el motivo y la obra social quedan solo en Turnia.", tone: "yellow" };
  }
  return { label: "Nota enviada a Smile Connect.", tone: "gray" };
}
