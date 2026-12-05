import { describe, expect, it } from "vitest";
import { withoutVoiceTags } from "./voice-tags";

describe("marcas de expresión de la voz (mejora 37308c06)", () => {
  it("saca las marcas de las llamadas reales sin dejar espacios de más", () => {
    expect(withoutVoiceTags("[slow] Sí, le decía que le dejé el pedido al equipo")).toBe("Sí, le decía que le dejé el pedido al equipo");
    expect(withoutVoiceTags("Carlos, [slow] hasta el siete de diciembre no hay lugar")).toBe("Carlos, hasta el siete de diciembre no hay lugar");
  });

  it("saca varias seguidas, al final, antes de un signo y en otra línea", () => {
    expect(withoutVoiceTags("[sighs] [slow] Bueno, lo vemos")).toBe("Bueno, lo vemos");
    expect(withoutVoiceTags("Perfecto, quedó agendado [laughs]")).toBe("Perfecto, quedó agendado");
    expect(withoutVoiceTags("Qué bueno [laughs]. Te espero el lunes")).toBe("Qué bueno. Te espero el lunes");
    expect(withoutVoiceTags("Listo.\n[whispers] Te paso la dirección")).toBe("Listo.\nTe paso la dirección");
    expect(withoutVoiceTags("Te escucho [low, gravelly voice] tranquila")).toBe("Te escucho tranquila");
  });

  it("la transcripción guardada de una llamada no las trae; lo que dijo el paciente queda igual", async () => {
    const { callTranscript } = await import("./conversations");
    expect(callTranscript({ transcript: [
      { role: "agent", message: "Carlos, [slow] hasta el siete de diciembre no hay lugar", time_in_call_secs: 12 },
      { role: "user", message: "[ruido] ¿y antes?", time_in_call_secs: 15 },
      { role: "agent", message: null, time_in_call_secs: 16 },
    ] })).toEqual([
      { role: "agent", message: "Carlos, hasta el siete de diciembre no hay lugar", time_in_call_secs: 12 },
      { role: "user", message: "[ruido] ¿y antes?", time_in_call_secs: 15 },
      { role: "agent", message: null, time_in_call_secs: 16 },
    ]);
  });

  it("la revisión de charlas reales del laboratorio no las ve (ni desde ElevenLabs ni desde lo guardado)", async () => {
    const { normalizeTranscript, storedTranscript } = await import("./lab/transcript");
    const raw = [{ role: "agent", message: "[slow] Sí, le decía que le dejé el pedido al equipo" }, { role: "user", message: "Gracias" }];
    expect(normalizeTranscript(raw).map((l) => l.text)).toEqual(["Sí, le decía que le dejé el pedido al equipo", "Gracias"]);
    expect(storedTranscript(raw).map((l) => l.text)).toEqual(["Sí, le decía que le dejé el pedido al equipo", "Gracias"]);
  });

  it("por WhatsApp no llegan (ni a la nota de voz, que sale del mismo texto)", async () => {
    const { toWhatsAppText } = await import("./whatsapp-style");
    expect(toWhatsAppText("[slow] Sí, te dejé el pedido. Mirá la [ficha](https://turniasalud.app/f/x)")).toBe(
      "Sí, te dejé el pedido. Mirá la ficha: https://turniasalud.app/f/x");
  });

  it("no toca links de Markdown, números ni texto sin marcas", () => {
    const link = "Completá la [ficha de salud](https://turniasalud.app/f/abc) antes del turno";
    expect(withoutVoiceTags(link)).toBe(link);
    expect(withoutVoiceTags("Opción [1] o [2]")).toBe("Opción [1] o [2]");
    expect(withoutVoiceTags("El lunes 7 a las 10:30 con el Dr. Mininni")).toBe("El lunes 7 a las 10:30 con el Dr. Mininni");
  });
});
