// The evaluation's own scoring logic. All identifiers here are invented.
import { describe, expect, it } from "vitest";
import { AnnotationError, parseAnnotated } from "../src/eval/annotated";
import { aggregate, scoreCase } from "../src/eval/score";
import type { Span } from "../src/core/types";

const span = (start: number, end: number, type: Span["type"]): Span => ({ start, end, type, sources: ["pattern"] });

describe("parseAnnotated", () => {
  it("strips markup and records gold offsets", () => {
    const c = parseAnnotated("a", "Seen by {{NAME|Alma Quist}} on {{DATE|03/14/2026}}.");
    expect(c.text).toBe("Seen by Alma Quist on 03/14/2026.");
    expect(c.gold.map((g) => [c.text.slice(g.start, g.end), g.type])).toEqual([
      ["Alma Quist", "NAME"],
      ["03/14/2026", "DATE"],
    ]);
  });
  it("rejects unknown types and leftover braces", () => {
    expect(() => parseAnnotated("b", "{{PERSON|Alma}}")).toThrow(AnnotationError);
    expect(() => parseAnnotated("c", "{{NAME|Alma}")).toThrow(AnnotationError);
  });
});

describe("scoreCase", () => {
  const c = parseAnnotated("k", "Patient {{NAME|Jane Roe}} called {{PHONE|555-201-7788}} on Monday.");
  const [name, phone] = c.gold as [(typeof c.gold)[0], (typeof c.gold)[0]];

  it("counts a fully covered identifier as masked, with no leak", () => {
    const r = scoreCase(c, [span(name.start, name.end, "NAME"), span(phone.start, phone.end, "PHONE")]);
    expect(r.gold.map((g) => [g.coverage, g.leaked, g.typeMatch])).toEqual([
      ["masked", false, true],
      ["masked", false, true],
    ]);
    expect(r.falsePositives).toEqual([]);
  });

  it("counts a half-covered name as partial and as a leak (the surname survives)", () => {
    const r = scoreCase(c, [span(name.start, name.start + 4, "NAME"), span(phone.start, phone.end, "PHONE")]);
    expect(r.gold[0]).toMatchObject({ coverage: "partial", leaked: true });
  });

  it("does not penalise recall for a wrong type, but reports it", () => {
    const r = scoreCase(c, [span(name.start, name.end, "NAME"), span(phone.start, phone.end, "ID")]);
    expect(r.gold[1]).toMatchObject({ coverage: "masked", leaked: false, typeMatch: false });
  });

  it("reports spans that cover no gold identifier as false positives", () => {
    const monday = c.text.indexOf("Monday");
    const r = scoreCase(c, [span(name.start, name.end, "NAME"), span(monday, monday + 6, "DATE")]);
    expect(r.falsePositives).toMatchObject([{ value: "Monday", type: "DATE" }]);
    expect(r.gold[1]).toMatchObject({ coverage: "missed", leaked: true });
  });
});

describe("leak rule", () => {
  const cover = (c: ReturnType<typeof parseAnnotated>, idx: number[]) =>
    idx.map((i) => span(c.gold[i]!.start, c.gold[i]!.end, c.gold[i]!.type));

  it("counts a surviving surname elsewhere in the note as a leak of the full name", () => {
    const c = parseAnnotated("s", "{{NAME|Jane Roe}} admitted; {{NAME|Roe}} stable.");
    const r = scoreCase(c, cover(c, [0]));
    expect(r.gold.map((g) => g.leaked)).toEqual([true, true]);
  });

  it("does not count an ordinary word that also appears in the note's plain text", () => {
    const c = parseAnnotated("p", "Message via the portal: {{URL|https://portal.example.org/m/1}}. Nurse {{NAME|Rose Hill}} saw the rose rash.");
    const r = scoreCase(c, cover(c, [0, 1]));
    expect(r.gold.map((g) => g.leaked)).toEqual([false, false]);
  });

  it("counts any unmasked character as a leak, even if no whole word survives", () => {
    const c = parseAnnotated("t", "Pt {{NAME|Mehmet Yıldırım}} seen.");
    const g = c.gold[0]!;
    const r = scoreCase(c, [span(g.start, g.end - 4, "NAME")]);
    expect(r.gold[0]).toMatchObject({ coverage: "partial", leaked: true });
  });
});

describe("aggregate", () => {
  it("computes recall, precision and leak rate across cases", () => {
    const a = parseAnnotated("a", "{{NAME|Jane Roe}} at {{PHONE|555-201-7788}}");
    const b = parseAnnotated("b", "Ref {{MRN|00482913}} on Monday");
    const m = aggregate([
      scoreCase(a, [span(0, 8, "NAME")]),
      scoreCase(b, [span(4, 12, "MRN"), span(16, 22, "DATE")]),
    ]);
    expect(m).toMatchObject({ cases: 2, gold: 3, detected: 3, truePositiveSpans: 2, leakedIdentifiers: 1, casesWithLeaks: 1 });
    expect(m.recall).toBeCloseTo(2 / 3);
    expect(m.precision).toBeCloseTo(2 / 3);
    expect(m.leakRate).toBeCloseTo(1 / 3);
    expect(m.byType.PHONE).toMatchObject({ total: 1, missed: 1, recall: 0 });
  });
});

describe("the test sets in eval/cases and eval/heldout", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { loadCases } = await import("../src/eval/cases");
  const load = (sub: string) => {
    const dir = new URL(`../eval/${sub}/`, import.meta.url);
    return loadCases(
      Object.fromEntries(
        readdirSync(dir)
          .filter((f) => f.endsWith(".note"))
          .map((f) => [f, readFileSync(new URL(f, dir), "utf8")]),
      ),
    );
  };
  const dev = load("cases");
  const heldout = load("heldout");
  const cases = [...dev, ...heldout];

  it("parses every note, each citing a CC BY source", () => {
    expect(dev.length).toBe(14);
    expect(heldout.length).toBe(8);
    for (const c of cases) {
      expect(c.meta.licence).toBe("CC BY 4.0");
      expect(c.meta.source).toMatch(/^PMC\d+ · .+ doi:10\.\S+$/);
      expect(c.gold.length).toBeGreaterThan(2);
    }
  });

  it("has no overlapping gold spans and no annotation markup left in the text", () => {
    for (const c of cases) {
      const sorted = [...c.gold].sort((a, b) => a.start - b.start);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.start).toBeGreaterThanOrEqual(sorted[i - 1]!.end);
      expect(c.text).not.toMatch(/\{\{|\}\}/);
    }
  });
});
