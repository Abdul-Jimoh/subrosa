import { createOnDeviceDetector, deviceAvailability, type OnDeviceDetector } from "../src/ai/ondevice";
import { detect, type Detection } from "../src/core/detector";
import { redact } from "../src/core/placeholders";
import { findLeaks } from "../src/core/verify";
import { initFirebase } from "../src/firebase";

// Synthetic: every identifier below is invented for testing.
const SAMPLE = `DISCHARGE SUMMARY
Patient: Jane Q. Roe        MRN: 00482913        DOB: 02/11/1931
Admitted: March 14, 2026    Discharged: 3/18/2026
Attending: Dr. Alma Quist   PCP: Dr. Tomas Ferreira

Ms. Roe is a 95-year-old woman from Springfield, IL 62704 who presented to Lakeview Clinic ED with two days of
worsening dyspnea. She lives at 42 Wallaby Way, Apt 3B with her daughter Mira Roe, who can be reached at
(555) 201-7788 or mira.roe@example.org. Medicare ID 1EG4TE5MK73. Pacemaker serial no. PJN-445821.

Hospital course: Treated for CHF exacerbation with IV furosemide 40 mg BID. BP 132/78 on discharge, HR 72.
Creatinine 1.4. Echo on 3/15 showed EF 35%. Follow up with Dr. Ferreira in 1 week; fax records to 555-201-9900.
Patient portal: https://portal.example.org/u/jroe`;

const $ = (id: string) => document.getElementById(id)!;
const noteEl = $("note") as HTMLTextAreaElement;
noteEl.value = SAMPLE;
const status = (msg: string, cls = "") => {
  const line = document.createElement("div");
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  if (cls) line.className = cls;
  $("status").appendChild(line);
};

let detector: OnDeviceDetector | undefined;
function getDetector(): OnDeviceDetector {
  detector ??= createOnDeviceDetector(initFirebase().ai);
  return detector;
}

function render(note: string, d: Detection) {
  const hl = $("highlighted");
  hl.textContent = "";
  let cursor = 0;
  for (const s of d.spans) {
    hl.append(note.slice(cursor, s.start));
    const m = document.createElement("mark");
    m.className = s.sources.length === 2 ? "both" : s.sources[0] === "pattern" ? "pattern" : "";
    m.title = `${s.type}${s.rule ? ` (${s.rule})` : ""}`;
    m.textContent = note.slice(s.start, s.end);
    hl.append(m);
    cursor = s.end;
  }
  hl.append(note.slice(cursor));

  const r = redact(note, d.spans);
  $("redacted").textContent = r.text;
  const leaks = findLeaks(r.text, r.entities);
  $("leaks").textContent = leaks.length === 0 ? "No leaks found." : JSON.stringify(leaks, null, 2);
  $("leaks").className = leaks.length === 0 ? "ok" : "bad";
  if (d.findings.length) status(`model findings: ${JSON.stringify(d.findings)}`);
  status(
    `modelStatus=${d.modelStatus} chunks=${d.chunkCount} spans=${d.spans.length} entities=${r.entities.length} ` +
      `patterns=${d.timings.patternsMs.toFixed(1)}ms model=${Math.round(d.timings.modelMs)}ms` +
      (d.unlocated.length ? ` unlocated=${JSON.stringify(d.unlocated)}` : "") +
      (d.chunkErrors.length ? ` errors=${JSON.stringify(d.chunkErrors)}` : ""),
    d.modelStatus === "complete" || d.modelStatus === "not-used" ? "ok" : "bad",
  );
}

const setBusy = (busy: boolean) =>
  document.querySelectorAll("button").forEach((b) => ((b as HTMLButtonElement).disabled = busy));

async function run(useModel: boolean) {
  const note = noteEl.value;
  setBusy(true);
  if (useModel) status("on-device model running (buttons are disabled until it finishes)…");
  try {
    const d = await detect(note, {
      model: useModel ? getDetector().detectChunk : undefined,
      onProgress: (p) => status(`progress: ${p.chunksDone}/${p.chunkCount} chunks, ${p.spans.length} spans so far`),
    });
    render(note, d);
    return d;
  } catch (e) {
    status(`failed: ${(e as Error).name}: ${(e as Error).message}`, "bad");
  } finally {
    setBusy(false);
  }
}

$("avail").onclick = async () => status(`deviceAvailability() = ${await deviceAvailability()}`);
$("init").onclick = async () => {
  const t0 = performance.now();
  try {
    await getDetector().init((f) => status(`download ${Math.round(f * 100)}%`));
    status(`init resolved in ${Math.round(performance.now() - t0)} ms`, "ok");
  } catch (e) {
    status(`init failed: ${(e as Error).message}`, "bad");
  }
};
$("detect").onclick = () => run(true);
$("patterns").onclick = () => run(false);
$("twice").onclick = async () => {
  await run(true);
  await run(true);
};
