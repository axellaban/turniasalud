import { describe, expect, it } from "vitest";
import { bookingStateLabel, noticeKindLabel, noticeStatusLabel, smileNoteLabel } from "./notice-status";

describe("estado del turno pedido por Sofi", () => {
  it("un pedido que espera a Smile Connect dice que la confirmación llega por WhatsApp", () => {
    const s = bookingStateLabel({ status: "pendiente", smile_sync: "pendiente", smile_deferred: true });
    expect(s.label).toBe("Esperando a Smile Connect");
    expect(s.detail).toMatch(/confirmación por WhatsApp/);
  });
  it("muestra el último error de Smile Connect si lo hubo", () => {
    expect(bookingStateLabel({ status: "pendiente", smile_sync: "pendiente", smile_deferred: true, smile_error: "Límite diario" }).detail)
      .toMatch(/Último intento: Límite diario/);
  });
  it("confirmado y para revisar", () => {
    expect(bookingStateLabel({ status: "confirmado", smile_sync: "ok" }).label).toBe("Confirmado");
    const review = bookingStateLabel({ status: "pendiente", smile_sync: "revisar", smile_error: "No apareció en la agenda" });
    expect(review.tone).toBe("red");
    expect(review.detail).toMatch(/No está confirmado/);
  });
});

describe("estado de un aviso", () => {
  it("cada estado dice si salió o no", () => {
    expect(noticeStatusLabel("enviado").label).toBe("Enviado");
    expect(noticeStatusLabel("pendiente").label).toBe("Por salir");
    expect(noticeStatusLabel("vencido").label).toBe("No salió");
    expect(noticeStatusLabel("en_chat").label).toMatch(/chat/);
    expect(noticeKindLabel("smile_confirmado")).toBe("Confirmación del turno");
  });
});

describe("nota del turno en Smile Connect", () => {
  it("dice por qué la nota no está", () => {
    expect(smileNoteLabel({ smile_sync: "pendiente" }, true)).toBeNull();
    expect(smileNoteLabel({ smile_sync: "ok" }, false)?.label).toMatch(/no está aceptando notas/);
    expect(smileNoteLabel({ smile_sync: "ok", smile_booking_notes_pending: true, smile_booking_notes_attempts: 2 }, true)?.label).toMatch(/2 de 5/);
    expect(smileNoteLabel({ smile_sync: "ok", smile_booking_notes_pending: true, smile_booking_notes_attempts: 5, smile_booking_notes_error: "500" }, true)?.tone).toBe("red");
    expect(smileNoteLabel({ smile_sync: "ok" }, true)?.label).toBe("Nota enviada a Smile Connect.");
  });
});
