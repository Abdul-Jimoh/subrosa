// Runs the evaluation with the pattern layer only: the detection a browser without Chrome's local model gets
// (safe mode). Scores both sets and writes eval/results/<set>-patterns-only.json. Usage: npm run eval
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  writeFileSync(new URL(`${split}-patterns-only.json`, out), JSON.stringify(result, null, 2) + "\n");
  console.log(summarize(result) + "\n");
}
