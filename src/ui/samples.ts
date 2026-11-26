/**
 * "Try a sample note": clinical text from CC BY 4.0 case reports in PubMed Central, reworded as notes, with
 * synthetic identifiers added. No sample describes a real person. The citation travels with each note (CC BY).
 */
import { parseNoteFile } from "../eval/cases";
import n01 from "../../eval/cases/01-tamponade.note?raw";
import n07 from "../../eval/cases/07-cerebellar-ed.note?raw";
import n08 from "../../eval/cases/08-myopathy-letter.note?raw";
import n09 from "../../eval/cases/09-palate-dental.note?raw";

export interface Sample {
  id: string;
  label: string;
  kind: string;
  text: string;
  source: string;
  changes: string;
}

const make = (id: string, label: string, kind: string, raw: string): Sample => {
  const c = parseNoteFile(id, raw);
  return { id, label, kind, text: c.text, source: c.meta.source, changes: c.meta.changes };
};

export const SAMPLES: Sample[] = [
  make("tamponade", "Emergency admission", "US, structured header", n01),
  make("letter", "Referral letter", "Austria, letter", n08),
  make("dental", "Dental referral", "Ireland, PPSN", n09),
  make("neuro", "Neurology consult", "US, terse ED", n07),
];
