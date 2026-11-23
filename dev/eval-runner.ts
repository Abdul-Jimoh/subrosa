import { createOnDeviceDetector, deviceAvailability } from "../src/ai/ondevice";
import { detect } from "../src/core/detector";
import { loadCases } from "../src/eval/cases";
import { runEval, summarize, type EvalResult } from "../src/eval/run";
import { initFirebase } from "../src/firebase";

const files = import.meta.glob("../eval/cases/*.note", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
const cases = loadCases(files);

const $ = (id: string) => document.getElementById(id)!;
const runBtn = $("run") as HTMLButtonElement;
const dlBtn = $("download") as HTMLButtonElement;
const status = (msg: string, cls = "") => {
  const line = document.createElement("div");
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  if (cls) line.className = cls;
  $("status").appendChild(line);
};
status(`${cases.length} notes loaded, ${cases.reduce((n, c) => n + c.gold.length, 0)} gold identifiers.`);

let last: EvalResult | undefined;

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
    const t0 = performance.now();
    last = await runEval(cases, (text) => detect(text, { model: detector.detectChunk }), {
      mode: "on-device",
      environment: environment(),
      onCase: (done, total, id) => {
        const s = Math.round((performance.now() - t0) / 1000);
        status(done < total ? `note ${done + 1}/${total}: ${id} (${s}s elapsed)` : `finished in ${s}s`);
      },
    });
    $("summary").textContent = summarize(last);
    dlBtn.disabled = false;
    const res = await fetch("/__eval/save", { method: "POST", body: JSON.stringify(last) });
    status(await res.text(), res.ok ? "ok" : "bad");
  } catch (e) {
    status(e instanceof Error ? `${e.name}: ${e.message}` : String(e), "bad");
  } finally {
    runBtn.disabled = false;
  }
});

dlBtn.addEventListener("click", () => {
  if (!last) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(last, null, 2)], { type: "application/json" }));
  a.download = "on-device.json";
  a.click();
});
