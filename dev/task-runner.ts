import { createCloudRunner } from "../src/ai/cloud";
import { createOnDeviceDetector, deviceAvailability } from "../src/ai/ondevice";
import { loadSettings, type CloudSettings } from "../src/ai/settings";
import { detect, type Detection } from "../src/core/detector";
import { blockedEntry, Ledger } from "../src/core/ledger";
import { prepareRequest, RequestBlockedError, TASKS, type Task } from "../src/core/request";
import { loadCases } from "../src/eval/cases";
import { initFirebase } from "../src/firebase";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (msg: string, cls = "") => {
  const line = document.createElement("div");
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  if (cls) line.className = cls;
  $("status").appendChild(line);
};

const samples = loadCases({
  ...(import.meta.glob("../eval/cases/*.note", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("../eval/heldout/*.note", { query: "?raw", import: "default", eager: true }) as Record<string, string>),
});
const sampleSel = $<HTMLSelectElement>("sample");
for (const c of samples) sampleSel.add(new Option(c.id, c.id));
const noteEl = $<HTMLTextAreaElement>("note");
const showSample = () => (noteEl.value = samples.find((c) => c.id === sampleSel.value)?.text ?? "");
sampleSel.addEventListener("change", showSample);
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

async function detectText(text: string, useModel: boolean): Promise<Detection> {
  return detect(text, useModel && detector ? { model: detector.detectChunk } : {});
}

$("run").addEventListener("click", async () => {
  const runBtn = $<HTMLButtonElement>("run");
  runBtn.disabled = true;
  for (const id of ["sent", "answer", "integrity"]) $(id).textContent = "";
  const task = taskSel.value as Task;
  try {
    const fb = initFirebase();
    settings ??= await loadSettings(fb.app);
    status(`settings: ${settings.source}, model ${settings.model}`);
    const a = await deviceAvailability();
    const useModel = a === "available";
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
    status(`detection: ${d.spans.length} spans, model ${detection}`);

    let prepared;
    try {
      prepared = prepareRequest({
        task,
        note,
        noteSpans: d.spans,
        question,
        questionSpans: q?.spans,
        detection,
        safeModeConsent: $<HTMLInputElement>("consent").checked,
        instruction: settings.instructions[task],
      });
    } catch (e) {
      if (e instanceof RequestBlockedError) {
        ledger.add(blockedEntry(task, detection, e.message));
        showLedger();
      }
      throw e;
    }
    $("sent").textContent = `[system]\n${prepared.payload.systemInstruction}\n\n[user]\n${prepared.payload.prompt}`;

    const runner = createCloudRunner(fb.ai, ledger);
    const r = await runner.run(prepared, settings, { onText: (raw) => ($("answer").textContent = raw) });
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
    status(e instanceof Error ? `${e.name}: ${e.message}` : String(e), "bad");
  } finally {
    showLedger();
    runBtn.disabled = false;
  }
});
