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

## Results

All on-device runs used Chrome 157 on an 8 GB Apple M1 (MacIntel, 8 cores). Each figure links to its saved result
file.

| Run | Recall (fully masked) | Leaked to the cloud payload | Precision | Model time per note (median / max) |
|---|---|---|---|---|
| **Held-out, on-device** ([file](results/heldout-on-device.json)) | **94.0%** | **5 of 84 (in 4 of 8 notes)** | 88.0% (81/92) | 7.9 s / 10.3 s |
| Held-out, patterns only ([file](results/heldout-patterns-only.json)) | 56.0% | 37 of 84 | 100% (50/50) | none |
| Dev after tuning, on-device ([file](results/dev-on-device.json)) | 99.3% | 1 of 138 | 96.5% (138/143) | 5.7 s / 24.3 s |
| Dev after tuning, patterns only ([file](results/dev-patterns-only.json)) | 85.5% | 20 of 138 | 100% (120/120) | none |
| Dev before tuning, on-device ([file](results/dev-on-device-baseline.json)) | 93.5% | 9 of 138 | 81.5% (132/162) | 8.2 s / 22.0 s |
| Dev before tuning, patterns only ([file](results/dev-patterns-only-baseline.json)) | 57.2% | 59 of 138 | 100% | none |

The held-out rows are the honest estimate; the dev rows after tuning are optimistic. The pattern layer takes under
1 ms per note at the median (about 35 ms at most).

What the held-out run still leaked:

- an Australian phone number, "(02) 2555-0187"
- a first name on its own, "Priya"
- a hospital number with a dash, "20230729-0316" (partly masked)
- a residence permit code, "OH-25-0612"
- "Block C, Riverside Residence" (partly masked)

Most of its false positives were clinical terms that the model tagged: abbreviations ("RUQ", "TAP"), "tozinameran",
"Meniere's disease" and treatment-day counts.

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

A few dates, two facility references, two cities (one with its postcode) and one age over 89 come from the published
text itself (each file says which). The case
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
  - "plate" values must contain a digit and a letter; device numbers in brackets no longer swallow the closing
    bracket, and must be at least 5 characters with a digit
  - non-English letters in name rules
  - facility, school and practice names
  - "Month of YYYY"
  - labelled accession, specimen, sample, lab, case, encounter, visit, claim and lot numbers
  - more MRN labels (patient ID, unit number, record number)
  - names starting with an initial, and "Re:" in letters
- Model findings: a filter now drops findings that identify no one (departments, lab tests, scans, regimens,
  diagnosis abbreviations, credentials, drug names by suffix, weekdays, measurements, ages of 89 or under, findings
  under 3 characters, and lowercase places). The prompt now asks the model to skip those as well.

## Changes made after the held-out run

The numbers in Results come from before these changes. The on-device effect of the filter changes is not measured
yet; the date-rule change was measured with the pattern layer (below).

- The independent check at the end of phase 2 found that the filter above also dropped real names that are clinical
  abbreviations or weekdays ("Ana", "Ed", "Er", "Pa", "Sun"), so a correct model finding for them leaked. Fixed: a
  NAME finding written like a name, or as one lowercase word, is now always kept. Lowercase places are kept too, unless every word in them is
  clinical; a short list of body parts was added to the clinical words so that "left deltoid" is still dropped.
- On-device result files now include the model's raw findings, so later filter changes can be replayed offline.
- Numeric dates must use the same separator twice ("3/14/2026", "3-14-2026"). A mix such as the pain score
  "2-3/10" was read as a date, and the leak check then refused the whole note. Pattern-only results are unchanged
  on both sets.

## Limits

- 22 notes is a small set. The per-type counts are small, so treat per-type recall as indicative.
- One person (the builder, who also wrote the detector) wrote the notes and annotations. The held-out set was
  written with knowledge of the detector's rules, though not tuned against.
- Case reports read more formally than real notes, even after rewording.
- A model NAME finding written in capitals that is also a clinical abbreviation or a weekday ("ANA", "ED", "SUN") is
  still dropped, because on its own it is nearly always the test, the department or the day. A capitalised surname
  next to a first name ("Wei SUN") is still hidden through the full-name finding.
- Known formats that still get through, found while testing the leak check: dates written with spaces or
  underscores instead of a separator ("3 _ 5 _ 2024"), names run together without a space ("JaneRoe"), a lone surname
  when only the full name was found, a phone number split around a placeholder, and some international phone formats.
- Each on-device result file is one run, but nothing in git proves that a run wasn't repeated with only one kept.
  Each file records when it ran.
