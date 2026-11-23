import { createOnDeviceDetector, deviceAvailability } from "../src/ai/ondevice";
import { detect } from "../src/core/detector";
import { loadCases, type NoteCase } from "../src/eval/cases";
import { EVAL_SPLITS, runEval, summarize, type EvalResult, type EvalSplit } from "../src/eval/run";
import { initFirebase } from "../src/firebase";

const glob = (files: Record<string, unknown>) => loadCases(files as Record<string, string>);
const sets: Record<EvalSplit, NoteCase[]> = {
  dev: glob(import.meta.glob("../eval/cases/*.note", { query: "?raw", import: "default", eager: true })),
  heldout: glob(import.meta.glob("../eval/heldout/*.note", { query: "?raw", import: "default", eager: true })),
};

const $ = (id: string) => document.getElementById(id)!;
const runBtn = $("run") as HTMLButtonElement;
const dlBtn = $("download") as HTMLButtonElement;
const status = (msg: string, cls = "") => {
  const line = document.createElement("div");
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  if (cls) line.className = cls;
  $("status").appendChild(line);
};
for (const split of EVAL_SPLITS) {
  const cs = sets[split];
  status(`${split} set: ${cs.length} notes, ${cs.reduce((n, c) => n + c.gold.length, 0)} gold identifiers.`);
}

const results: EvalResult[] = [];

function environment(): string {
  const ua = navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? navigator.userAgent;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  return `${ua}; ${navigator.platform}; ${navigator.hardwareConcurrency} cores${mem ? `; deviceMemory ${mem} GB` : ""}`;
}

runBtn.addEventListener("click", async () => {
  runBtn.disabled = true;
  try {
    const a = await deviceAvailability();
    status(`availability: ${a}`, a === "available" ? "ok" : "bad");
    if (a !== "available") throw new Error("the on-device model is not available, so the on-device run can't happen here");
    const detector = createOnDeviceDetector(initFirebase().ai);
    await detector.init();
    results.length = 0;
    $("summary").textContent = "";
    for (const split of EVAL_SPLITS) {
      const t0 = performance.now();
      const r = await runEval(sets[split], (text) => detect(text, { model: detector.detectChunk }), {
        mode: "on-device",
        split,
        environment: environment(),
        onCase: (done, total, id) => {
          const s = Math.round((performance.now() - t0) / 1000);
          status(done < total ? `${split} ${done + 1}/${total}: ${id} (${s}s elapsed)` : `${split} set finished in ${s}s`);
        },
      });
      results.push(r);
      $("summary").textContent += summarize(r) + "\n\n";
      const res = await fetch("/__eval/save", { method: "POST", body: JSON.stringify(r) });
      status(await res.text(), res.ok ? "ok" : "bad");
    }
    dlBtn.disabled = false;
  } catch (e) {
    status(e instanceof Error ? `${e.name}: ${e.message}` : String(e), "bad");
  } finally {
    runBtn.disabled = false;
  }
});

dlBtn.addEventListener("click", () => {
  if (!results.length) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(results, null, 2)], { type: "application/json" }));
  a.download = "on-device.json";
  a.click();
});
