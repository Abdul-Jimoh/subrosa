// All identifiers in these tests are invented. Phone numbers use the 555 range; SSNs, MRNs and IDs are made up.
import { describe, expect, it } from "vitest";
import { detectPatterns } from "../src/core/patterns";
import { mergeSpans } from "../src/core/merge";
import type { PhiType } from "../src/core/types";

/** The merged, detected values with their types, in order. */
function found(text: string): Array<[string, PhiType]> {
  return mergeSpans(detectPatterns(text)).map((s) => [text.slice(s.start, s.end), s.type]);
}

describe("pattern layer: detects", () => {
  const cases: Array<[string, string, PhiType]> = [
    ["Email jroe@example.org for results", "jroe@example.org", "EMAIL"],
    ["Portal: https://portal.example.org/p/123.", "https://portal.example.org/p/123", "URL"],
    ["Login from 192.168.10.24 noted", "192.168.10.24", "IP"],
    ["Call 555-201-7788 today", "555-201-7788", "PHONE"],
    ["Call (555) 201-7788 today", "(555) 201-7788", "PHONE"],
    ["Call +1 555.201.7788 today", "+1 555.201.7788", "PHONE"],
    ["Fax: 555-201-9900", "555-201-9900", "FAX"],
    ["SSN 123-45-6789 on file", "123-45-6789", "SSN"],
    ["Social Security Number: 123456789", "123456789", "SSN"],
    ["MRN: 00482913", "00482913", "MRN"],
    ["Medical Record # A-48213", "A-48213", "MRN"],
    ["Member ID: XJH448812", "XJH448812", "HEALTH_PLAN"],
    ["Medicaid # 99812345", "99812345", "HEALTH_PLAN"],
    ["Acct No. 7781-2231", "7781-2231", "ACCOUNT"],
    ["Driver's license D1234567", "D1234567", "LICENSE"],
    ["NPI: 1234567893", "1234567893", "LICENSE"],
    ["VIN 1M8GDM9AXKP042788 on the claim", "1M8GDM9AXKP042788", "VEHICLE"],
    ["License plate: 7ABC123", "7ABC123", "VEHICLE"],
    ["Pacemaker serial no. PJN-445821", "PJN-445821", "DEVICE"],
    ["Seen 03/14/2026 in clinic", "03/14/2026", "DATE"],
    ["Seen 3-14-26 in clinic", "3-14-26", "DATE"],
    ["Seen 14/03/2026 in clinic", "14/03/2026", "DATE"],
    ["Admitted 2026-03-14T08:30 overnight", "2026-03-14T08:30", "DATE"],
    ["Admitted March 14, 2026 with chest pain", "March 14, 2026", "DATE"],
    ["Admitted Mar. 14th with chest pain", "Mar. 14th", "DATE"],
    ["Admitted on the 14th of March 2026", "14th of March 2026", "DATE"],
    ["Last seen March 2026", "March 2026", "DATE"],
    ["ADMITTED MARCH 14, 2026", "MARCH 14, 2026", "DATE"],
    ["Discharged on 3/18 home", "3/18", "DATE"],
    ["A 92-year-old woman", "92", "AGE"],
    ["A 101 yo man", "101", "AGE"],
    ["Age: 95", "95", "AGE"],
    ["Lives at 42 Wallaby Way, Apt 3B", "42 Wallaby Way, Apt 3B", "LOCATION"],
    ["Lives at 1600 N. Elm Street", "1600 N. Elm Street", "LOCATION"],
    ["Springfield, IL 62704", "Springfield", "LOCATION"],
    ["Zip code: 62704", "62704", "LOCATION"],
    ["Seen by Dr. Alma Quist today", "Alma Quist", "NAME"],
    ["Ms Roe reports pain", "Roe", "NAME"],
    ["Patient: Jane Q. Roe", "Jane Q. Roe", "NAME"],
    ["Emergency contact - Roe, John", "Roe, John", "NAME"],
    ["Ref 4482913775 attached", "4482913775", "ID"],
    ["Specimen QX88213 sent", "QX88213", "ID"],
  ];
  it.each(cases)("%s", (text, value, type) => {
    expect(found(text)).toContainEqual([value, type]);
  });
});

