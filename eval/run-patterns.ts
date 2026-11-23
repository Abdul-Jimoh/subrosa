// Runs the evaluation with the pattern layer only: the detection a browser without Chrome's local model gets
// (safe mode). Writes eval/results/patterns-only.json and prints a summary. Usage: npm run eval
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { detect } from "../src/core/detector";
import { loadCases } from "../src/eval/cases";
import { runEval, summarize } from "../src/eval/run";

const dir = new URL("./cases/", import.meta.url);
const files = Object.fromEntries(
  readdirSync(dir)
    .filter((f) => f.endsWith(".note"))
    .map((f) => [f, readFileSync(new URL(f, dir), "utf8")]),
);
const result = await runEval(loadCases(files), (text) => detect(text), {
  mode: "patterns-only",
  environment: `Node ${process.version}`,
});
const out = new URL("./results/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("patterns-only.json", out), JSON.stringify(result, null, 2) + "\n");
console.log(summarize(result));
