import { smileBirthDay, smileEmail, smileIdNumber, smilePhone, smileSex, smileText, splitName, type ScPatient, type ScSex } from "./smile-connect-api";
import { smileCoverage } from "./smile-connect-note";

// Qué se manda a Smile Connect cuando cambian en Turnia los datos de un paciente que ya está allá
// (PATCH /patients/{id}, permiso patients:update, desde diciembre de 2026). Smile Connect es la fuente
// de la verdad del consultorio, así que se manda solo lo que cambió en Turnia y nunca se pisa algo
// que recepción corrigió allá:
// - nombre, DNI, nacimiento y sexo: solo si allá están vacíos (el nombre, si es el provisorio
//   «Paciente / Sin apellido» que pone Turnia cuando no lo sabe);
// - mail, celular, domicilio y obra social con plan y afiliado: si allá están vacíos o siguen como la
//   última vez que Turnia los leyó. Si recepción los cambió desde entonces, gana Smile Connect;
// - nunca se borra un dato, salvo el plan y el afiliado de la obra social anterior cuando cambió.

/** Los datos de la ficha que se agregaron en noviembre de 2026: se comparan solo si Smile Connect los manda. */
export const FICHA_FIELDS = ["birth_day", "sex", "address", "medical_insurance_name", "medical_insurance_plan", "medical_insurance_number"] as const;
export type FichaField = (typeof FICHA_FIELDS)[number];
/** Cómo estaba la ficha en Smile Connect la última vez que se leyó (patient_external_ids.smile_data). */
export type SmileSeen = { name: string; surname: string; id_number: string | null; email: string | null; phone: string | null } & Partial<Record<FichaField, string | null>>;

export function smileSeenOf(p: ScPatient): SmileSeen {
  const seen: SmileSeen = {
    name: p.name?.trim() ?? "",
    surname: p.surname?.trim() ?? "",
    id_number: p.id_number?.trim() || null,
    email: p.email?.trim().toLowerCase() || null,
    phone: [p.phone_country_code, p.phone_number].map((x) => x?.trim() ?? "").join(" ").trim() || null,
  };
  for (const f of FICHA_FIELDS) if (f in p) seen[f] = (p[f] as string | null | undefined)?.trim() || null;
  return seen;
}

/** Los datos de la ficha de Turnia que se pueden pasar a Smile Connect (lo que marca el trigger de patients). */
export const SMILE_PUSH_FIELDS = ["full_name", "dni", "email", "phone", "birth_date", "sex", "address", "coverage", "coverage_plan", "member_number"] as const;
export type SmilePushField = (typeof SMILE_PUSH_FIELDS)[number];
export type TurniaPatientData = Record<SmilePushField, string | null>;

export type ScPatientUpdate = {
  name?: string;
  surname?: string;
  id_number?: string;
  email?: string;
  phone_country_code?: string;
  phone_number?: string;
  birth_day?: string;
  sex?: ScSex;
  address?: string;
  medical_insurance_name?: string;
  medical_insurance_plan?: string | null;
  medical_insurance_number?: string | null;
};

export type SmilePatientPatch = {
  body: ScPatientUpdate;
  /** Cómo estaba allá lo que se cambia, para deshacerlo a mano. */
  before: Record<string, unknown>;
  /** Lo que cambió en Turnia pero no se manda, y por qué. */
  skipped: Array<{ campo: string; motivo: string }>;
};

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const fold = (v: unknown) => clean(v).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const digits = (v: unknown) => clean(v).replace(/\D/g, "");
const PLACEHOLDER_NAME = "paciente";
const PLACEHOLDER_SURNAME = "sin apellido";

