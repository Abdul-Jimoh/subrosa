import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema } from "firebase/ai";

// Pick public config keys one by one: aliasing `import.meta.env` makes Vite inline every VITE_ variable,
// including the App Check debug token, into production bundles.
const env = {
  VITE_FB_API_KEY: import.meta.env.VITE_FB_API_KEY as string | undefined,
  VITE_FB_AUTH_DOMAIN: import.meta.env.VITE_FB_AUTH_DOMAIN as string | undefined,
  VITE_FB_PROJECT_ID: import.meta.env.VITE_FB_PROJECT_ID as string | undefined,
  VITE_FB_APP_ID: import.meta.env.VITE_FB_APP_ID as string | undefined,
  VITE_RECAPTCHA_ENTERPRISE_KEY: import.meta.env.VITE_RECAPTCHA_ENTERPRISE_KEY as string | undefined,
};
// The SDK's own default (firebase 13.4.0); inCloudParams requires an explicit model.
const CLOUD_MODEL = "gemini-3.5-flash-lite";
const logEl = document.getElementById("log")!;

function log(msg: string, cls = ""): void {
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.textContent = `[${new Date().toISOString().slice(11, 19)}] ${msg}`;
  logEl.appendChild(line);
  console.log(msg);
}

function errText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

// Synthetic sentence; every identifier is invented.
const SAMPLE =
  "Pt Jane Roe, MRN 00482913, seen 03/14/2026 at Lakeview Clinic. Call 555-201-7788 with results.";

const spanSchema = Schema.object({
  properties: {
    spans: Schema.array({
      items: Schema.object({
        properties: {
          text: Schema.string(),
          type: Schema.enumString({ enum: ["NAME", "DATE", "MRN", "PHONE", "LOCATION", "OTHER"] }),
        },
      }),
    }),
  },
});

const DETECT_PROMPT =
  "List every personal identifier in the note below as JSON spans with the exact text and a type.\n\nNote: " +
  SAMPLE;

