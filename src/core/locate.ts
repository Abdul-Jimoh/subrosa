/**
 * The on-device model returns identifier text, not offsets (small models are unreliable at counting
 * characters). This finds every occurrence of each finding in the note, so an identifier the model saw once is
 * redacted everywhere it appears, including in chunks the model handled separately.
 */
import type { ModelFinding, PhiType, Span } from "./types";
import { isNonIdentifier, looksLikeName } from "./vocab";

/** Words a model sometimes labels as identifiers but which identify no one on their own. */
const GENERIC = new Set([
  "patient", "pt", "the patient", "doctor", "dr", "mr", "mrs", "ms", "miss", "nurse", "physician", "hospital",
  "clinic", "today", "yesterday", "tomorrow", "tonight", "morning", "evening", "he", "she", "they", "him", "her",
  "family", "mother", "father", "wife", "husband", "son", "daughter", "er", "ed", "icu", "or",
]);
/** Words that are also real names. As a NAME finding that isn't all capitals ("Ed", "ed") they are kept. */
const ALSO_NAMES = new Set(["ed", "er"]);

function isGeneric(text: string, type: PhiType): boolean {
  const lower = text.toLowerCase();
  if (!GENERIC.has(lower)) return false;
  return !(type === "NAME" && ALSO_NAMES.has(lower) && (looksLikeName(text) || text === lower));
}

/** Titles are kept in the note; only the name after them is redacted. */
const TITLES = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "prof", "rev"]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Strips quotes, stray punctuation and leading titles that models add around a finding. */
export function cleanFindingText(text: string, type: ModelFinding["type"]): string {
  let t = text.trim().replace(/^["'“”‘’(\[]+|["'“”‘’)\],;:]+$/g, "").trim();
  if (type === "NAME") {
    const parts = t.split(/\s+/);
    while (parts.length > 1 && TITLES.has(parts[0]!.replace(/\.$/, "").toLowerCase())) parts.shift();
    t = parts.join(" ");
  }
  // A trailing full stop belongs to the sentence, not the identifier, except for initials and abbreviations.
  if (/[a-z0-9]{2}\.$/i.test(t) && !/\b[A-Z]\.$/.test(t)) t = t.slice(0, -1);
  return t;
}

function occurrences(note: string, needle: string, caseSensitive: boolean): Array<[number, number]> {
  const body = needle.split(/\s+/).map(escape).join("\\s+");
  // Letter/number boundaries rather than \b, so findings that start or end with punctuation still match.
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, caseSensitive ? "gu" : "giu");
  return Array.from(note.matchAll(re), (m) => [m.index, m.index + m[0].length] as [number, number]);
}

export interface LocateResult {
  spans: Span[];
  /** Findings that don't occur in the note: the model invented or altered them. Reported, never redacted. */
  unlocated: ModelFinding[];
}

export function locateFindings(note: string, findings: ModelFinding[]): LocateResult {
  const spans: Span[] = [];
  const unlocated: ModelFinding[] = [];
  const nameTokens = new Set<string>();

  for (const f of findings) {
    const text = cleanFindingText(f.text, f.type);
    if (text.length < 2 || isGeneric(text, f.type) || isNonIdentifier(text, f.type)) continue;
    const hits = occurrences(note, text, false);
    if (hits.length === 0) {
      unlocated.push(f);
      continue;
    }
    for (const [start, end] of hits) spans.push({ start, end, type: f.type, sources: ["model"] });
    if (f.type === "NAME") {
      for (const tok of text.split(/\s+/)) {
        const bare = tok.replace(/[.,]$/, "");
        if (bare.length >= 3 && /^[A-Z]/.test(bare) && !TITLES.has(bare.toLowerCase())) nameTokens.add(bare);
      }
    }
  }

  // "Jane Roe" found once also covers a later "Ms. Roe". Single tokens must match capitalised exactly, which keeps
  // ordinary words safe ("rose" in "the rash rose" stays; "Rose" as a surname is redacted).
  for (const tok of nameTokens) {
    if (isGeneric(tok, "NAME")) continue;
    for (const [start, end] of occurrences(note, tok, true)) {
      spans.push({ start, end, type: "NAME", sources: ["model"] });
    }
  }
  return { spans, unlocated };
}
