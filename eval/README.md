# Detection test sets

Clinical notes used to measure how well Subrosa finds identifiers before anything goes to the cloud. There are two
sets:

| Set | Folder | Notes | Identifiers | Role |
|---|---|---|---|---|
| dev | `cases/` | 14 | 138 | Frozen before the first run (commit 628f533). The detector was then tuned while looking at its misses, so its later numbers are optimistic. |
| held-out | `heldout/` | 8 | 84 | Written after tuning, from different case reports, and committed before the tuned detector ran on it. Its numbers are the honest ones. |

`npm run eval` scores both sets with the pattern layer only (what safe mode uses). `dev/eval.html`, opened in Chrome
on the dev server, scores them with Gemini Nano on the device plus the pattern layer. Results are written to
`results/<set>-<mode>.json`. `results/dev-*-baseline.json` are the untuned first runs on the dev set.

## Where the text comes from

Each note's clinical content comes from the case section of a published case report in the PubMed Central open-access
subset, under the Creative Commons Attribution 4.0 licence (CC BY 4.0). The first lines of every `.note` file
cite the source: authors, title, journal, year, DOI and licence. They also say what was changed.

Changes made to every source:

- Only the case section was used, cut to its first few paragraphs.
- It was reworded into the shape of a clinical note (admission note, letter, handoff, discharge summary and so on).
- Synthetic identifiers were added: names, contacts, record numbers, addresses and dates.

**No note describes a real patient's identity.** Every name, number, address, email, URL and IP address was invented
for this test set. Phone numbers use fictional ranges where a country has one (for example 555-01xx in North
America). The SSN, the national ID numbers and the NPI follow the real formats, but the digits are made up.

A few dates and two facility references come from the published text itself (each file says which). The case
reports were already de-identified by their authors, but those details are still Safe Harbor identifiers in a note,
so they are annotated and scored like the synthetic ones.

## Annotation format

Identifiers are marked inline as `{{TYPE|value}}`. Lines starting with `#`, up to the `---` line, are metadata. The
loader (`src/eval/cases.ts`) strips both and computes gold character offsets.

## What counts as an identifier

This follows the HIPAA Safe Harbor list (45 CFR 164.514(b)(2)), with the types in `src/core/types.ts`:

- **NAME:** every person's name, including clinicians, relatives and first names on their own. Titles (Dr., Mrs.)
  are left outside the annotation.
- **LOCATION:** street addresses, cities, towns, postcodes and ZIP codes, and named facilities, schools and
  employers. US states and countries are not annotated.
- **DATE:** every date element more specific than a year: full dates, day and month, month and year, a month name on
  its own. A year alone ("in 2022") is not annotated, and neither are relative times ("day +27", "three years ago")
  or weekday names.
- **AGE:** ages over 89 only.
- **PHONE, FAX, EMAIL, URL, IP, SSN, MRN, HEALTH_PLAN, ACCOUNT, LICENSE, VEHICLE, DEVICE:** the value only, without
  its label.
- **ID:** any other unique number or code (national ID numbers, lab accession numbers).

Not annotated: ages of 89 or under, hospital units without a name ("renal ward", "bed 12"), drug, lab and device
brand names, and ethnicity or nationality.

## How scoring works

See `src/eval/score.ts`. In brief:

- **Leak:** any part of the identifier was left unmasked; or its full text still appears somewhere in the redacted
  text that would be sent to the cloud (another mention was missed); or, for a name, a word of 3+ letters from it
  survives elsewhere ("Roe" left over from "Jane Q. Roe"). Words that also appear in the note's ordinary text are
  ignored for that last check.
- **Recall:** every non-space character of the identifier is inside a detected span. A wrong type still counts as
  masked; type agreement is reported separately.
- **Precision:** the share of detected spans that overlap a gold identifier. Every false positive is listed in the
  results so it can be checked by hand.

## Changes made after the dev set was frozen

All of these were made after reading the first run's misses on the dev set (commit 97c79a0):

- Pattern layer:
  - more MRN and health-plan labels (hospital no., inpatient no., health card, SV-Nr, NHS number)
  - "plate" alone
  - a relation word followed by a name ("husband Walt")
  - an age over 89 after a person ("her mother is 94")
  - streets without a number, and street-then-number addresses
  - "fax to"
  - non-English letters in name rules
  - facility, school and practice names
  - "Month of YYYY"
  - labelled accession, specimen and lot numbers
  - names starting with an initial, and "Re:" in letters
- Model findings: a filter now drops findings that identify no one (departments, lab tests, scans, regimens,
  diagnosis abbreviations, credentials, weekdays, measurements, ages of 89 or under). The prompt now asks the model
  to skip those as well.

## Limits

- 22 notes is a small set. The per-type counts are small, so treat per-type recall as indicative.
- One person (the builder, who also wrote the detector) wrote the notes and annotations. The held-out set was
  written with knowledge of the detector's rules, though not tuned against.
- Case reports read more formally than real notes, even after rewording.
