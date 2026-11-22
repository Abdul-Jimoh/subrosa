/**
 * On-device identifier detection through Firebase AI Logic in ONLY_ON_DEVICE mode.
 *
 * ONLY_ON_DEVICE alone is not enough. When the browser has no `LanguageModel` global (Firefox, Safari, older
 * Chrome), firebase 13.4.0 creates no device adapter and quietly calls the cloud model instead
 * (`callCloudOrDevice`: `if (!chromeAdapter) return inCloudCall()`). For Subrosa that would send the raw note to
 * the cloud. So every call is gated on Chrome itself reporting the model "available" BEFORE the SDK is called. The
 * `inferenceSource` check after the call stays as a second line of defence.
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

/** Asks Chrome directly whether a local model can run here. Never throws. */
export async function deviceAvailability(): Promise<DeviceAvailability> {
  const lm = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
  if (!lm || typeof lm.availability !== "function") return "unavailable";
  try {
    const a = await lm.availability(LANGUAGE_OPTIONS);
    return a === "available" || a === "downloadable" || a === "downloading" ? a : "unavailable";
  } catch {
    return "unavailable";
  }
}

export class DeviceModelUnavailableError extends Error {
  override name = "DeviceModelUnavailableError";
  constructor(readonly availability: DeviceAvailability) {
    super(`on-device model is ${availability}; the note was not sent anywhere`);
  }
}

export interface OnDeviceDetector {
  /** Must be called from a user gesture the first time, because it may start the model download. */
  init(onProgress?: (fraction: number) => void): Promise<void>;
  detectChunk: ChunkDetector;
}

export function createOnDeviceDetector(ai: AI): OnDeviceDetector {
  // Created lazily and only after the availability gate, and then kept for the life of the page: the SDK keeps
  // its previous session inside the instance, which keeps Chrome's model loaded between calls.
  let model: GenerativeModel | undefined;
  const getModel = () =>
    (model ??= getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: LANGUAGE_OPTIONS,
        promptOptions: { responseConstraint: DETECTION_SCHEMA },
      },
    }));

  return {
    async init(onProgress) {
      // "downloadable" and "downloading" are fine here: init is what fetches the model.
      const a = await deviceAvailability();
      if (a === "unavailable") throw new DeviceModelUnavailableError(a);
      await getModel().initializeDeviceModel(onProgress);
    },
    async detectChunk(chunk) {
      const a = await deviceAvailability();
      if (a !== "available") throw new DeviceModelUnavailableError(a);
      const result = await getModel().generateContent(detectionPrompt(chunk));
      const source = (result.response as { inferenceSource?: string }).inferenceSource;
      if (source !== InferenceSource.ON_DEVICE) {
        throw new Error(`detection ran with inferenceSource=${source ?? "unknown"}, expected on_device`);
      }
      return parseFindings(result.response.text());
    },
  };
}
