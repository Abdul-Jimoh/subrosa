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
