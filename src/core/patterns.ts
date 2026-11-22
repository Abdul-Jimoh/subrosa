/**
 * The deterministic layer: regular expressions plus checksums for structured identifiers. It runs instantly,
 * it needs no model, and it is the only detector in safe mode. It favours recall on structured identifiers;
 * names and free-text locations are mostly the on-device model's job, with label- and title-anchored rules
 * here as a floor.
 */
import type { PhiType, Span } from "./types";

interface Rule {
  name: string;
  type: PhiType;
  /** Must use the `d` flag. When the pattern has a named group `v`, only that group becomes the span. */
  re: RegExp;
  validate?: (value: string) => boolean;
}

const hasDigit = (v: string) => /\d/.test(v);

/** Case-insensitive alternation for labels, while the rest of a pattern stays case-sensitive. */
function ci(...labels: string[]): string {
  return labels
    .map((l) =>
      l
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`)
        .replace(/ /g, "\\s+"),
    )
    .join("|");
}

const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|" +
  "Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|" +
  "JULY?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\\.?";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
const MM = "(?:0?[1-9]|1[0-2])";
const DD = "(?:0?[1-9]|[12]\\d|3[01])";
const STATE =
  "(?:A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|" +
  "V[TA]|W[AVIY]|PR|GU|VI)";
/** US number with an optional extension, which identifies a person as much as the number does. */
const PHONE_CORE =
  "(?:\\+?1[\\s.-]?)?(?:\\(\\d{3}\\)\\s?|\\d{3}[\\s.-])\\d{3}[\\s.-]\\d{4}(?:\\s*(?:x|ext\\.?|extension)\\s*\\d{1,6})?";
/** A capitalised name token; spaces only (never newlines) so a name can't run into the next line's label. */
const NAME_TOKEN = "[A-Z][a-zA-Z'’-]+";
/** A middle initial: "Q." or a lone "Q", never the first letter of the next word. */
const INITIAL = "[A-Z](?:\\.|(?![a-zA-Z'’-]))";
/** Name parts are joined by exactly one space: forms align fields with runs of spaces ("Jane Roe      MRN: …"). */
const TITLE = "(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Rev)\\.?";
/** A title alone is never a name: "Attending: Dr. [NAME_2]" must not yield "Dr". */
const NOT_TITLE = "(?!(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Rev)(?![a-zA-Z]))";
const PERSON = `${NOT_TITLE}(?:${NAME_TOKEN}, )?${NAME_TOKEN}(?: ${INITIAL})?(?: ${NAME_TOKEN}){0,2}`;
/** A labelled number: "00482913", "A-48213", "0048-2913/A", and digit groups split by single spaces ("123 456 789"). */
const ID_VALUE = "(?<v>[A-Za-z0-9](?:[A-Za-z0-9./-]{0,40}[A-Za-z0-9])?(?: \\d{2,6}){0,4})";
const idValid = (v: string) => /\d/.test(v) && v.replace(/[\s./-]/g, "").length >= 4;
const SEP = "\\s*[:#]?\\s*";

function ssnValid(v: string): boolean {
  const d = v.replace(/\D/g, "");
  if (d.length !== 9) return false;
  const area = Number(d.slice(0, 3));
  return area !== 0 && area !== 666 && area < 900 && d.slice(3, 5) !== "00" && d.slice(5) !== "0000";
}

/** DEA registration number check digit. */
function deaValid(v: string): boolean {
  const d = v.slice(2).split("").map(Number);
  if (d.length !== 7 || d.some(Number.isNaN)) return false;
  const sum = d[0]! + d[2]! + d[4]! + 2 * (d[1]! + d[3]! + d[5]!);
  return sum % 10 === d[6];
}

/** ISO 3779 VIN check digit (position 9). */
function vinValid(v: string): boolean {
  if (!/\d/.test(v) || !/[A-Z]/.test(v)) return false;
  const map: Record<string, number> = {
    A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
    S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
  };
  const weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = v[i]!;
    const n = /\d/.test(c) ? Number(c) : map[c];
    if (n === undefined) return false;
    sum += n * weights[i]!;
  }
  const check = sum % 11 === 10 ? "X" : String(sum % 11);
  return v[8] === check;
}

const RULES: Rule[] = [
  // Contact and network identifiers
  { name: "email", type: "EMAIL", re: /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}\b/dg },
  { name: "url", type: "URL", re: /\b(?:https?:\/\/|www\.)[^\s<>()"']{0,2048}[^\s<>()"'.,;:!?]/dgi },
  {
    name: "ipv4",
    type: "IP",
    re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/dg,
  },
  { name: "ipv6", type: "IP", re: /\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b/dg },
  {
    // Compressed form ("2001:db8::1"). The "::" keeps clock times like 12:30:45 out.
    name: "ipv6-compressed",
    type: "IP",
    re: /\b(?:[0-9a-fA-F]{1,4}:){1,6}:(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4}){0,5})?(?![:\w])/dg,
  },
  {
    // A web address without a scheme, only when it has a path ("example.org/p/123"); a bare domain names a site,
    // not a person.
    name: "url-no-scheme",
    type: "URL",
    re: /\b(?:[a-z0-9-]{1,63}\.){1,8}(?:com|org|net|edu|gov|io|us|health|care|info|me|co)\/[^\s<>()"']{0,2048}[^\s<>()"'.,;:!?]/dgi,
  },
  { name: "phone", type: "PHONE", re: new RegExp(`(?<![\\d-])${PHONE_CORE}(?![\\w-])`, "dg") },
  {
    // 7-digit local numbers only after a phone word: unlabelled, "555-1234" could be anything.
    name: "phone-local-labelled",
    type: "PHONE",
    re: new RegExp(`\\b(?:${ci("call", "phone", "tel", "telephone", "cell", "mobile", "pager", "ph")})\\.?\\s*[:#]?\\s*(?:${ci("at")}\\s+)?(?<v>\\d{3}[-.]\\d{4})(?!\\d)`, "dg"),
  },
  {
    // International: "+44 20 7946 0958". At least 8 digits after the country code.
    name: "phone-intl",
    type: "PHONE",
    re: /(?<![\w+])\+(?!1[\s.-]?\d{3}[\s.-]\d{3}[\s.-]\d{4})\d{1,3}(?:[\s.-]?\d{1,5}){2,5}(?!\d)/dg,
    validate: (v) => v.replace(/\D/g, "").length >= 9,
  },
  {
    name: "fax",
    type: "FAX",
    re: new RegExp(`(?:${ci("fax")})(?:\\s*(?:${ci("no.", "no", "number", "#")}))?${SEP}(?<v>${PHONE_CORE})`, "dg"),
  },

  // Government and administrative numbers
  { name: "ssn", type: "SSN", re: /(?<![\d-])(?<v>\d{3}-\d{2}-\d{4})(?![\d-])/dg, validate: ssnValid },
  {
    name: "ssn-labelled",
    type: "SSN",
    re: new RegExp(`\\b(?:${ci("SSN", "social security number", "social security no", "social security")})${SEP}(?<v>\\d{3}[- ]?\\d{2}[- ]?\\d{4})\\b`, "dg"),
    validate: ssnValid,
  },
  {
    name: "mrn-labelled",
    type: "MRN",
    re: new RegExp(`\\b(?:${ci("MRN", "MR#", "MR no", "medical record number", "medical record no", "medical record #", "medical record", "chart number", "chart no", "chart #")})\\.?${SEP}${ID_VALUE}\\b`, "dg"),
    validate: idValid,
  },
  {
    name: "health-plan-labelled",
    type: "HEALTH_PLAN",
    re: new RegExp(`\\b(?:${ci("member ID", "subscriber ID", "policy number", "policy no", "policy #", "policy ID", "insurance ID", "insurance no", "insurance #", "medicaid ID", "medicaid no", "medicaid #", "medicaid", "medicare ID", "medicare no", "medicare #", "medicare", "MBI", "group number", "group no", "group #", "plan ID")})\\.?${SEP}${ID_VALUE}\\b`, "dg"),
    validate: idValid,
  },
  {
    name: "account-labelled",
    type: "ACCOUNT",
    re: new RegExp(`\\b(?:${ci("account number", "account no", "account #", "account", "acct no", "acct #", "acct", "billing ID", "billing #")})\\.?${SEP}${ID_VALUE}\\b`, "dg"),
    validate: idValid,
  },
  {
    name: "license-labelled",
    type: "LICENSE",
    re: new RegExp(`\\b(?:${ci("driver's license", "drivers license", "driver license", "license number", "license no", "license #", "license", "licence", "certificate number", "certificate no", "certificate", "DEA", "NPI", "DL")})\\.?${SEP}${ID_VALUE}\\b`, "dg"),
    validate: idValid,
  },
  { name: "dea", type: "LICENSE", re: /\b(?<v>[ABCDEFGHJKLMPRSTUX][A-Z9]\d{7})\b/dg, validate: deaValid },
  { name: "vin", type: "VEHICLE", re: /\b(?<v>[A-HJ-NPR-Z0-9]{17})\b/dg, validate: vinValid },
  {
    name: "plate-labelled",
    type: "VEHICLE",
    re: new RegExp(`\\b(?:${ci("license plate", "plate number", "plate no", "plate #", "plate:")})${SEP}(?<v>[A-Z0-9][A-Z0-9 -]{0,8}[A-Z0-9])\\b`, "dg"),
  },
  {
    name: "device-labelled",
    type: "DEVICE",
    re: new RegExp(`\\b(?:${ci("serial number", "serial no", "serial #", "serial", "S/N", "SN", "device ID", "device no", "device #", "UDI", "IMEI")})\\.?${SEP}(?<v>[A-Za-z0-9(][A-Za-z0-9()/.-]{3,}[A-Za-z0-9)])`, "dg"),
    validate: hasDigit,
  },

  // Dates: every element except the year alone
  { name: "date-mdy", type: "DATE", re: new RegExp(`\\b${MM}[/.-]${DD}[/.-](?:\\d{4}|\\d{2})\\b`, "dg") },
  { name: "date-dmy", type: "DATE", re: new RegExp(`\\b${DD}[/.-]${MM}[/.-]\\d{4}\\b`, "dg") },
  {
    name: "date-iso",
    type: "DATE",
    re: /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b/dg,
  },
  { name: "date-month-day", type: "DATE", re: new RegExp(`\\b${MONTH}\\s+${DAY}(?:,?\\s+\\d{4})?\\b`, "dg") },
  { name: "date-day-month", type: "DATE", re: new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+\\d{4})?(?![A-Za-z])`, "dg") },
  { name: "date-month-year", type: "DATE", re: new RegExp(`\\b${MONTH}\\s+\\d{4}\\b`, "dg") },
  { name: "date-ymd-slash", type: "DATE", re: new RegExp(`\\b\\d{4}[/.]${MM}[/.]${DD}\\b`, "dg") },
  // 14-Mar-2024 and Mar-14-2024: common in lab and pharmacy printouts.
  { name: "date-d-mon-y", type: "DATE", re: new RegExp(`\\b${DD}[-/ ]${MONTH}[-/ ](?:\\d{4}|\\d{2})\\b`, "dg") },
  { name: "date-mon-d-y", type: "DATE", re: new RegExp(`\\b${MONTH}[-/]${DD}[-/](?:\\d{4}|\\d{2})\\b`, "dg") },
  {
    // m/d without a year is only a date with context ("seen 3/14"); otherwise it could be a dose or a ratio.
    name: "date-md-context",
    type: "DATE",
    re: new RegExp(`\\b(?:${ci("on", "since", "from", "until", "till", "through", "thru", "dated", "seen", "admitted", "discharged", "DOB", "DOS", "born")})[:\\s]+(?<v>${MM}/${DD})\\b(?!/)`, "dg"),
  },

  // Ages over 89
  {
    name: "age-over-89",
    type: "AGE",
    re: /\b(?<v>9\d|1[0-2]\d)\s*-?\s*(?:year-old|years?(?:\s*old)?|yrs?|y\.?\s?o\.?|y\/o)(?!\w)/dgi,
  },
  { name: "age-labelled", type: "AGE", re: new RegExp(`\\b(?:${ci("age", "aged")})\\s*:?\\s*(?<v>9\\d|1[0-2]\\d)\\b`, "dg") },

  // Geography smaller than a state
  { name: "zip-after-state", type: "LOCATION", re: new RegExp(`\\b${STATE}\\.?,?\\s+(?<v>\\d{5}(?:-\\d{4})?)\\b`, "dg") },
  { name: "zip-labelled", type: "LOCATION", re: new RegExp(`\\b(?:${ci("zip code", "zip", "postal code")})${SEP}(?<v>\\d{5}(?:-\\d{4})?)\\b`, "dg") },
  { name: "city-before-state-zip", type: "LOCATION", re: new RegExp(`\\b(?<v>[A-Z][a-z]+(?:[ \\t][A-Z][a-z]+){0,2}),[ \\t]+${STATE}[ \\t]+\\d{5}`, "dg") },
  {
    name: "street-address",
    type: "LOCATION",
    re: /\b(?<v>\d{1,6}[ \t]+(?:[NSEW]\.?[ \t]+)?(?:[A-Z][a-z]+\.?[ \t]+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Parkway|Pkwy|Highway|Hwy|Trail|Trl|Square|Sq)\b\.?(?:,?[ \t]+(?:Apt|Apartment|Unit|Suite|Ste|#)\.?[ \t]*[A-Z0-9-]+)?)/dg,
  },

  // Names anchored on a title or a label; the model finds the rest
  { name: "name-title", type: "NAME", re: new RegExp(`\\b${TITLE} (?<v>${NAME_TOKEN}(?: ${INITIAL})?(?: ${NAME_TOKEN})?)`, "dg") },
  {
    name: "name-labelled",
    type: "NAME",
    re: new RegExp(`\\b(?:${ci("patient name", "patient", "pt name", "name", "guardian", "mother", "father", "spouse", "husband", "wife", "daughter", "son", "sister", "brother", "next of kin", "NOK", "emergency contact", "contact", "caregiver", "attending", "PCP", "primary care physician", "referring physician", "referring provider", "provider", "physician", "surgeon", "signed by", "dictated by", "electronically signed by", "cc")})[ \\t]*[:-][ \\t]*(?:${TITLE} )?(?<v>${PERSON})`, "dg"),
  },

  // Any other unique identifying number: long digit runs, or uppercase codes with five or more digits
  // Both match whole tokens and test them afterwards: a regex like [A-Z0-9]*\d{7,}[A-Z0-9]* backtracks cubically
  // on long digit runs and froze the tab (verifier, 2026-11-22: 36 s on 4,000 digits).
  { name: "id-long-digits", type: "ID", re: /\b(?<v>[A-Z0-9]{7,})\b/dg, validate: (v) => /\d{7}/.test(v) },
  {
    name: "id-alnum",
    type: "ID",
    re: /\b(?<v>[A-Z0-9]{6,})\b/dg,
    validate: (v) => /[A-Z]/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 5,
  },
];

export const PATTERN_RULE_NAMES = RULES.map((r) => r.name);

export function detectPatterns(text: string): Span[] {
  const spans: Span[] = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (const m of text.matchAll(rule.re)) {
      const range = m.indices?.groups?.v ?? m.indices?.[0];
      if (!range) continue;
      const [start, end] = range;
      const value = text.slice(start, end);
      if (end <= start || (rule.validate && !rule.validate(value))) continue;
      spans.push({ start, end, type: rule.type, sources: ["pattern"], rule: rule.name });
    }
  }
  return spans;
}
