/**
 * The on-device detection prompt, its JSON schema, and a strict parser for the reply. Kept free of any SDK so
 * it can be unit-tested and evaluated without a browser.
 */
import { isPhiType, type ModelFinding, type PhiType } from "./types";

/**
 * The model only looks for what patterns can't: names, places and other free-text identifiers. Structured
 * identifiers (dates, numbers, contacts) are masked by the pattern layer before the model sees the note, which
 * keeps its reply short. On-device generation speed is the bottleneck (about 28 s for a full list on an 8 GB M1).
 */
export const MODEL_TYPES = ["NAME", "LOCATION", "ID"] as const satisfies readonly PhiType[];

export const DETECTION_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          type: { type: "string", enum: [...MODEL_TYPES] },
        },
        required: ["text", "type"],
      },
    },
  },
  required: ["findings"],
} as const;

export function detectionPrompt(maskedChunk: string): string {
  return [
    "You find personal identifiers in clinical notes so they can be removed before the note is shared.",
    "Dates, numbers, phone numbers and emails are already replaced by tags like [DATE_1]. Ignore the tags.",
    "List the remaining identifiers, copied exactly as written:",
    "NAME: every person's name: patient, relatives, clinicians. Full names, first names alone, surnames alone.",
    "LOCATION: hospitals, clinics, employers, schools, streets, neighbourhoods, cities and counties.",
    "ID: any other code or nickname that could identify a person.",
    "Do not list diagnoses, medications, doses, lab values, job titles, or generic words like 'patient'.",
    "If there are none, return an empty list.",
    "",
    "Note:",
    maskedChunk,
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
    // The model sometimes echoes the masking tags back; they identify nothing.
    if (/\[[A-Z]+(?:_[A-Z]+)*_\d+\]/.test(text)) continue;
    const type = isPhiType(rawType) ? rawType : ALIASES[rawType] ?? "ID";
    out.push({ text, type });
  }
  return out;
}
