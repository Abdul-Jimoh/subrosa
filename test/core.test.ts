// All identifiers in these tests are invented.
import { describe, expect, it } from "vitest";
import { chunkText } from "../src/core/chunk";
import { detect } from "../src/core/detector";
import { cleanFindingText, locateFindings } from "../src/core/locate";
import { mergeSpans } from "../src/core/merge";
import { redact, rehydrate } from "../src/core/placeholders";
import { FindingParseError, isLabelEcho, parseFindings } from "../src/core/prompt";
import type { ModelFinding, Span } from "../src/core/types";
import { findLeaks } from "../src/core/verify";

const NOTE =
  "Pt Jane Roe, MRN 00482913, seen 03/14/2026 at Lakeview Clinic.\n" +
  "Ms. Roe reports chest pain. Call 555-201-7788 with results.\n" +
  "Her son John Roe drove her in; JANE ROE signed consent.";

const values = (note: string, spans: Span[]) => spans.map((s) => note.slice(s.start, s.end));

describe("locateFindings", () => {
  it("finds every occurrence, case-insensitively and across lines", () => {
    const { spans, unlocated } = locateFindings(NOTE, [{ text: "Jane Roe", type: "NAME" }]);
    expect(unlocated).toEqual([]);
    expect(values(NOTE, mergeSpans(spans))).toEqual(["Jane Roe", "Roe", "Roe", "JANE ROE"]);
  });

  it("extends a full name to capitalised uses of its parts, but not to lower-case words", () => {
    const note = "Rose Hill was seen. Mrs. Hill improved. The rash rose overnight on the hill.";
    const { spans } = locateFindings(note, [{ text: "Rose Hill", type: "NAME" }]);
    expect(values(note, mergeSpans(spans))).toEqual(["Rose Hill", "Hill"]);
  });

  it("reports findings that are not in the note instead of guessing", () => {
    const { spans, unlocated } = locateFindings(NOTE, [{ text: "Janet Doe", type: "NAME" }]);
    expect(spans).toEqual([]);
    expect(unlocated).toEqual([{ text: "Janet Doe", type: "NAME" }]);
  });

  it("ignores generic words and strips titles, quotes and sentence punctuation", () => {
    expect(locateFindings(NOTE, [{ text: "patient", type: "NAME" }]).spans).toEqual([]);
    expect(cleanFindingText('"Dr. Alma Quist."', "NAME")).toBe("Alma Quist");
    expect(cleanFindingText("Jane Q.", "NAME")).toBe("Jane Q.");
  });

  it("matches findings whose whitespace differs from the note", () => {
    const note = "Lakeview\n  Clinic main campus";
    const { spans } = locateFindings(note, [{ text: "Lakeview Clinic", type: "LOCATION" }]);
    expect(values(note, spans)).toEqual(["Lakeview\n  Clinic"]);
  });
});

describe("mergeSpans", () => {
  it("joins overlapping spans and prefers the validated pattern type", () => {
    const spans: Span[] = [
      { start: 0, end: 10, type: "PHONE", sources: ["model"] },
      { start: 0, end: 12, type: "FAX", sources: ["pattern"], rule: "fax" },
      { start: 20, end: 25, type: "NAME", sources: ["model"] },
    ];
    expect(mergeSpans(spans)).toEqual([
      { start: 0, end: 12, type: "FAX", sources: ["model", "pattern"], rule: "fax" },
      { start: 20, end: 25, type: "NAME", sources: ["model"] },
    ]);
  });

  it("does not let the generic ID rule override a specific pattern type", () => {
    const spans: Span[] = [
      { start: 5, end: 13, type: "ID", sources: ["pattern"] },
      { start: 5, end: 13, type: "MRN", sources: ["pattern"] },
    ];
    expect(mergeSpans(spans)[0]!.type).toBe("MRN");
  });
});

