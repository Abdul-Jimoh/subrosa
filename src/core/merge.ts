/**
 * Merges spans from the pattern layer and the model into a sorted list with no overlaps. Overlapping spans join
 * into their union, so redaction never leaves part of an identifier behind.
 */
import type { PhiType, Span, SpanSource } from "./types";

/** When spans of different types overlap, a pattern type wins (it is validated); among those, the more specific. */
const PRIORITY: PhiType[] = [
  "SSN", "FAX", "EMAIL", "URL", "IP", "MRN", "HEALTH_PLAN", "ACCOUNT", "LICENSE", "VEHICLE", "DEVICE", "PHONE",
  "DATE", "AGE", "NAME", "LOCATION", "ID",
];
const rank = (t: PhiType) => PRIORITY.indexOf(t);

function pickType(cluster: Span[]): PhiType {
  // The clinician's choice of type wins.
  const manual = cluster.find((s) => s.sources.includes("manual"));
  if (manual) return manual.type;
  const pattern = cluster.filter((s) => s.sources.includes("pattern"));
  if (pattern.length > 0) {
    // The generic ID rule only wins if nothing more specific matched.
    return pattern.map((s) => s.type).sort((a, b) => rank(a) - rank(b))[0]!;
  }
  // Model-only: trust the longest finding, which carries the most context.
  return [...cluster].sort((a, b) => b.end - b.start - (a.end - a.start) || rank(a.type) - rank(b.type))[0]!.type;
}

export function mergeSpans(spans: Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Span[] = [];
  let cluster: Span[] = [];
  let end = -1;

  const flush = () => {
    if (cluster.length === 0) return;
    const sources = Array.from(new Set(cluster.flatMap((s) => s.sources))).sort() as SpanSource[];
    const rules = Array.from(new Set(cluster.map((s) => s.rule).filter(Boolean)));
    const merged: Span = { start: cluster[0]!.start, end, type: pickType(cluster), sources };
    if (rules.length > 0) merged.rule = rules.join("+");
    out.push(merged);
    cluster = [];
  };

  for (const s of sorted) {
    if (cluster.length > 0 && s.start < end) {
      cluster.push(s);
      end = Math.max(end, s.end);
    } else {
      flush();
      cluster = [s];
      end = s.end;
    }
  }
  flush();
  return out;
}