// Debug mode is tied to the dev server, not the hostname. Vite replaces `import.meta.env.DEV` with `false` in
// production builds, so this branch and the token it reads are dropped from the bundle entirely.
// The token must be set before App Check initialises; `true` makes the SDK mint one and print it.
const appCheckDebug = import.meta.env.DEV;
if (import.meta.env.DEV) {
  (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
    import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
}

const configured = Boolean(env.VITE_FB_API_KEY && env.VITE_FB_PROJECT_ID && env.VITE_FB_APP_ID);
let ai: ReturnType<typeof getAI> | undefined;

if (configured) {
  const siteKey = env.VITE_RECAPTCHA_ENTERPRISE_KEY;
  if (!appCheckDebug && !siteKey) {
    throw new Error("VITE_RECAPTCHA_ENTERPRISE_KEY is required outside the dev server (App Check)");
  }
  const app = initializeApp({
    apiKey: env.VITE_FB_API_KEY,
    authDomain: env.VITE_FB_AUTH_DOMAIN,
    projectId: env.VITE_FB_PROJECT_ID,
    appId: env.VITE_FB_APP_ID,
  });
  initializeAppCheck(app, {
    // In dev the debug provider takes over, so the site key is unused there.
    provider: new ReCaptchaEnterpriseProvider(siteKey || "unused-in-dev"),
    isTokenAutoRefreshEnabled: true,
  });
  ai = getAI(app, { backend: new GoogleAIBackend() });
  log(`Firebase initialised for project ${env.VITE_FB_PROJECT_ID}; App Check debug mode: ${appCheckDebug}`);
} else {
  log("No Firebase config in .env.local: only step 1 (raw Prompt API) will work.", "bad");
}

function model(mode: InferenceMode, json: boolean) {
  if (!ai) throw new Error("Firebase not configured");
  return getGenerativeModel(ai, {
    mode,
    onDeviceParams: json ? { promptOptions: { responseConstraint: spanSchema } } : undefined,
    inCloudParams: {
      model: CLOUD_MODEL,
      generationConfig: json ? { responseMimeType: "application/json", responseSchema: spanSchema } : undefined,
    },
  });
}

async function run(label: string, mode: InferenceMode, json: boolean): Promise<void> {
  log(`${label}: sending…`);
  const t0 = performance.now();
  try {
    const result = await model(mode, json).generateContent(json ? DETECT_PROMPT : "Reply with the single word: ready");
    const ms = Math.round(performance.now() - t0);
    const r = result.response as typeof result.response & { inferenceSource?: string };
    log(`${label}: ok in ${ms} ms, inferenceSource=${r.inferenceSource ?? "(field missing)"}`, "ok");
    log(r.text());
  } catch (e) {
    log(`${label}: FAILED after ${Math.round(performance.now() - t0)} ms: ${errText(e)}`, "bad");
  }
}

type LM = {
  availability(opts?: unknown): Promise<string>;
  params?: () => Promise<unknown>;
};

document.getElementById("raw")!.onclick = async () => {
  const lm = (self as unknown as { LanguageModel?: LM }).LanguageModel;
  log(`UA: ${navigator.userAgent}`);
  log(`'LanguageModel' in self: ${Boolean(lm)}; secure context: ${isSecureContext}`, lm ? "ok" : "bad");
  if (!lm) return;
  try {
    const a = await lm.availability({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    });
    log(`LanguageModel.availability(): ${a}`, a === "available" ? "ok" : "");
  } catch (e) {
    log(`availability() threw: ${errText(e)}`, "bad");
  }
};

document.getElementById("init")!.onclick = async () => {
  try {
    const m = model(InferenceMode.ONLY_ON_DEVICE, false) as unknown as {
      initializeDeviceModel?: (cb: (v: number) => void) => Promise<unknown>;
    };
    if (!m.initializeDeviceModel) {
      log("initializeDeviceModel() is not on this SDK version's model", "bad");
      return;
    }
    log("initializeDeviceModel(): started");
    let last = -1;
    await m.initializeDeviceModel((v) => {
      const pct = Math.floor(v * 100);
      if (pct !== last) { last = pct; log(`download ${pct}%`); }
    });
    log("initializeDeviceModel(): resolved", "ok");
  } catch (e) {
    log(`initializeDeviceModel() failed: ${errText(e)}`, "bad");
  }
};

document.getElementById("device")!.onclick = () => run("ONLY_ON_DEVICE+JSON", InferenceMode.ONLY_ON_DEVICE, true);
document.getElementById("cloud")!.onclick = () => run("ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD, false);
document.getElementById("prefer")!.onclick = () => run("PREFER_ON_DEVICE", InferenceMode.PREFER_ON_DEVICE, false);
document.getElementById("clear")!.onclick = () => { logEl.textContent = ""; };

type RawSession = {
  prompt(input: string, opts?: unknown): Promise<string>;
  clone(): Promise<RawSession>;
  destroy(): void;
};
type RawLM = { create(opts?: unknown): Promise<RawSession> };

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  const out = await fn();
  log(`  ${label}: ${Math.round(performance.now() - t0)} ms`);
  return out;
}

// Separates model load, session creation and generation, to find where the ~18 s per call goes.
document.getElementById("warm")!.onclick = async () => {
  const opts = {
    expectedInputs: [{ type: "text", languages: ["en"] }],
    expectedOutputs: [{ type: "text", languages: ["en"] }],
  };
  try {
    const lm = (self as unknown as { LanguageModel?: RawLM }).LanguageModel;
    if (lm) {
      log("A. Raw Prompt API");
      const s1 = await timed("create() #1", () => lm.create(opts));
      await timed("prompt 'ready' on s1", () => s1.prompt("Reply with the single word: ready"));
      await timed("prompt 'ready' on s1 again", () => s1.prompt("Reply with the single word: ready"));
      const s2 = await timed("create() #2 (model warm)", () => lm.create(opts));
      await timed("prompt detect+JSON on s2", () => s2.prompt(DETECT_PROMPT, { responseConstraint: spanSchema }));
      const s3 = await timed("s2.clone()", () => s2.clone());
      await timed("prompt detect+JSON on clone", () => s3.prompt(DETECT_PROMPT, { responseConstraint: spanSchema }));
      // s1 stays alive until the end so the model is not unloaded between steps.
      s3.destroy(); s2.destroy(); s1.destroy();
    }
    if (ai) {
      log("B. Firebase AI Logic, one reused GenerativeModel (ONLY_ON_DEVICE + JSON)");
      const m = model(InferenceMode.ONLY_ON_DEVICE, true);
      for (let i = 1; i <= 3; i++) {
        const r = await timed(`generateContent #${i}`, () => m.generateContent(DETECT_PROMPT));
        log(`    inferenceSource=${(r.response as { inferenceSource?: string }).inferenceSource}`);
      }
    }
    log("latency run done", "ok");
  } catch (e) {
    log(`latency run failed: ${errText(e)}`, "bad");
  }
};