describe("redact and rehydrate", () => {
  const spans = () => detectSync(NOTE, [
    { text: "Jane Roe", type: "NAME" },
    { text: "John Roe", type: "NAME" },
    { text: "Lakeview Clinic", type: "LOCATION" },
  ]);

  it("gives the same entity the same placeholder, numbered by first appearance", () => {
    const r = redact(NOTE, spans());
    expect(r.text).toBe(
      "Pt [NAME_1], MRN [MRN_1], seen [DATE_1] at [LOCATION_1].\n" +
      "Ms. [NAME_2] reports chest pain. Call [PHONE_1] with results.\n" +
      "Her son [NAME_3] drove her in; [NAME_1] signed consent.",
    );
  });

  it("keeps a bare surname shared by two people as its own placeholder", () => {
    const r = redact(NOTE, spans());
    const roe = r.entities.find((e) => e.surfaces.includes("Roe"));
    expect(roe?.placeholder).toBe("[NAME_2]");
    expect(roe?.canonical).toBe("Roe");
  });

  it("never links a bare surname to a full name, even when only one full name has it", () => {
    const note = "Jane Roe seen today. Ms. Roe stable.";
    const s = detectSync(note, [{ text: "Jane Roe", type: "NAME" }]);
    expect(redact(note, s).text).toBe("[NAME_1] seen today. Ms. [NAME_2] stable.");
  });

  it("keeps a patient known only by title apart from a relative who shares the surname", () => {
    const note = "Ms. Roe seen today. Her daughter Mira Roe is the contact. Ms. Roe was admitted.";
    const r = redact(note, detectSync(note, [{ text: "Roe", type: "NAME" }, { text: "Mira Roe", type: "NAME" }]));
    expect(r.text).toBe("Ms. [NAME_1] seen today. Her daughter [NAME_2] is the contact. Ms. [NAME_1] was admitted.");
    expect(rehydrate("[NAME_1], 78, was admitted.", r.entities).text).toBe("Roe, 78, was admitted.");
  });

  it("still links a two-word name to the one longer name it belongs to", () => {
    const note = "Jane A. Roe seen today. Jane Roe stable.";
    const s = detectSync(note, [{ text: "Jane A. Roe", type: "NAME" }, { text: "Jane Roe", type: "NAME" }]);
    expect(redact(note, s).text).toBe("[NAME_1] seen today. [NAME_1] stable.");
  });

  it("leaves no detected identifier in the redacted text", () => {
    const r = redact(NOTE, spans());
    expect(findLeaks(r.text, r.entities)).toEqual([]);
  });

  it("restores placeholders in a cloud reply, including bent forms, and reports invented ones", () => {
    const r = redact(NOTE, spans());
    const reply = "[NAME_1] (MRN [MRN_1]) had chest pain on [Date_1]. Son NAME_3 present. Seen by [NAME_9].";
    const back = rehydrate(reply, r.entities);
    expect(back.text).toBe(
      "Jane Roe (MRN 00482913) had chest pain on 03/14/2026. Son John Roe present. Seen by [NAME_9].",
    );
    expect(back.unknown).toEqual(["[NAME_9]"]);
    expect(back.altered).toEqual(["[Date_1]", "NAME_3"]);
    expect(back.restored.map((x) => back.text.slice(x.start, x.end))).toEqual([
      "Jane Roe", "00482913", "03/14/2026", "John Roe",
    ]);
  });

  it("skips placeholder numbers that already appear in the note", () => {
    const note = "Template field [NAME_1] unused. Jane Roe seen.";
    const r = redact(note, detectSync(note, [{ text: "Jane Roe", type: "NAME" }]));
    expect(r.text).toBe("Template field [NAME_1] unused. [NAME_2] seen.");
    expect(rehydrate(r.text, r.entities).text).toBe(note);
  });

  it("refuses overlapping spans", () => {
    const s: Span[] = [
      { start: 0, end: 5, type: "NAME", sources: ["model"] },
      { start: 3, end: 8, type: "NAME", sources: ["model"] },
    ];
    expect(() => redact("abcdefghij", s)).toThrow(/non-overlapping/);
  });
});

describe("findLeaks", () => {
  it("does not flag a known identifier that only appears inside a placeholder's label", () => {
    const leaks = findLeaks("Medicare [ID_1] [HEALTH_PLAN_1]", [
      { placeholder: "[ID_1]", type: "ID", surfaces: ["ID"], canonical: "ID" },
    ]);
    expect(leaks).toEqual([]);
  });

  it("does not flag a title left in front of a placeholder", () => {
    const note = "Attending: Dr. Alma Quist   PCP: Dr. Tomas Ferreira";
    const r = redact(note, detectSync(note, []));
    expect(r.text).toBe("Attending: Dr. [NAME_1]   PCP: Dr. [NAME_2]");
    expect(findLeaks(r.text, r.entities)).toEqual([]);
  });

  it("flags a known identifier and a structured one left in the text", () => {
    const r = redact("Jane Roe seen.", [{ start: 0, end: 8, type: "NAME", sources: ["model"] }]);
    const leaks = findLeaks("[NAME_1] and jane  roe, call 555-201-7788", r.entities);
    expect(leaks.map((l) => [l.text, l.reason])).toEqual([
      ["jane  roe", "known-identifier"],
      ["555-201-7788", "pattern"],
    ]);
  });
});

