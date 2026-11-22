/**
 * The on-device detection prompt, its JSON schema, and a strict parser for the reply. Kept free of any SDK so
 * it can be unit-tested and evaluated without a browser.
 */
import { isPhiType, PHI_TYPES, type ModelFinding, type PhiType } from "./types";

export const DETECTION_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          type: { type: "string", enum: [...PHI_TYPES] },
        },
        required: ["text", "type"],
      },
    },
  },
  required: ["findings"],
} as const;

export function detectionPrompt(chunk: string): string {
  return [
    "You find personal identifiers in clinical notes so they can be removed before the note is shared.",
    "List every identifier in the note below. Copy each one exactly as written, character for character.",
    "Types:",
    "NAME: any person's name (patient, family, clinician), including first names alone and surnames alone.",
    "LOCATION: street addresses, cities, counties, ZIP codes, and names of hospitals, clinics or employers.",
    "DATE: any date or part of a date more specific than a year (e.g. 03/14, March 14, 3/14/2026).",
    "AGE: ages over 89 only.",
    "PHONE, FAX, EMAIL, SSN, URL, IP: as written.",
    "MRN: medical record numbers. HEALTH_PLAN: insurance member or policy numbers. ACCOUNT: account numbers.",
    "LICENSE: licence or certificate numbers. VEHICLE: plates or VINs. DEVICE: serial numbers of devices.",
    "ID: any other number or code that could identify a person.",
    "Do not list diagnoses, medications, doses, lab values, years on their own, or generic words like 'patient'.",
    "If there are none, return an empty list.",
    "",
    "Note:",
    chunk,
  ].join("\n");
}

/** Labels small models use instead of the schema's, mapped onto Safe Harbor types. */
const ALIASES: Record<string, PhiType> = {
  PERSON: "NAME", PATIENT: "NAME", DOCTOR: "NAME", ADDRESS: "LOCATION", CITY: "LOCATION", ZIP: "LOCATION",
  HOSPITAL: "LOCATION", ORGANIZATION: "LOCATION", FACILITY: "LOCATION", PHONE_NUMBER: "PHONE",
  MEDICAL_RECORD_NUMBER: "MRN", INSURANCE: "HEALTH_PLAN",
};

export class FindingParseError extends Error {
  override name = "FindingParseError";
}

/** Parses the model's reply. Throws on anything that isn't the expected shape; drops individual bad entries. */
export function parseFindings(raw: string): ModelFinding[] {
  let data: unknown;
  try {
    data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch (e) {
    throw new FindingParseError(`reply is not JSON: ${(e as Error).message}`);
  }
  const list = (data as { findings?: unknown })?.findings ?? (data as { spans?: unknown })?.spans;
  if (!Array.isArray(list)) throw new FindingParseError("reply has no findings array");
  const out: ModelFinding[] = [];
  for (const item of list) {
    const text = (item as { text?: unknown })?.text;
    const rawType = String((item as { type?: unknown })?.type ?? "").toUpperCase().replace(/\s+/g, "_");
    if (typeof text !== "string" || !text.trim()) continue;
    const type = isPhiType(rawType) ? rawType : ALIASES[rawType] ?? "ID";
    out.push({ text, type });
  }
  return out;
}
