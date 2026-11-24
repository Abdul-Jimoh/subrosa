/**
 * Cloud task settings: which Gemini model, how it samples, and the per-task instructions. Remote Config can change
 * them without a redeploy; every value is validated and falls back to the default. Remote Config can't touch the
 * placeholder rules or anything that decides what leaves the device (see core/request.ts).
 */
import type { FirebaseApp } from "firebase/app";
import { DEFAULT_TASK_INSTRUCTIONS, TASKS, type Task } from "../core/request";

export interface CloudSettings {
  model: string;
  temperature: number;
  maxOutputTokens: number;
  instructions: Record<Task, string>;
  /** Where the values came from, for the ledger and the About panel. */
  source: "defaults" | "remote-config";
}

export const DEFAULT_SETTINGS: CloudSettings = {
  model: "gemini-3.5-flash-lite",
  temperature: 0.3,
  maxOutputTokens: 2048,
  instructions: DEFAULT_TASK_INSTRUCTIONS,
  source: "defaults",
};

/** Remote Config parameter names. */
export const RC_KEYS = {
  model: "cloud_model",
  temperature: "cloud_temperature",
  maxOutputTokens: "cloud_max_output_tokens",
  instructions: "task_instructions_json",
} as const;

const MAX_INSTRUCTION = 1500;

/** Turns raw Remote Config strings into settings, keeping the default for anything missing or invalid. */
export function parseSettings(raw: Partial<Record<string, string>>): CloudSettings {
  const out: CloudSettings = { ...DEFAULT_SETTINGS, instructions: { ...DEFAULT_SETTINGS.instructions } };
  let changed = false;

  const model = raw[RC_KEYS.model]?.trim();
  if (model && /^gemini-[a-z0-9][a-z0-9.-]{0,60}$/.test(model)) {
    out.model = model;
    changed ||= model !== DEFAULT_SETTINGS.model;
  }
  const t = Number(raw[RC_KEYS.temperature]);
  if (raw[RC_KEYS.temperature]?.trim() && Number.isFinite(t) && t >= 0 && t <= 1) {
    out.temperature = t;
    changed ||= t !== DEFAULT_SETTINGS.temperature;
  }
  const n = Number(raw[RC_KEYS.maxOutputTokens]);
  if (Number.isInteger(n) && n >= 256 && n <= 8192) {
    out.maxOutputTokens = n;
    changed ||= n !== DEFAULT_SETTINGS.maxOutputTokens;
  }
  const json = raw[RC_KEYS.instructions]?.trim();
  if (json) {
    try {
      const obj: unknown = JSON.parse(json);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        for (const task of TASKS) {
          const v = (obj as Record<string, unknown>)[task];
          if (typeof v === "string" && v.trim() && v.length <= MAX_INSTRUCTION) {
            out.instructions[task] = v.trim();
            changed ||= v.trim() !== DEFAULT_SETTINGS.instructions[task];
          }
        }
      }
    } catch {
      /* invalid JSON: keep the defaults */
    }
  }
  out.source = changed ? "remote-config" : "defaults";
  return out;
}

/**
 * Fetches Remote Config once, with a short timeout. Any failure (offline, not configured, blocked) gives the
 * defaults: settings never block a request. Nothing about the note is sent; Remote Config only reads.
 */
export async function loadSettings(app: FirebaseApp, timeoutMs = 4000): Promise<CloudSettings> {
  try {
    const rc = await import("firebase/remote-config");
    const config = rc.getRemoteConfig(app);
    config.settings.fetchTimeoutMillis = timeoutMs;
    config.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
    await rc.fetchAndActivate(config);
    const all = rc.getAll(config);
    const raw: Record<string, string> = {};
    for (const key of Object.values(RC_KEYS)) {
      const v = all[key];
      if (v && v.getSource() === "remote") raw[key] = v.asString();
    }
    return parseSettings(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
}