describe("chunkText", () => {
  it("cuts at paragraph breaks when it can", () => {
    const text = "A".repeat(30) + "\n\n" + "B".repeat(30);
    expect(chunkText(text, 40).map((c) => c.text)).toEqual(["A".repeat(30) + "\n\n", "B".repeat(30)]);
  });
});

describe("parseFindings", () => {
  it("parses the schema shape and maps stray labels onto Safe Harbor types", () => {
    const raw = '```json\n{"findings":[{"text":"Jane Roe","type":"PERSON"},{"text":"x","type":"WHATEVER"},{"text":"","type":"NAME"}]}\n```';
    expect(parseFindings(raw)).toEqual([
      { text: "Jane Roe", type: "NAME" },
      { text: "x", type: "ID" },
    ]);
  });

  it("accepts the phase 0 spike's {spans: [...]} shape", () => {
    expect(parseFindings('{"spans":[{"text":"555-201-7788","type":"PHONE"}]}')).toEqual([
      { text: "555-201-7788", type: "PHONE" },
    ]);
  });

  it("drops labels the model echoes back instead of identifiers (seen live on 2026-11-22)", () => {
    const raw = JSON.stringify({
      findings: [
        { text: "NAME", type: "NAME" }, { text: "LOCATION", type: "LOCATION" }, { text: "ID", type: "ID" },
        { text: "PHONE_1", type: "ID" }, { text: "[HEALTH_PLAN_1]", type: "ID" }, { text: "Mira Roe", type: "NAME" },
      ],
    });
    expect(parseFindings(raw)).toEqual([{ text: "Mira Roe", type: "NAME" }]);
    expect(isLabelEcho("Lakeview Clinic")).toBe(false);
  });

  it("throws on a reply that is not the expected JSON", () => {
    expect(() => parseFindings("Sure! Here are the identifiers")).toThrow(FindingParseError);
    expect(() => parseFindings('{"items": []}')).toThrow(FindingParseError);
  });
});

describe("detect", () => {
  it("merges pattern and model spans and reports a complete model run", async () => {
    const model = async () => [{ text: "Lakeview Clinic", type: "LOCATION" } as ModelFinding];
    const d = await detect(NOTE, { model });
    expect(d.modelStatus).toBe("complete");
    expect(values(NOTE, d.spans)).toContain("Lakeview Clinic");
    expect(values(NOTE, d.spans)).toContain("00482913");
  });

  it("falls back to the pattern layer, and says so, when the model fails on some chunks", async () => {
    let call = 0;
    const model = async () => {
      if (call++ === 0) throw new Error("model crashed");
      return [];
    };
    const d = await detect(NOTE, { model, maxChunkChars: 70 });
    expect(d.chunkCount).toBeGreaterThan(1);
    expect(d.modelStatus).toBe("partial");
    expect(d.chunkErrors).toEqual([{ index: 0, message: "model crashed" }]);
    expect(values(NOTE, d.spans)).toContain("555-201-7788");
  });

  it("shows the model the original note, unmasked (masking tags confused Gemini Nano in live runs)", async () => {
    const seen: string[] = [];
    await detect(NOTE, { model: async (chunk) => (seen.push(chunk), []) });
    expect(seen.join("")).toBe(NOTE);
  });

  it("reports 'failed', not safe mode, when a model was given and every chunk failed", async () => {
    const d = await detect(NOTE, { model: async () => { throw new Error("down"); } });
    expect(d.modelStatus).toBe("failed");
    expect(values(NOTE, d.spans)).toContain("555-201-7788");
  });

  it("runs the pattern layer alone when there is no model (safe mode)", async () => {
    const d = await detect(NOTE);
    expect(d.modelStatus).toBe("not-used");
    expect(d.chunkCount).toBe(0);
    // "Ms. Roe" is found by the title rule, "son John Roe" by the relation rule and "Lakeview Clinic" by the
    // facility rule; "Roe" then spreads.
    expect(values(NOTE, d.spans)).toEqual([
      "Roe", "00482913", "03/14/2026", "Lakeview Clinic", "Roe", "555-201-7788", "John Roe", "ROE",
    ]);
  });

  it("reports progress after the pattern layer and after each chunk", async () => {
    const seen: number[] = [];
    await detect(NOTE, { model: async () => [], maxChunkChars: 70, onProgress: (p) => seen.push(p.chunksDone) });
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(seen.length - 1);
  });
});

