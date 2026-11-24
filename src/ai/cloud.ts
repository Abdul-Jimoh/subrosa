/**
 * Runs a task on Gemini in the cloud through Firebase AI Logic (ONLY_IN_CLOUD, one non-streamed call). It accepts only a payload sealed by
 * `prepareRequest`, which has passed the leak check, and it records the request in the ledger BEFORE sending, so the
 * ledger can't miss anything that left. App Check (set up in firebase.ts) guards the call.
 */
import { getGenerativeModel, InferenceMode, InferenceSource, type AI } from "firebase/ai";
import { Ledger, sendingEntry } from "../core/ledger";
import { completeRequest, isSealed, type CompletedRequest, type PreparedRequest } from "../core/request";
import type { CloudSettings } from "./settings";

export class CloudTaskError extends Error {
  override name = "CloudTaskError";
}

export interface CloudResult extends CompletedRequest {
  /** The answer exactly as it came back, with placeholders. */
  raw: string;
  model: string;
  inferenceSource: string;
  durationMs: number;
  ledgerId: string;
}

export interface CloudRunner {
  run(prepared: PreparedRequest, settings: CloudSettings, opts?: { onText?: (rawSoFar: string) => void }): Promise<CloudResult>;
}

export function createCloudRunner(ai: AI, ledger: Ledger): CloudRunner {
  return {
    async run(prepared, settings, opts = {}) {
      const { payload } = prepared;
      if (!isSealed(payload)) throw new CloudTaskError("refusing to send a payload that didn't come from prepareRequest");

      const model = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: {
          model: settings.model,
          systemInstruction: payload.systemInstruction,
          generationConfig: { temperature: settings.temperature, maxOutputTokens: settings.maxOutputTokens },
        },
      });

      const entry = sendingEntry(payload, settings.model);
      ledger.add(entry);
      const t0 = performance.now();
      try {
        // Not streamed: with firebase 13.4.0 the streamed reply from the cloud failed to parse at the end of every
        // live run (2026-11-24, "AI/parse-failed"), losing the answer. A plain call worked in phase 0.
        const { response } = await model.generateContent(payload.prompt);
        const raw = response.text();
        opts.onText?.(raw);
        const source = (response as { inferenceSource?: string }).inferenceSource ?? "unknown";
        if (source !== InferenceSource.IN_CLOUD) {
          // Not a privacy problem (the payload is redacted), but the ledger must not claim something it can't show.
          throw new CloudTaskError(`task ran with inferenceSource=${source}, expected in_cloud`);
        }
        const durationMs = Math.round(performance.now() - t0);
        const done = completeRequest(prepared, raw);
        ledger.update(entry.id, { outcome: "sent", inferenceSource: source, received: raw, integrity: done.integrity, durationMs });
        return { ...done, raw, model: settings.model, inferenceSource: source, durationMs, ledgerId: entry.id };
      } catch (e) {
        const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        ledger.update(entry.id, { outcome: "failed", reason: message.slice(0, 500), durationMs: Math.round(performance.now() - t0) });
        throw e instanceof CloudTaskError ? e : new CloudTaskError(message);
      }
    },
  };
}
