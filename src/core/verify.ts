/**
 * The last gate before anything leaves the device: re-scan the redacted text for every known identifier and
 * for any structured identifier the pattern layer can see. A non-empty result means the text must not be sent.
 */
import { detectPatterns } from "./patterns";
import type { Entity } from "./placeholders";

export interface Leak {
  text: string;
  start: number;
  end: number;
  reason: "known-identifier" | "pattern";
  rule?: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PLACEHOLDER = /\[[A-Z]+(?:_[A-Z]+)*_\d+\]/g;

export function findLeaks(input: string, entities: Entity[]): Leak[] {
  const leaks: Leak[] = [];
  const issued = new Set(entities.map((e) => e.placeholder));
  const insidePlaceholder = new Set<number>();
  for (const m of input.matchAll(PLACEHOLDER)) {
    if (!issued.has(m[0])) continue;
    for (let i = m.index; i < m.index + m[0].length; i++) insidePlaceholder.add(i);
  }
  // Outside the placeholders redact() issued, underscores, square and curly brackets become spaces (same length, so
  // offsets hold). "_" is a word character, so without this "[MRN_00482913]", "mrn_00482913", "{SSN_123_45_6789}"
  // or "ROE_1" would hide a value from every word-bounded check below.
  const redacted = Array.from(input, (ch, i) => (!insidePlaceholder.has(i) && /[_[\]{}]/.test(ch) ? " " : ch)).join("");
  // Backup rule: a long number in anything shaped like a placeholder we never issued is a value, not a counter.
  for (const m of input.matchAll(/[[{]\s*[A-Za-z]+(?:_[A-Za-z]+)*_(\d{4,})\s*[\]}]/g)) {
    if (issued.has(m[0])) continue;
    leaks.push({ text: m[0], start: m.index, end: m.index + m[0].length, reason: "pattern", rule: "unissued-placeholder" });
  }

  for (const e of entities) {
    for (const surface of e.surfaces) {
      const body = surface.trim().split(/\s+/).map(escape).join("\\s+");
      if (!body) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu");
      for (const m of redacted.matchAll(re)) {
        if (insidePlaceholder.has(m.index)) continue;
        leaks.push({ text: m[0], start: m.index, end: m.index + m[0].length, reason: "known-identifier" });
      }
    }
  }
  for (const s of detectPatterns(redacted)) {
    if (insidePlaceholder.has(s.start)) continue;
    leaks.push({ text: redacted.slice(s.start, s.end), start: s.start, end: s.end, reason: "pattern", rule: s.rule });
  }
  return leaks.sort((a, b) => a.start - b.start);
}