/** Patterns plus the given model findings, merged: what detect() returns, without the async model plumbing. */
import { detectPatterns } from "../src/core/patterns";
function detectSync(note: string, findings: ModelFinding[]): Span[] {
  return mergeSpans([...detectPatterns(note), ...locateFindings(note, findings).spans]);
}

describe("isNonIdentifier (model findings that identify no one)", async () => {
  const { isNonIdentifier } = await import("../src/core/vocab");
  // From the first on-device evaluation run (2026-11-23): all were hidden although none identifies anyone.
  it.each([
    ["Cardiology", "LOCATION"], ["renal ward", "LOCATION"], ["nursing home", "LOCATION"], ["hematology clinic", "NAME"],
    ["haemato-oncology", "LOCATION"], ["CK", "LOCATION"], ["troponin T", "LOCATION"], ["FDG-PET", "LOCATION"],
    ["ALK+", "LOCATION"], ["CD30+", "LOCATION"], ["R-CHOP", "NAME"], ["CAD", "NAME"], ["MD", "ID"], ["IVIG", "LOCATION"],
    ["brentuximab", "LOCATION"], ["deltoid", "LOCATION"], ["800 mL hemorrhagic fluid", "LOCATION"], ["10 years", "LOCATION"],
    ["69F", "ID"], ["81", "ID"], ["60s", "ID"], ["Sunday", "ID"], ["left deltoid", "LOCATION"], ["RUQ", "LOCATION"],
    ["ANA", "NAME"], ["ED", "LOCATION"], ["SUN", "NAME"],
  ] as const)("drops %s", (text, type) => {
    expect(isNonIdentifier(text, type)).toBe(true);
  });
  it.each([
    ["DDUH", "LOCATION"], ["Riverside Dialysis Unit", "LOCATION"], ["Mercy Ridge Medical Center", "LOCATION"],
    ["Lincoln Park Middle School", "LOCATION"], ["dolores fitzgerald-ames", "NAME"], ["Walt", "NAME"], ["Al", "NAME"],
    ["Bouctouche", "LOCATION"], ["S25-041187", "ID"], ["Cedar Pharmacy", "LOCATION"], ["Quincy", "LOCATION"],
    // Real names that are also clinical abbreviations or weekdays (verifier, phase 2 checkpoint): dropping them leaked.
    ["Ana", "NAME"], ["Ed", "NAME"], ["Er", "NAME"], ["Pa", "NAME"], ["Dat", "NAME"], ["Sun", "NAME"], ["Ms Ana", "NAME"],
    ["Ana Ruiz", "NAME"], ["springfield", "LOCATION"], ["sun", "NAME"], ["ana", "NAME"],
  ] as const)("keeps %s", (text, type) => {
    expect(isNonIdentifier(text, type)).toBe(false);
  });
});

describe("model names that are also clinical words reach redaction", () => {
  it("redacts Ana, Ed and Sun when the model reports them as names", () => {
    const note = "Ana reports that Ed drove her in. Mr. Sun was not present.";
    const { spans } = locateFindings(note, ["Ana", "Ed", "Sun"].map((text) => ({ text, type: "NAME" as const })));
    expect([...new Set(spans.map((s) => note.slice(s.start, s.end)))].sort()).toEqual(["Ana", "Ed", "Sun"]);
  });
  it("keeps a lowercase name that is also a generic word, but not other generic words", () => {
    expect(locateFindings("ed drove her in.", [{ text: "ed", type: "NAME" }]).spans).toHaveLength(1);
    expect(locateFindings("Seen by the patient.", [{ text: "patient", type: "NAME" }]).spans).toEqual([]);
  });
});
