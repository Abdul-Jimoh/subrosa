/**
 * Filters out model findings that can't identify anyone: the on-device model sometimes labels lab tests,
 * departments, regimens, durations or ages as names and places. Hiding those hurts the cloud answer
 * ("[LOCATION_3] was 8210 U/l") without protecting anyone.
 *
 * It errs towards keeping a finding: a NAME written like a name, anything with a word outside this vocabulary, and
 * an unfamiliar all-caps code (a facility abbreviation like "DDUH") are all kept, because a leak costs more than
 * over-redaction. A lowercase place ("springfield") is kept too, unless every word in it is clinical.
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
  head neck chest abdomen abdominal pelvis pelvic back spine arm arms leg legs hand hands foot feet knee hip shoulder
  elbow wrist ankle thigh calf deltoid gluteal groin flank axilla axillary scalp face skin breast lung lungs liver
  kidney heart brain bowel colon stomach bladder uterus left right upper lower lateral medial anterior posterior
  proximal distal bilateral quadrant ruq luq rlq llq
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

/** "Ana", "Ed", "Ms Ana", "Mehmet Yıldırım": capitalised words with lowercase after the first letter. */
const TITLE = /^(?:mr|mrs|ms|miss|dr|prof)\.?$/i;
const NAME_SHAPED = /^\p{Lu}[\p{Ll}'’-]+$/u;
export function looksLikeName(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter((w) => !TITLE.test(w));
  return tokens.length > 0 && tokens.every((w) => NAME_SHAPED.test(w));
}

/** One word with no capitals ("ana", "sun"): some notes write names in lower case. */
const isLoneLowercaseWord = (t: string) => /^\p{Ll}[\p{Ll}'’-]+$/u.test(t);

export function isNonIdentifier(text: string, type: PhiType): boolean {
  const t = text.trim();
  if (MEASURE.test(t) || SMALL_AGE.test(t)) return true;
  // A NAME finding written like a name is always kept, even when it is also a clinical abbreviation or a
  // weekday ("Ana", "Ed", "Sun"): dropping a real name leaks it, while keeping "Ana" (the lab test) only
  // costs the cloud model one word.
  if (type === "NAME" && (looksLikeName(t) || isLoneLowercaseWord(t))) return false;
  if (WEEKDAY.test(t)) return true;
  const alnum = t.replace(/[^\p{L}\p{N}]/gu, "");
  if (alnum.length < 3 && (type !== "NAME" || alnum === alnum.toUpperCase())) return true;
  const tokens = t.split(/[\s/-]+/).filter(Boolean);
  return tokens.some(isClinicalToken) && tokens.every((w) => isClinicalToken(w) || isNeutralToken(w));
}
