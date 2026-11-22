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

export function findLeaks(redacted: string, entities: Entity[]): Leak[] {
  const leaks: Leak[] = [];
  const insidePlaceholder = new Set<number>();
  for (const m of redacted.matchAll(PLACEHOLDER)) {
    for (let i = m.index; i < m.index + m[0].length; i++) insidePlaceholder.add(i);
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
