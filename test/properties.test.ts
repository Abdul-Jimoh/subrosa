// Property-based tests: invariants that must hold for any note and any set of spans, not just hand-picked ones.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chunkText } from "../src/core/chunk";
import { mergeSpans } from "../src/core/merge";
import { detectPatterns } from "../src/core/patterns";
import { redact, rehydrate } from "../src/core/placeholders";
import { FindingParseError, parseFindings } from "../src/core/prompt";
import { PHI_TYPES, type PhiType, type Span } from "../src/core/types";

const RUNS = { numRuns: 300 };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** A note plus arbitrary (possibly overlapping) spans inside it. */
const noteWithSpans = (types: readonly PhiType[] = PHI_TYPES) =>
  fc
    .string({ unit: fc.constantFrom(..."abcAB 12-/.[]_\nXY"), minLength: 1, maxLength: 120 })
    .chain((note) =>
      fc.tuple(
        fc.constant(note),
        fc.array(
          fc
            .tuple(fc.nat(note.length), fc.nat(note.length), fc.constantFrom(...types))
            .map(([a, b, type]): Span => ({
              start: Math.min(a, b),
              end: Math.max(a, b),
              type,
              sources: ["model"],
            })),
          { maxLength: 8 },
        ),
      ),
    );

describe("mergeSpans properties", () => {
  it("returns sorted, non-overlapping spans that cover exactly the input positions", () => {
    fc.assert(
      fc.property(noteWithSpans(), ([note, spans]) => {
        const merged = mergeSpans(spans);
        for (let i = 1; i < merged.length; i++) expect(merged[i]!.start).toBeGreaterThanOrEqual(merged[i - 1]!.end);
        const covered = (list: Span[]) => {
          const set = new Set<number>();
          for (const s of list) for (let p = s.start; p < s.end; p++) set.add(p);
          return [...set].sort((a, b) => a - b);
        };
        expect(covered(merged)).toEqual(covered(spans));
        expect(merged.every((s) => s.start >= 0 && s.end <= note.length && s.end > s.start)).toBe(true);
      }),
      RUNS,
    );
  });
});

