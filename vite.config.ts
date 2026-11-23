import { mkdirSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

/**
 * Dev server only: lets the in-browser evaluation (dev/eval.html) save its results to eval/results/on-device.json,
 * so on-device numbers land in the repo exactly as measured. It writes one fixed path and is absent from builds.
 */
function saveEvalResults(): Plugin {
  return {
    name: "subrosa-save-eval-results",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__eval/save", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = "";
        req.setEncoding("utf8");
        req.on("data", (chunk: string) => {
          body += chunk;
          if (body.length > 5_000_000) req.destroy();
        });
        req.on("end", () => {
          try {
            const result = JSON.parse(body) as { mode?: unknown; metrics?: unknown };
            if (result.mode !== "on-device" || typeof result.metrics !== "object") throw new Error("not an on-device result");
            mkdirSync("eval/results", { recursive: true });
            writeFileSync("eval/results/on-device.json", JSON.stringify(result, null, 2) + "\n");
            res.end("saved eval/results/on-device.json");
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [saveEvalResults()],
});
