import { createCloudRunner } from "../src/ai/cloud";
import { createOnDeviceDetector, deviceAvailability } from "../src/ai/ondevice";
import { loadSettings, type CloudSettings } from "../src/ai/settings";
import { detect, type Detection } from "../src/core/detector";
import { blockedEntry, Ledger } from "../src/core/ledger";
import { addManualSpans, prepareRequest, previewRequest, RequestBlockedError, TASKS, type PrepareInput, type Preview, type Task } from "../src/core/request";
import { loadCases } from "../src/eval/cases";
import { initFirebase, signInAnonymouslyIfPossible } from "../src/firebase";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (msg: string, cls = "") => {
  const line = document.createElement("div");
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  if (cls) line.className = cls;
  $("status").appendChild(line);
};
const list = (id: string) => $<HTMLInputElement>(id).value.split(",").map((s) => s.trim()).filter(Boolean);

const samples = loadCases({
  ...(import.meta.glob("../eval/cases/*.note", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("../eval/heldout/*.note", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
});
const sampleSel = $<HTMLSelectElement>("sample");
for (const c of samples) sampleSel.add(new Option(c.id, c.id));
const noteEl = $<HTMLTextAreaElement>("note");
const showSample = () => (noteEl.value = samples.find((c) => c.id === sampleSel.value)?.text ?? "");
sampleSel.addEventListener("change", () => {
  showSample();
  invalidate();
});
showSample();
const taskSel = $<HTMLSelectElement>("task");
for (const t of TASKS) taskSel.add(new Option(t, t));

const ledger = new Ledger(globalThis.localStorage);
const showLedger = () => ($("ledger").textContent = JSON.stringify(ledger.list(), null, 2));
showLedger();
$("clear").addEventListener("click", () => {
  ledger.clear();
  showLedger();
});

let settings: CloudSettings | undefined;
let detector: ReturnType<typeof createOnDeviceDetector> | undefined;
/** The input and preview the clinician is looking at. Editing anything clears it, so Send needs a fresh preview. */
let current: { input: PrepareInput; preview: Preview } | undefined;

const consentEl = $<HTMLInputElement>("consent");
const sendBtn = $<HTMLButtonElement>("send");
function invalidate() {
  current = undefined;
  consentEl.checked = false;
  consentEl.disabled = true;
  sendBtn.disabled = true;
}
for (const id of ["note", "question", "hide", "safe", "task", "force-safe"]) $(id).addEventListener("input", invalidate);
consentEl.addEventListener("change", () => (sendBtn.disabled = !(current && (!current.preview.needsConsent || consentEl.checked) && current.preview.leaks.length === 0)));

async function detectText(text: string, useModel: boolean): Promise<Detection> {
  return detect(text, useModel && detector ? { model: detector.detectChunk } : {});
}

function renderSegments(p: Preview) {
  const out = $("segments");
  out.textContent = "";
  for (const g of p.noteSegments) {
    if (!g.placeholder) {
      out.append(g.text);
      continue;
    }
    const del = document.createElement("del");
    del.textContent = g.text;
    const ins = document.createElement("mark");
    ins.textContent = g.placeholder;
    out.append(del, " ", ins);
  }
}

$("run").addEventListener("click", async () => {
  const runBtn = $<HTMLButtonElement>("run");
  runBtn.disabled = true;
  invalidate();
  for (const id of ["sent", "answer", "integrity", "segments"]) $(id).textContent = "";
  const task = taskSel.value as Task;
  try {
    const fb = initFirebase();
    if (!settings) {
      const auth = await signInAnonymouslyIfPossible(fb.app);
      status(auth.uid ? "anonymous sign-in: ok" : `anonymous sign-in: unavailable (${auth.error}); continuing`, auth.uid ? "ok" : "bad");
    }
    settings ??= await loadSettings(fb.app);
    status(`settings: ${settings.source}, model ${settings.model}`);
    const a = await deviceAvailability();
    const useModel = a === "available" && !$<HTMLInputElement>("force-safe").checked;
    status(`on-device model: ${a}${useModel ? "" : " → pattern layer only (safe mode)"}`, useModel ? "ok" : "bad");
    if (useModel && !detector) {
      detector = createOnDeviceDetector(fb.ai);
      await detector.init();
    }
    const note = noteEl.value;
    const question = $<HTMLInputElement>("question").value;
    const d = await detectText(note, useModel);
    const q = task === "question" && question.trim() ? await detectText(question, useModel) : undefined;
    const detection = q && q.modelStatus !== "complete" ? q.modelStatus : d.modelStatus;
    let noteSpans = d.spans;
    let questionSpans = q?.spans;
    for (const h of list("hide")) {
      noteSpans = addManualSpans(note, noteSpans, h, "NAME");
      if (questionSpans) questionSpans = addManualSpans(question, questionSpans, h, "NAME");
    }
    const input: PrepareInput = {
      task, note, noteSpans, question, questionSpans, detection, markedSafe: list("safe"), instruction: settings.instructions[task],
    };
    const preview = previewRequest(input);
    current = { input, preview };
    renderSegments(preview);
    $("sent").textContent = `[system]\n${preview.systemInstruction}\n\n[user]\n${preview.prompt}`;
    status(`detection: ${d.spans.length} spans, model ${detection}; digest ${preview.digest}`);
    if (preview.markedSafe.length) status(`let through as not identifiers: ${preview.markedSafe.join(", ")}`);
    if (preview.leaks.length) {
      status(`blocked: still found ${preview.leaks.map((l) => JSON.stringify(l.text)).join(", ")}. Hide them or mark them safe, then preview again.`, "bad");
      ledger.add(blockedEntry(task, detection, `Blocked: ${preview.leaks.length} identifier(s) would still be sent.`));
      showLedger();
      return;
    }
    if (preview.needsConsent) {
      consentEl.disabled = false;
      status("safe mode: read the preview, tick the box, then Send.", "bad");
    } else {
      sendBtn.disabled = false;
    }
  } catch (e) {
    status(e instanceof Error ? `${e.name}: ${e.message}` : String(e), "bad");
  } finally {
    runBtn.disabled = false;
  }
});

sendBtn.addEventListener("click", async () => {
  if (!current || !settings) return;
  sendBtn.disabled = true;
  const { input, preview } = current;
  // Text typed while detection ran isn't in the preview: refuse rather than send something other than what is on screen.
  if (noteEl.value !== input.note || $<HTMLInputElement>("question").value !== (input.question ?? "")) {
    status("The note changed after the preview. Preview again.", "bad");
    invalidate();
    return;
  }
  try {
    const prepared = prepareRequest({ ...input, consentDigest: preview.needsConsent && consentEl.checked ? preview.digest : undefined });
    const runner = createCloudRunner(initFirebase().ai, ledger);
    const r = await runner.run(prepared, settings);
    const out = $("answer");
    out.textContent = "";
    let cursor = 0;
    for (const s of r.rehydration.restored) {
      out.append(r.rehydration.text.slice(cursor, s.start));
      const m = document.createElement("mark");
      m.title = s.placeholder;
      m.textContent = r.rehydration.text.slice(s.start, s.end);
      out.append(m);
      cursor = s.end;
    }
    out.append(r.rehydration.text.slice(cursor));
    $("integrity").textContent = JSON.stringify(r.integrity, null, 2);
    status(`done: ${r.inferenceSource}, ${r.durationMs} ms, ledger ${ledger.persisted ? "saved" : "in memory only"}`, "ok");
  } catch (e) {
    if (e instanceof RequestBlockedError) ledger.add(blockedEntry(input.task, input.detection, e.message));
    status(e instanceof Error ? `${e.name}: ${e.message}` : String(e), "bad");
  } finally {
    invalidate();
    showLedger();
  }
});
