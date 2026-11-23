/**
 * Filters out model findings that can't identify anyone: the on-device model sometimes labels lab tests,
 * departments, regimens, durations or ages as names and places. Hiding those hurts the cloud answer
 * ("[LOCATION_3] was 8210 U/l") without protecting anyone.
 *
 * It errs towards keeping a finding: anything with a capitalised word or an unfamiliar all-caps code outside
 * this vocabulary (a facility abbreviation like "DDUH") is kept, because a leak costs more than over-redaction.
 */
import type { PhiType } from "./types";

const CLINICAL = new Set(
  `
  cardiology oncology hematology haematology hemato haemato neurology neurosurgery nephrology dermatology radiology
  psychiatry pediatrics paediatrics obstetrics gynecology gynaecology surgery urology orthopedics orthopaedics
  rheumatology endocrinology gastroenterology pulmonology pathology immunology ophthalmology anesthesia anaesthesia
  medicine internal family emergency maternal fetal ent icu nicu picu ccu ed er or pacu ward unit clinic department
  dept service team floor home nursing hospital outpatient outpatients inpatient renal dialysis rehab hospice lab
  laboratory pharmacy
  ck cpk ldh ana anca crp esr alt ast alp ggt bun inr ptt aptt wbc rbc hb hgb hct plt tsh ft4 bnp nt probnp
  troponin aldolase myoglobin lactate ferritin bilirubin creatinine albumin igm igg iga ige dat spep upep ife pcr
  ct mri pet fdg eeg ecg ekg emg ncs cxr us cta mra mrv echo tte tee dexa csf abg vbg ua
  antibody antibodies panel level levels count test tests scan biopsy culture cultures smear serology titre titer
  alk her2 er pr egfr brca kras braf jak2 mpl calr ki pd l1 srp
  chop chp gemox folfox folfiri abvd rchop ivig lmwh doac dapt ppi nsaid nsaids tpn
  cad chf hf copd htn dm t1dm t2dm ckd esrd aki mi nstemi stemi tia cva dvt pe uti uri gerd afib af hiv hcv hbv
  covid sars cov osa ards sle ra ms als
  md do rn np pa pharmd phd mbbs mrcp frcp dds dmd
  `
    .split(/\s+/)
    .filter(Boolean),
);

const WEEKDAY = /^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?$/i;
const MEASURE =
  /^\d+(?:[.,]\d+)?\s*(?:ml|mg|mcg|g|kg|l|cm|mm|units?|iu|years?|yrs?|days?|weeks?|wks?|months?|hours?|hrs?|h|min|minutes?)\b/i;
/** An age of 89 or under, or a decade: "69F", "81", "60s". Ages over 89 are the pattern layer's job. */
const SMALL_AGE = /^\d{1,2}\s?(?:[fm]|y|yo|s)?$/i;
const DRUG_SUFFIX = /(?:mab|nib|cillin|mycin|statin|pril|sartan|olol|azole|parin|platin|taxel|vir)$/i;

function isClinicalToken(t: string): boolean {
  const w = t.replace(/[+()]/g, "");
  return CLINICAL.has(w.toLowerCase()) || /^cd\d+$/i.test(w) || DRUG_SUFFIX.test(w);
}

/** Single letters and bare numbers say nothing either way ("troponin T", "COVID-19"). */
const isNeutralToken = (t: string) => /^(?:\p{L}|\d+)$/u.test(t.replace(/[+()]/g, ""));

export function isNonIdentifier(text: string, type: PhiType): boolean {
  const t = text.trim();
  if (WEEKDAY.test(t) || MEASURE.test(t) || SMALL_AGE.test(t)) return true;
  const alnum = t.replace(/[^\p{L}\p{N}]/gu, "");
  if (alnum.length < 3 && (type !== "NAME" || alnum === alnum.toUpperCase())) return true;
  if (type === "LOCATION" && !/[\p{Lu}\d]/u.test(t)) return true;
  const tokens = t.split(/[\s/-]+/).filter(Boolean);
  return tokens.some(isClinicalToken) && tokens.every((w) => isClinicalToken(w) || isNeutralToken(w));
}
