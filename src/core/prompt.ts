/**
 * The on-device detection prompt, its JSON schema, and a strict parser for the reply. Kept free of any SDK so
 * it can be unit-tested and evaluated without a browser.
 */
import { isPhiType, type ModelFinding, type PhiType } from "./types";

/**
 * The model only looks for what patterns can't: names, places and other free-text identifiers. Patterns handle the
 * structured ones. Asking for less keeps the reply short, and on-device generation speed is the bottleneck (about
 * 28 s for a full all-types list on an 8 GB M1).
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

/**
 * A worked example instead of a list of type definitions: with definitions, Gemini Nano copied the type names
 * themselves ("NAME", "LOCATION") into its answer. Numbers and dates are left to the pattern layer.
 */
export function detectionPrompt(chunk: string): string {
  return [
    "Find every person's name and every place name in a clinical note, so they can be removed.",
    "Names: patients, relatives, clinicians, including a first name or surname on its own.",
    "Places: hospitals, clinics, employers, schools, streets, towns, cities and counties.",
    "Copy each one exactly as it appears in the note. Skip numbers, dates, phone numbers and emails.",
    "Skip tests, drugs, diagnoses, body parts, departments, ages and durations: they identify no one.",
    "",
    'Example note: "Seen with her husband Tom Baker at St. Mary\'s Hospital in Dayton. Tom says she fell."',
    'Example answer: {"findings":[{"text":"Tom Baker","type":"NAME"},{"text":"St. Mary\'s Hospital","type":"LOCATION"},' +
      '{"text":"Dayton","type":"LOCATION"},{"text":"Tom","type":"NAME"}]}',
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

/**
 * Small models echo labels back as findings: a type name ("NAME", "ID"), a placeholder ("[PHONE_1]") or a bare
 * placeholder label ("PHONE_1"). None of these identify anyone, and "ID" would otherwise match "Medicare ID".
 */
export function isLabelEcho(text: string): boolean {
  const t = text.trim().replace(/^\[|\]$/g, "").toUpperCase();
  const base = t.replace(/_\d+$/, "");
  return isPhiType(base) || base in ALIASES;
}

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
    if (isLabelEcho(text)) continue;
    const type = isPhiType(rawType) ? rawType : ALIASES[rawType] ?? "ID";
    out.push({ text, type });
  }
  return out;
}
