/**
 * Replaces identifiers with typed, numbered placeholders ([NAME_1], [DATE_2]) and fills them back in. The same
 * entity always gets the same placeholder, so the cloud model can still tell who is who. The map lives only on
 * the device; nothing here touches the network.
 */
import type { PhiType, Span } from "./types";

export interface Entity {
  placeholder: string;
  type: PhiType;
  /** Every way the entity is written in the note, e.g. "Jane Roe" and "Roe". */
  surfaces: string[];
  /** What a placeholder is restored to: the longest surface. */
  canonical: string;
}

export interface RedactedSpan extends Span {
  placeholder: string;
  /** Where the placeholder sits in the redacted text. */
  redactedStart: number;
  redactedEnd: number;
}

export interface Redaction {
  text: string;
  entities: Entity[];
  spans: RedactedSpan[];
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const nameTokens = (s: string) => norm(s).replace(/[.,]/g, "").split(" ").filter(Boolean);

interface Group {
  type: PhiType;
  surfaces: Map<string, string>; // normalised -> as written
  firstStart: number;
}

/**
 * Groups spans into entities: same type plus same normalised text. A shorter name of two or more words joins a
 * longer one when its words are a subset of exactly one longer name ("Jane Roe" joins "Jane A. Roe"). A one-word
 * name never joins: in "Ms. Roe … her daughter Mira Roe" the bare "Roe" is the patient, whose full name never
 * appears, so linking it to "Mira Roe" would restore the wrong person. The cloud may see two placeholders for one
 * person instead, which is the safe mistake.
 */
function groupEntities(note: string, spans: Span[]): Map<Span, Group> {
  const byKey = new Map<string, Group>();
  const out = new Map<Span, Group>();
  const keyOf = (s: Span) => `${s.type}|${norm(note.slice(s.start, s.end))}`;

  for (const s of spans) {
    const k = keyOf(s);
    let g = byKey.get(k);
    if (!g) {
      g = { type: s.type, surfaces: new Map(), firstStart: s.start };
      byKey.set(k, g);
    }
    // Keep the first spelling seen: "Jane Roe" then "JANE ROE" restores as "Jane Roe".
    const n = norm(note.slice(s.start, s.end));
    if (!g.surfaces.has(n)) g.surfaces.set(n, note.slice(s.start, s.end));
    g.firstStart = Math.min(g.firstStart, s.start);
    out.set(s, g);
  }

  const names = Array.from(byKey.values()).filter((g) => g.type === "NAME");
  const tokensOf = (g: Group) => nameTokens(Array.from(g.surfaces.keys())[0]!);
  const longestFirst = [...names].sort((a, b) => tokensOf(b).length - tokensOf(a).length);
  const absorbed = new Map<Group, Group>();
  for (const short of longestFirst) {
    const st = tokensOf(short);
    if (st.length < 2) continue;
    const parents = longestFirst.filter(
      (long) => long !== short && !absorbed.has(long) && tokensOf(long).length > st.length &&
        st.every((t) => tokensOf(long).includes(t)),
    );
    if (parents.length === 1) {
      const p = parents[0]!;
      for (const [k, v] of short.surfaces) if (!p.surfaces.has(k)) p.surfaces.set(k, v);
      p.firstStart = Math.min(p.firstStart, short.firstStart);
      absorbed.set(short, p);
    }
  }
  for (const [s, g] of out) {
    let root = g;
    while (absorbed.has(root)) root = absorbed.get(root)!;
    out.set(s, root);
  }
  return out;
}

export function redact(note: string, spans: Span[]): Redaction {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.start < sorted[i - 1]!.end) throw new Error("redact() needs non-overlapping spans: call mergeSpans first");
  }

  const groups = groupEntities(note, sorted);
  // Placeholder-like text already in the note, in any form rehydrate() would accept ("[Name_1]", "NAME 1"), so a
  // number is never reused and restoring can't rewrite the note's own text.
  const inNote = new Set(Array.from(note.matchAll(LOOSE), (m) => `[${(m[1] ?? m[3]!).toUpperCase().replace(/ /g, "_")}_${m[2] ?? m[4]}]`));
  const ordered = Array.from(new Set(groups.values())).sort((a, b) => a.firstStart - b.firstStart);
  const counters = new Map<PhiType, number>();
  const placeholderOf = new Map<Group, string>();
  const entities: Entity[] = [];
  for (const g of ordered) {
    // Skip numbers whose placeholder text already appears in the note, so restoring can't touch the note's own text.
    let n = counters.get(g.type) ?? 0;
    let ph: string;
    do ph = `[${g.type}_${++n}]`; while (inNote.has(ph));
    counters.set(g.type, n);
    placeholderOf.set(g, ph);
    const surfaces = Array.from(g.surfaces.values());
    const canonical = surfaces.reduce((a, b) => (b.length > a.length ? b : a));
    entities.push({ placeholder: ph, type: g.type, surfaces, canonical });
  }

  let text = "";
  let cursor = 0;
  const outSpans: RedactedSpan[] = [];
  for (const s of sorted) {
    text += note.slice(cursor, s.start);
    const ph = placeholderOf.get(groups.get(s)!)!;
    outSpans.push({ ...s, placeholder: ph, redactedStart: text.length, redactedEnd: text.length + ph.length });
    text += ph;
    cursor = s.end;
  }
  text += note.slice(cursor);
  return { text, entities, spans: outSpans };
}

export interface Rehydration {
  text: string;
  /** Where each restored value sits in the output, so the interface can mark it. */
  restored: Array<{ start: number; end: number; placeholder: string }>;
  /** Placeholders in the output that the map doesn't know: the cloud model invented them. Left as written. */
  unknown: string[];
  /** Known placeholders the cloud model wrote in an altered form ("NAME_1", "[Name 1]"), restored anyway. */
  altered: string[];
}

/** Matches [NAME_1] and the ways models bend it: [Name_1], [NAME 1], [HEALTH PLAN_2], and bare NAME_1. */
const LOOSE = /\[\s*([A-Za-z]+(?:[_ ][A-Za-z]+)*)[_ ]+(\d+)\s*\]|\b([A-Z]+(?:_[A-Z]+)*)_(\d+)\b/g;

export function rehydrate(text: string, entities: Entity[]): Rehydration {
  const known = new Map(entities.map((e) => [e.placeholder, e]));
  const restored: Rehydration["restored"] = [];
  const unknown: string[] = [];
  const altered: string[] = [];
  let out = "";
  let cursor = 0;
  for (const m of text.matchAll(LOOSE)) {
    const label = (m[1] ?? m[3]!).toUpperCase().replace(/ /g, "_");
    const ph = `[${label}_${m[2] ?? m[4]}]`;
    const e = known.get(ph);
    if (!e) {
      if (m[1] !== undefined) unknown.push(m[0]);
      continue;
    }
    if (m[0] !== ph) altered.push(m[0]);
    out += text.slice(cursor, m.index);
    restored.push({ start: out.length, end: out.length + e.canonical.length, placeholder: ph });
    out += e.canonical;
    cursor = m.index + m[0].length;
  }
  out += text.slice(cursor);
  return { text: out, restored, unknown, altered };
}
