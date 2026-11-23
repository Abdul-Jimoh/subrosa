/**
 * Scores detection against gold annotations. Three questions, in order of importance:
 *  1. Leaks: does any gold identifier's text still appear in the redacted payload that would go to the cloud?
 *  2. Recall: is every character of each gold identifier covered by a detected span (per type)?
 *  3. Precision: how many detected spans cover no gold identifier at all (over-redaction)?
 * Type agreement is reported but never counts against recall: a phone number masked as [ID_1] has not leaked.
 */
import { redact } from "../core/placeholders";
import { PHI_TYPES, type PhiType, type Span } from "../core/types";

export interface GoldSpan {
  start: number;
  end: number;
  type: PhiType;
}

export interface EvalCase {
  id: string;
  text: string;
  gold: GoldSpan[];
}

export type Coverage = "masked" | "partial" | "missed";

export interface GoldResult extends GoldSpan {
  caseId: string;
  value: string;
  coverage: Coverage;
  /** A detected span of the same type overlaps it. */
  typeMatch: boolean;
  /** Part of it was left unmasked, or its text (or, for a name, a word of it) appears in the payload. See leaks(). */
  leaked: boolean;
}

export interface FalsePositive {
  caseId: string;
  start: number;
  end: number;
  type: PhiType;
  value: string;
  rule?: string;
}

export interface TypeMetrics {
  total: number;
  masked: number;
  partial: number;
  missed: number;
  leaked: number;
  typeMatch: number;
  recall: number;
}

export interface Metrics {
  cases: number;
  gold: number;
  detected: number;
  truePositiveSpans: number;
  precision: number;
  recall: number;
  leakedIdentifiers: number;
  leakRate: number;
  casesWithLeaks: number;
  byType: Partial<Record<PhiType, TypeMetrics>>;
  goldResults: GoldResult[];
  falsePositives: FalsePositive[];
}

const ratio = (a: number, b: number) => (b === 0 ? 1 : a / b);

function coverage(text: string, g: GoldSpan, spans: Span[]): Coverage {
  let covered = 0;
  let needed = 0;
  for (let i = g.start; i < g.end; i++) {
    if (/\s/.test(text[i]!)) continue;
    needed++;
    if (spans.some((s) => s.start <= i && i < s.end)) covered++;
  }
  return covered === needed ? "masked" : covered === 0 ? "missed" : "partial";
}

/** Text of the redacted payload with placeholders removed, so "[NAME_1]" can't match a gold value like "NAME". */
function payloadWithoutPlaceholders(redacted: string): string {
  return redacted.replace(/\[[A-Z_]+_\d+\]/g, " ");
}

const wordRe = (w: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu");

/**
 * An identifier has leaked when any part of it was left unmasked, when its full text appears anywhere in the
 * payload (another mention was missed), or, for names, when one of its words of 3+ letters survives elsewhere:
 * "Roe" left from "Jane Q. Roe" still identifies the patient. Words that also occur in the note's ordinary text
 * (outside every gold span) are not counted, so "Rose" the colour can't make "Rose Cruz" a leak.
 */
function leaks(value: string, type: PhiType, cov: Coverage, payload: string, plainText: string): boolean {
  if (cov !== "masked") return true;
  if (payload.toLowerCase().includes(value.toLowerCase())) return true;
  if (type !== "NAME") return false;
  return value
    .split(/[^\p{L}\p{N}'’-]+/u)
    .filter((w) => w.length >= 3 && /\p{L}/u.test(w) && !wordRe(w).test(plainText))
    .some((w) => wordRe(w).test(payload));
}

export function scoreCase(c: EvalCase, spans: Span[]): { gold: GoldResult[]; falsePositives: FalsePositive[]; tp: number } {
  const payload = payloadWithoutPlaceholders(redact(c.text, spans).text);
  // The note with every gold identifier blanked out: the words a reader would see anyway.
  let plainText = c.text;
  for (const g of c.gold) plainText = plainText.slice(0, g.start) + " ".repeat(g.end - g.start) + plainText.slice(g.end);
  const gold = c.gold.map((g): GoldResult => {
    const value = c.text.slice(g.start, g.end);
    const cov = coverage(c.text, g, spans);
    return {
      ...g,
      caseId: c.id,
      value,
      coverage: cov,
      typeMatch: spans.some((s) => s.type === g.type && s.start < g.end && g.start < s.end),
      leaked: leaks(value, g.type, cov, payload, plainText),
    };
  });
  const falsePositives: FalsePositive[] = [];
  let tp = 0;
  for (const s of spans) {
    if (c.gold.some((g) => s.start < g.end && g.start < s.end)) tp++;
    else
      falsePositives.push({
        caseId: c.id,
        start: s.start,
        end: s.end,
        type: s.type,
        value: c.text.slice(s.start, s.end),
        ...(s.rule ? { rule: s.rule } : {}),
      });
  }
  return { gold, falsePositives, tp };
}

export function aggregate(results: Array<ReturnType<typeof scoreCase>>): Metrics {
  const goldResults = results.flatMap((r) => r.gold);
  const falsePositives = results.flatMap((r) => r.falsePositives);
  const tp = results.reduce((n, r) => n + r.tp, 0);
  const detected = tp + falsePositives.length;
  const byType: Metrics["byType"] = {};
  for (const type of PHI_TYPES) {
    const rows = goldResults.filter((g) => g.type === type);
    if (rows.length === 0) continue;
    const masked = rows.filter((g) => g.coverage === "masked").length;
    byType[type] = {
      total: rows.length,
      masked,
      partial: rows.filter((g) => g.coverage === "partial").length,
      missed: rows.filter((g) => g.coverage === "missed").length,
      leaked: rows.filter((g) => g.leaked).length,
      typeMatch: rows.filter((g) => g.typeMatch).length,
      recall: ratio(masked, rows.length),
    };
  }
  const leakedIdentifiers = goldResults.filter((g) => g.leaked).length;
  return {
    cases: results.length,
    gold: goldResults.length,
    detected,
    truePositiveSpans: tp,
    precision: ratio(tp, detected),
    recall: ratio(goldResults.filter((g) => g.coverage === "masked").length, goldResults.length),
    leakedIdentifiers,
    leakRate: goldResults.length === 0 ? 0 : leakedIdentifiers / goldResults.length,
    casesWithLeaks: new Set(goldResults.filter((g) => g.leaked).map((g) => g.caseId)).size,
    byType,
    goldResults,
    falsePositives,
  };
}
