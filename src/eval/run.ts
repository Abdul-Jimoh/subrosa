/**
 * Runs a detector over the test set and returns metrics plus per-case detail. Shared by the Node runner
 * (pattern layer only, the same detection safe mode uses) and the in-browser runner (with Gemini Nano).
 */
import type { Detection } from "../core/detector";
import type { NoteCase } from "./cases";
import { aggregate, scoreCase, type Metrics } from "./score";

export type EvalMode = "patterns-only" | "on-device";
/** dev: the 14 notes the detector was tuned on after its first run. heldout: written later, never tuned on. */
export type EvalSplit = "dev" | "heldout";
export const EVAL_SPLITS: readonly EvalSplit[] = ["dev", "heldout"];

export interface CaseRun {
  id: string;
  modelStatus: Detection["modelStatus"];
  chunkErrors: Detection["chunkErrors"];
  unlocated: Detection["unlocated"];
  /** The model's raw findings, so a later change to the filter can be replayed offline without re-running Nano. */
  findings?: Detection["findings"];
  timings: Detection["timings"];
  chars: number;
}

export interface EvalResult {
  mode: EvalMode;
  split: EvalSplit;
  ranAt: string;
  environment: string;
  metrics: Omit<Metrics, "goldResults" | "falsePositives">;
  misses: Array<Pick<Metrics["goldResults"][number], "caseId" | "type" | "value" | "coverage" | "leaked">>;
  falsePositives: Metrics["falsePositives"];
  typeMismatches: Array<{ caseId: string; type: string; value: string }>;
  cases: CaseRun[];
}

export async function runEval(
  cases: NoteCase[],
  detectCase: (text: string) => Promise<Detection>,
  info: { mode: EvalMode; split: EvalSplit; environment: string; onCase?: (done: number, total: number, id: string) => void },
): Promise<EvalResult> {
  const scored = [];
  const runs: CaseRun[] = [];
  for (const [i, c] of cases.entries()) {
    info.onCase?.(i, cases.length, c.id);
    const d = await detectCase(c.text);
    scored.push(scoreCase(c, d.spans));
    runs.push({
      id: c.id,
      modelStatus: d.modelStatus,
      chunkErrors: d.chunkErrors,
      unlocated: d.unlocated,
      ...(info.mode === "on-device" ? { findings: d.findings } : {}),
      timings: { patternsMs: round(d.timings.patternsMs), modelMs: round(d.timings.modelMs) },
      chars: c.text.length,
    });
  }
  info.onCase?.(cases.length, cases.length, "");
  const { goldResults, falsePositives, ...metrics } = aggregate(scored);
  return {
    mode: info.mode,
    split: info.split,
    ranAt: new Date().toISOString(),
    environment: info.environment,
    metrics,
    misses: goldResults
      .filter((g) => g.coverage !== "masked" || g.leaked)
      .map(({ caseId, type, value, coverage, leaked }) => ({ caseId, type, value, coverage, leaked })),
    falsePositives,
    typeMismatches: goldResults
      .filter((g) => g.coverage === "masked" && !g.typeMatch)
      .map(({ caseId, type, value }) => ({ caseId, type, value })),
    cases: runs,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function timingLine(r: EvalResult): string {
  const p = r.cases.map((c) => c.timings.patternsMs);
  const m = r.cases.map((c) => c.timings.modelMs);
  const chars = median(r.cases.map((c) => c.chars));
  const base = `Time per note (median, ${Math.round(chars)} chars): patterns ${median(p).toFixed(2)} ms`;
  return r.mode === "on-device" ? `${base}, on-device model ${(median(m) / 1000).toFixed(1)} s (max ${(Math.max(...m) / 1000).toFixed(1)} s)` : base;
}

/** A plain-text summary for the terminal and for quoting. */
export function summarize(r: EvalResult): string {
  const m = r.metrics;
  const lines = [
    `Subrosa detection evaluation · ${r.split} set · ${r.mode} · ${r.ranAt} · ${r.environment}`,
    `${m.cases} notes, ${m.gold} identifiers`,
    `Leaked to the cloud payload: ${m.leakedIdentifiers}/${m.gold} identifiers (${pct(m.leakRate)}), in ${m.casesWithLeaks} of ${m.cases} notes`,
    `Recall (fully masked): ${pct(m.recall)}    Precision (span-level): ${pct(m.precision)} (${m.truePositiveSpans}/${m.detected})`,
    timingLine(r),
    "",
    "type          total  masked  partial  missed  leaked  recall",
  ];
  for (const [type, t] of Object.entries(m.byType)) {
    lines.push(
      `${type.padEnd(13)} ${String(t.total).padStart(5)} ${String(t.masked).padStart(7)} ${String(t.partial).padStart(8)} ${String(t.missed).padStart(7)} ${String(t.leaked).padStart(7)}  ${pct(t.recall).padStart(6)}`,
    );
  }
  if (r.misses.length) {
    lines.push("", "Missed or leaked:");
    for (const x of r.misses) lines.push(`  ${x.caseId}  ${x.type.padEnd(11)} ${x.coverage.padEnd(8)} ${x.leaked ? "LEAK " : "     "} ${JSON.stringify(x.value)}`);
  }
  if (r.falsePositives.length) {
    lines.push("", "False positives (detected, not gold):");
    for (const x of r.falsePositives) lines.push(`  ${x.caseId}  ${x.type.padEnd(11)} ${JSON.stringify(x.value)}${x.rule ? `  [${x.rule}]` : ""}`);
  }
  const errors = r.cases.filter((c) => c.chunkErrors.length || c.modelStatus === "failed" || c.modelStatus === "partial");
  if (errors.length) {
    lines.push("", "Model problems:");
    for (const c of errors) lines.push(`  ${c.id}  ${c.modelStatus}  ${c.chunkErrors.map((e) => e.message).join("; ")}`);
  }
  return lines.join("\n");
}
