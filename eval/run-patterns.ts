// Runs the evaluation with the pattern layer only: the detection a browser without Chrome's local model gets
// (safe mode). Scores both sets and writes eval/results/<set>-patterns-only.json. Usage: npm run eval
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { detect } from "../src/core/detector";
import { loadCases } from "../src/eval/cases";
import { EVAL_SPLITS, runEval, summarize } from "../src/eval/run";

const out = new URL("./results/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const split of EVAL_SPLITS) {
  const dir = new URL(split === "dev" ? "./cases/" : "./heldout/", import.meta.url);
  const files = Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".note"))
      .map((f) => [f, readFileSync(new URL(f, dir), "utf8")]),
  );
  const result = await runEval(loadCases(files), (text) => detect(text), {
    mode: "patterns-only",
    split,
    environment: `Node ${process.version}`,
  });
  // Rewrite the saved file only when a score changed, so a plain re-run leaves the committed results (and git) alone.
  const file = new URL(`${split}-patterns-only.json`, out);
  const prev = existsSync(file) ? readFileSync(file, "utf8") : "";
  const next = JSON.stringify(result, null, 2) + "\n";
  if (scoresOf(prev) !== scoresOf(next)) writeFileSync(file, next);
  else console.log(`(${split}: same scores as the saved file, not rewritten)`);
  console.log(summarize(result) + "\n");
}

/** The result without the fields that change on every run: when it ran, the environment and timings. */
function scoresOf(json: string): string {
  if (!json) return "";
  return JSON.stringify(JSON.parse(json), (k, v) => (k === "ranAt" || k === "environment" || /Ms$/.test(k) ? undefined : v));
}
