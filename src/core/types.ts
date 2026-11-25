/**
 * Identifier types, mapped to the 18 identifiers of the HIPAA Safe Harbor method (45 CFR 164.514(b)(2)).
 * Full-face photographs (17) don't apply to text. Biometric identifiers (16) rarely appear in notes as text;
 * they fall under ID when they do.
 */
export const PHI_TYPES = [
  "NAME", // (A) names
  "LOCATION", // (B) geographic subdivisions smaller than a state: street, city, county, ZIP, facility names
  "DATE", // (C) all elements of dates except the year
  "AGE", // (C) ages over 89
  "PHONE", // (D)
  "FAX", // (E)
  "EMAIL", // (F)
  "SSN", // (G)
  "MRN", // (H) medical record numbers
  "HEALTH_PLAN", // (I) health plan beneficiary numbers
  "ACCOUNT", // (J)
  "LICENSE", // (K) certificate and license numbers
  "VEHICLE", // (L) vehicle identifiers, plates, VINs
  "DEVICE", // (M) device identifiers and serial numbers
  "URL", // (N)
  "IP", // (O)
  "ID", // (P, R) biometric identifiers and any other unique identifying number or code
] as const;

export type PhiType = (typeof PHI_TYPES)[number];

/** "manual": the clinician chose to hide this text. */
export type SpanSource = "model" | "pattern" | "manual";

/** A detected identifier as a half-open character range [start, end) in the original note. */
export interface Span {
  start: number;
  end: number;
  type: PhiType;
  sources: SpanSource[];
  /** Which pattern rule matched, for pattern spans: used for evaluation and the ledger. */
  rule?: string;
}

/** What the on-device model returns: exact text plus a type. It has no offsets; `locate` finds them. */
export interface ModelFinding {
  text: string;
  type: PhiType;
}

export function isPhiType(x: unknown): x is PhiType {
  return typeof x === "string" && (PHI_TYPES as readonly string[]).includes(x);
}