describe("redact properties", () => {
  it("keeps every character outside the spans, in order, and puts a placeholder where each span was", () => {
    fc.assert(
      fc.property(noteWithSpans(), ([note, raw]) => {
        const spans = mergeSpans(raw);
        const r = redact(note, spans);
        let cursor = 0;
        let rc = 0;
        for (const s of r.spans) {
          expect(r.text.slice(rc, s.redactedStart)).toBe(note.slice(cursor, s.start));
          expect(r.text.slice(s.redactedStart, s.redactedEnd)).toBe(s.placeholder);
          cursor = s.end;
          rc = s.redactedEnd;
        }
        expect(r.text.slice(rc)).toBe(note.slice(cursor));
      }),
      RUNS,
    );
  });

  it("maps the same type and text to the same placeholder, and different types to different ones", () => {
    fc.assert(
      fc.property(noteWithSpans(), ([note, raw]) => {
        const r = redact(note, mergeSpans(raw));
        const byKey = new Map<string, string>();
        for (const s of r.spans) {
          const key = `${s.type}|${norm(note.slice(s.start, s.end))}`;
          const prev = byKey.get(key);
          if (prev) expect(s.placeholder).toBe(prev);
          byKey.set(key, s.placeholder);
          expect(s.placeholder.startsWith(`[${s.type}_`)).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it("restores every placeholder to a spelling of its own entity", () => {
    fc.assert(
      fc.property(noteWithSpans(), ([note, raw]) => {
        const r = redact(note, mergeSpans(raw));
        const back = rehydrate(r.text, r.entities);
        const entity = new Map(r.entities.map((e) => [e.placeholder, e]));
        expect(back.unknown).toEqual([]);
        for (const x of back.restored) {
          const e = entity.get(x.placeholder)!;
          expect(e.surfaces).toContain(back.text.slice(x.start, x.end));
        }
      }),
      RUNS,
    );
  });

  it("round-trips exactly when each entity is spelt one way (no name linking)", () => {
    const types = PHI_TYPES.filter((t) => t !== "NAME");
    fc.assert(
      fc.property(noteWithSpans(types), ([note, raw]) => {
        const spans = mergeSpans(raw);
        const spellings = new Map<string, Set<string>>();
        for (const s of spans) {
          const k = `${s.type}|${norm(note.slice(s.start, s.end))}`;
          spellings.set(k, (spellings.get(k) ?? new Set()).add(note.slice(s.start, s.end)));
        }
        fc.pre([...spellings.values()].every((v) => v.size === 1));
        const r = redact(note, spans);
        expect(rehydrate(r.text, r.entities).text).toBe(note);
      }),
      RUNS,
    );
  });
});

describe("chunkText properties", () => {
  it("returns in-order slices within the limit that cover every non-blank character", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: fc.constantFrom(..."ab cd.\n"), maxLength: 400 }),
        fc.integer({ min: 1, max: 80 }),
        (text, max) => {
          const chunks = chunkText(text, max);
          let prevEnd = 0;
          const covered = new Set<number>();
          for (const c of chunks) {
            expect(text.slice(c.start, c.start + c.text.length)).toBe(c.text);
            expect(c.text.length).toBeLessThanOrEqual(max);
            expect(c.start).toBeGreaterThanOrEqual(prevEnd);
            prevEnd = c.start + c.text.length;
            for (let i = c.start; i < prevEnd; i++) covered.add(i);
          }
          for (let i = 0; i < text.length; i++) if (text[i]!.trim()) expect(covered.has(i)).toBe(true);
        },
      ),
      RUNS,
    );
  });
});

describe("robustness", () => {
  it("detectPatterns never throws and returns in-bounds, non-empty spans", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (text) => {
        for (const s of detectPatterns(text)) {
          expect(s.start).toBeGreaterThanOrEqual(0);
          expect(s.end).toBeLessThanOrEqual(text.length);
          expect(s.end).toBeGreaterThan(s.start);
        }
      }),
      RUNS,
    );
  });

  it("parseFindings only ever throws FindingParseError", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json()), (raw) => {
        try {
          parseFindings(raw);
        } catch (e) {
          expect(e).toBeInstanceOf(FindingParseError);
        }
      }),
      RUNS,
    );
  });
});

describe("prepareRequest properties", async () => {
  const { prepareRequest, previewRequest, RequestBlockedError } = await import("../src/core/request");
  it("either blocks or sends a prompt that contains no detected identifier outside a placeholder", () => {
    fc.assert(
      fc.property(noteWithSpans(), ([note, spans]) => {
        const merged = mergeSpans(spans.filter((s) => s.end > s.start));
        let prompt: string;
        try {
          const input = { task: "summary" as const, note, noteSpans: merged, detection: "complete" as const };
          prompt = prepareRequest({ ...input, consentDigest: previewRequest(input).digest }).payload.prompt;
        } catch (e) {
          // The clinician agreed to this exact text, so the only acceptable refusals are a leak or an empty note.
          if (e instanceof RequestBlockedError && (e.reason === "leak" || e.reason === "empty")) return;
          throw e;
        }
        const outsidePlaceholders = prompt.replace(/\[[A-Z]+(?:_[A-Z]+)*_\d+\]/g, "\u0000");
        for (const s of merged) {
          const value = note.slice(s.start, s.end).trim();
          // Values made only of separators or single characters can't be told apart from ordinary text.
          if (value.replace(/[^\p{L}\p{N}]/gu, "").length < 2) continue;
          const re = new RegExp(`(?<![\\p{L}\\p{N}])${value.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu");
          expect(re.test(outsidePlaceholders)).toBe(false);
        }
      }),
      RUNS,
    );
  });
});
