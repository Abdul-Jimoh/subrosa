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
  // Indexed in UTF-16 units (replace's offset), like insidePlaceholder: Array.from would count code points, and each
  // emoji before a placeholder would shift the protected window. Unicode dashes and minus become "-" so the SSN,
  // phone and date rules read "123‑45‑6789" (non-breaking hyphens) as they would "123-45-6789".
  const redacted = input
    .replace(/[_[\]{}]/g, (ch, off: number) => (insidePlaceholder.has(off) ? ch : " "))
    .replace(/[‐-―−]/g, "-");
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
        leaks.push({ text: input.slice(m.index, m.index + m[0].length), start: m.index, end: m.index + m[0].length, reason: "known-identifier" });
      }
    }
  }
  for (const s of detectPatterns(redacted)) {
    if (insidePlaceholder.has(s.start)) continue;
    // Report the text as written (the scan copy has normalised separators and dashes; offsets are the same).
    leaks.push({ text: input.slice(s.start, s.end), start: s.start, end: s.end, reason: "pattern", rule: s.rule });
  }
  return leaks.sort((a, b) => a.start - b.start);
}