export function smilePatientPatch(p: TurniaPatientData, fields: readonly string[], current: ScPatient, seen: SmileSeen | null): SmilePatientPatch {
  const body: ScPatientUpdate = {};
  const skipped: SmilePatientPatch["skipped"] = [];
  const now = smileSeenOf(current);
  const changed = new Set(fields);
  /** ¿Sigue allá como Turnia lo leyó la última vez? (Si no, lo cambió recepción y gana Smile Connect.) */
  const asSeen = (key: keyof SmileSeen) => seen != null && key in seen && key in now && (seen[key] ?? null) === (now[key] ?? null);
  const empty = (key: keyof ScPatient) => current[key] !== undefined && !clean(current[key]);
  const unknown = (key: keyof ScPatient) => current[key] === undefined;

  if (changed.has("full_name") && clean(p.full_name)) {
    const split = splitName(p.full_name);
    const placeholder = fold(current.name) === PLACEHOLDER_NAME || fold(current.surname) === PLACEHOLDER_SURNAME;
    if (fold(`${current.name} ${current.surname}`) !== fold(`${split.name} ${split.surname}`)) {
      if (placeholder) Object.assign(body, split);
      else skipped.push({ campo: "nombre", motivo: "El nombre lo corrige recepción en Smile Connect." });
    }
  }

  // Identidad: solo se completa lo que falta.
  const fillOnly = (campo: string, field: SmilePushField, key: "id_number" | "birth_day" | "sex", value: string | undefined) => {
    if (!changed.has(field) || !value || fold(current[key]) === fold(value)) return;
    if (unknown(key)) skipped.push({ campo, motivo: "Smile Connect no devolvió ese dato para compararlo." });
    else if (empty(key)) (body as Record<string, string>)[key] = value;
    else skipped.push({ campo, motivo: `Smile Connect tiene otro ${campo} cargado: lo corrige recepción.` });
  };
  fillOnly("DNI", "dni", "id_number", smileIdNumber(p.dni));
  fillOnly("nacimiento", "birth_date", "birth_day", smileBirthDay(p.birth_date));
  fillOnly("sexo", "sex", "sex", smileSex(p.sex));

  // Contacto: se actualiza si allá está vacío o sigue como Turnia lo leyó.
  const email = smileEmail(p.email);
  if (changed.has("email") && email && fold(current.email) !== fold(email)) {
    if (empty("email") || asSeen("email")) body.email = email;
    else skipped.push({ campo: "mail", motivo: "Recepción lo cambió en Smile Connect." });
  }
  const phone = smilePhone(p.phone);
  if (changed.has("phone") && phone && !digits(current.phone_number).endsWith(phone.phone_number)) {
    if (!digits(current.phone_number) || asSeen("phone")) Object.assign(body, phone);
    else skipped.push({ campo: "celular", motivo: "Recepción lo cambió en Smile Connect." });
  }
  const address = smileText(p.address, 200);
  if (changed.has("address") && address && fold(current.address) !== fold(address)) {
    if (unknown("address")) skipped.push({ campo: "domicilio", motivo: "Smile Connect no devolvió ese dato para compararlo." });
    else if (empty("address") || asSeen("address")) body.address = address;
    else skipped.push({ campo: "domicilio", motivo: "Recepción lo cambió en Smile Connect." });
  }

  // Obra social, plan y afiliado.
  const coverage = smileCoverage(null, p);
  if ((changed.has("coverage") || changed.has("coverage_plan") || changed.has("member_number")) && coverage) {
    const name = smileText(coverage.name, 200)!;
    const plan = smileText(coverage.plan, 200) ?? null;
    const member = smileText(coverage.member, 100) ?? null;
    if (unknown("medical_insurance_name")) {
      skipped.push({ campo: "obra social", motivo: "Smile Connect no devolvió ese dato para compararlo." });
    } else if (fold(current.medical_insurance_name) !== fold(name)) {
      if (!changed.has("coverage")) {
        // Cambió el plan o el afiliado de una obra social que no es la de Smile Connect: serían de otra.
        skipped.push({ campo: "obra social", motivo: "En Smile Connect figura otra obra social: lo corrige recepción." });
      } else if (empty("medical_insurance_name") || asSeen("medical_insurance_name")) {
        // Otra obra social: el plan y el afiliado de la anterior ya no valen.
        Object.assign(body, { medical_insurance_name: name, medical_insurance_plan: plan, medical_insurance_number: member });
      } else {
        skipped.push({ campo: "obra social", motivo: "Recepción la cambió en Smile Connect." });
      }
    } else {
      const sub = (campo: string, key: "medical_insurance_plan" | "medical_insurance_number", value: string | null) => {
        if (!value || fold(current[key]) === fold(value)) return;
        if (empty(key) || asSeen(key)) body[key] = value;
        else skipped.push({ campo, motivo: "Recepción lo cambió en Smile Connect." });
      };
      sub("plan", "medical_insurance_plan", plan);
      sub("afiliado", "medical_insurance_number", member);
    }
  }

  const before: Record<string, unknown> = {};
  for (const key of Object.keys(body)) before[key] = (current as Record<string, unknown>)[key] ?? null;
  return { body, before, skipped };
}
