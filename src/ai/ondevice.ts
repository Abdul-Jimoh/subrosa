/**
 * On-device identifier detection through Firebase AI Logic. ONLY_ON_DEVICE is the point: if Chrome's local model
 * is missing, the SDK throws instead of falling back to the cloud, because sending a raw note to the cloud would
 * be the very leak Subrosa exists to prevent.
 */
import { getGenerativeModel, InferenceMode, InferenceSource, type AI, type GenerativeModel } from "firebase/ai";
import type { ChunkDetector } from "../core/detector";
import { DETECTION_SCHEMA, detectionPrompt, parseFindings } from "../core/prompt";

export type DeviceAvailability = "available" | "downloadable" | "downloading" | "unavailable";

const LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

type LanguageModelGlobal = { availability(opts: unknown): Promise<string> };

/** Asks Chrome directly, before any SDK call, whether a local model can run here. Never throws. */
export async function deviceAvailability(): Promise<DeviceAvailability> {
  const lm = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
  if (!lm) return "unavailable";
  try {
    const a = await lm.availability(LANGUAGE_OPTIONS);
    return a === "available" || a === "downloadable" || a === "downloading" ? a : "unavailable";
  } catch {
    return "unavailable";
  }
}

export interface OnDeviceDetector {
  /** Must be called from a user gesture the first time, because it may start the model download. */
  init(onProgress?: (fraction: number) => void): Promise<void>;
  detectChunk: ChunkDetector;
}

export function createOnDeviceDetector(ai: AI): OnDeviceDetector {
  // One GenerativeModel for the life of the page: the SDK keeps its previous session alive inside the instance,
  // which keeps Chrome's model loaded between calls. A new instance per call reloads the model every time.
  const model: GenerativeModel = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: LANGUAGE_OPTIONS,
      promptOptions: { responseConstraint: DETECTION_SCHEMA },
    },
  });

  return {
    init: (onProgress) => model.initializeDeviceModel(onProgress),
    async detectChunk(chunk) {
      const result = await model.generateContent(detectionPrompt(chunk));
      // Defence in depth: ONLY_ON_DEVICE should make this impossible, but a raw note must never be processed in
      // the cloud, so a cloud-sourced reply is treated as a failure rather than used.
      const source = (result.response as { inferenceSource?: string }).inferenceSource;
      if (source !== InferenceSource.ON_DEVICE) {
        throw new Error(`detection ran with inferenceSource=${source ?? "unknown"}, expected on_device`);
      }
      return parseFindings(result.response.text());
    },
  };
}