describe("pattern layer: gaps found by the phase 1 verifier", () => {
  const cases: Array<[string, string, PhiType]> = [
    ["MRN: 123 456 789 on file", "123 456 789", "MRN"],
    ["MRN: 12.345.678 on file", "12.345.678", "MRN"],
    ["MRN 0048-2913/A on file", "0048-2913/A", "MRN"],
    ["DOB 2024/03/14 noted", "2024/03/14", "DATE"],
    ["seen 14-Mar-2024 in clinic", "14-Mar-2024", "DATE"],
    ["seen Mar-14-2024 in clinic", "Mar-14-2024", "DATE"],
    ["Call 555-201-7788 x4471 today", "555-201-7788 x4471", "PHONE"],
    ["Call 555-201-7788 ext. 22 today", "555-201-7788 ext. 22", "PHONE"],
    ["Call 555-1234 after 5", "555-1234", "PHONE"],
    ["UK contact +44 20 7946 0958 noted", "+44 20 7946 0958", "PHONE"],
    ["phone(555)201-7788", "(555)201-7788", "PHONE"],
    ["IPv6 2001:db8::1 logged", "2001:db8::1", "IP"],
    ["visit example.org/p/123 for notes", "example.org/p/123", "URL"],
    ["SSN: 123-45-6789x", "123-45-6789", "SSN"],
  ];
  it.each(cases)("%s", (text, value, type) => {
    expect(found(text)).toContainEqual([value, type]);
  });

  it("leaves clock times and bare domains alone", () => {
    expect(found("Arrived 12:30:45, see example.org")).toEqual([]);
  });

  it("stays fast on long digit runs and adversarial strings (was 36 s on 4,000 digits)", () => {
    const inputs = ["1".repeat(20000) + "x", "a".repeat(8000) + "@", "1.".repeat(4000), "A1".repeat(5000)];
    const t0 = performance.now();
    for (const s of inputs) detectPatterns(s);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe("pattern layer: rules added after the first evaluation run", () => {
  const cases: Array<[string, string, PhiType]> = [
    ["Hosp no. PH-88213 on the band", "PH-88213", "MRN"],
    ["inpatient no. ZY2022-004571", "ZY2022-004571", "MRN"],
    ["Health card 118 402 637", "118 402 637", "HEALTH_PLAN"],
    ["SV-Nr. 1234 140859", "1234 140859", "HEALTH_PLAN"],
    ["drove her in (plate 8KDL217)", "8KDL217", "VEHICLE"],
    ["lupus in her half-sister Imani.", "Imani", "NAME"],
    ["Husband Walt visits evenings", "Walt", "NAME"],
    ["Roommate Jordan Whitaker drove her in", "Jordan Whitaker", "NAME"],
    ["her mother is 94 and in a nursing home", "94", "AGE"],
    ["Our pharmacy is Cedar Pharmacy on Warren Ave, fax", "Warren Ave", "LOCATION"],
    ["Mühlgasse 14, 6020 Innsbruck", "Mühlgasse 14, 6020 Innsbruck", "LOCATION"],
    ["Hauptstraße 3a", "Hauptstraße 3a", "LOCATION"],
    ["informed by fax to (312) 555-0143.", "(312) 555-0143", "FAX"],
    ["Patient: Mehmet Yıldırım, 64 M", "Mehmet Yıldırım", "NAME"],
    ["done by Dr. Aydın Koç.", "Aydın Koç", "NAME"],
    ["Referred by Dr. F. Gruber today", "F. Gruber", "NAME"],
    ["Re: Lena Pichler, date of birth", "Lena Pichler", "NAME"],
    ["stage IVB DLBCL diagnosed March of 2020", "March of 2020", "DATE"],
    ["Accession #: S25-041187", "S25-041187", "ID"],
    ["titanium rib implant (lot TR-2209-4471)", "TR-2209-4471", "DEVICE"],
    ["Transfer to the burn ICU, Mercy Ridge Medical Center", "Mercy Ridge Medical Center", "LOCATION"],
    ["She attends Lincoln Park Middle School.", "Lincoln Park Middle School", "LOCATION"],
    ["UDI (01)00844588003288(17)250101 noted", "(01)00844588003288(17)250101", "DEVICE"],
    ["DISCHARGE SUMMARY – Hôpital Sainte-Anne-de-Kent", "Hôpital Sainte-Anne-de-Kent", "LOCATION"],
    ["Referred by Landesklinikum Weinviertel (Dr. X)", "Landesklinikum Weinviertel", "LOCATION"],
  ];
  it.each(cases)("%s", (text, value, type) => {
    expect(found(text)).toContainEqual([value, type]);
  });

  const clean = [
    "Pain 2-3/10 at rest, 7/10 on movement", // a mixed separator is a range, not a date (phase 3 check)
    "Mother MI at 60, father HTN",
    "Hip plate and screws; plate removed 2019",
    "her son works nights",
    "the patient is 94% saturated",
    "HR is 94 bpm, he is 94/60 lying",
    "lives on the second floor at home",
    "Ringer lactate 500 mL",
    "Transferred to our Hospital; the General Hospital ward",
    "Admitted to hospital via the clinic",
    "Lot of pain; batch of results",
  ];
  it.each(clean)("leaves alone: %s", (text) => {
    expect(found(text)).toEqual([]);
  });
});

describe("pattern layer: leaves alone", () => {
  const clean = [
    "BP 120/80, HR 72, temp 98.6 F",
    "Take 1/2 tablet twice daily",
    "Metformin 500 mg BID; A1c 7.2%",
    "Platelets 250,000; WBC 7400",
    "Diagnosed in 2019, stable since",
    "She may return in 2 weeks",
    "A 45-year-old woman",
    "Age 67",
    "ICD-10 E11.9, CPT 99213",
    "Patient education provided",
    "Hip plate and screws in place",
    "COVID19 negative, B12 normal",
    "Fax machine at front desk",
    "Social history: lives alone",
  ];
  it.each(clean)("%s", (text) => {
    expect(found(text)).toEqual([]);
  });
});

describe("pattern layer: validators", () => {
  it("rejects SSNs with invalid area or group numbers", () => {
    expect(found("ids 000-12-3456 666-12-3456 912-12-3456 123-00-4567 123-45-0000")).toEqual([]);
  });
  it("accepts a DEA number only with a valid check digit", () => {
    expect(found("DEA on file AB1234563")).toContainEqual(["AB1234563", "LICENSE"]);
    // A bad check digit isn't a DEA number, but the generic ID rule still redacts the code.
    expect(found("code AB1234560 here")).toEqual([["AB1234560", "ID"]]);
  });
  it("rejects a 17-character string with a bad VIN check digit", () => {
    expect(found("ref 1M8GDM9A1KP042788 here")).not.toContainEqual(["1M8GDM9A1KP042788", "VEHICLE"]);
  });
  it("prefers FAX over PHONE for the same number", () => {
    expect(found("Fax no. 555-201-9900")).toEqual([["555-201-9900", "FAX"]]);
  });
  it("keeps the title out of a labelled name, and stops at column padding", () => {
    expect(found("Attending: Dr. Alma Quist   PCP: Dr. Tomas Ferreira")).toEqual([
      ["Alma Quist", "NAME"],
      ["Tomas Ferreira", "NAME"],
    ]);
    expect(found("Patient: Jane Q. Roe        MRN: 00482913")).toEqual([
      ["Jane Q. Roe", "NAME"],
      ["00482913", "MRN"],
    ]);
  });
  it("does not run a labelled name onto the next line", () => {
    expect(found("Patient: Jane Roe\nDOB: 01/02/1950")).toEqual([
      ["Jane Roe", "NAME"],
      ["01/02/1950", "DATE"],
    ]);
  });
});
