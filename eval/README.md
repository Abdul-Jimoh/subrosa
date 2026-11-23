# Detection test set

14 clinical notes used to measure how well Subrosa finds identifiers before anything goes to the cloud.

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

## Limits

- 14 notes is a small set. The per-type counts are small, so treat per-type recall as indicative.
- One person (the builder, who also wrote the detector) wrote the notes and annotations. The set was committed
  before the detector was first run on it, and any change to the detector after that run is listed with the
  results.
- Case reports read more formally than real notes, even after rewording.
