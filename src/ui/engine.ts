/**
 * The interface's link to the core. Nothing here decides what leaves the device: that is prepareRequest (leak gate,
 * consent digest) and the cloud runner (sealed payloads only, ledger first). This file only wires them to React.
 */
import { createCloudRunner, type CloudResult } from "../ai/cloud";
import { createOnDeviceDetector, deviceAvailability, type DeviceAvailability, type OnDeviceDetector } from "../ai/ondevice";
import { DEFAULT_SETTINGS, loadSettings, type CloudSettings } from "../ai/settings";
import { detect, type Detection } from "../core/detector";
import { blockedEntry, Ledger, type LedgerEntry } from "../core/ledger";
import { prepareRequest, type PrepareInput } from "../core/request";
import { ConfigError, initFirebase, signInAnonymouslyIfPossible, type FirebaseHandles } from "../firebase";

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export const ledger = new Ledger(safeStorage());
const LEDGER_EVENT = "subrosa:ledger";
export const notifyLedger = () => window.dispatchEvent(new Event(LEDGER_EVENT));
export function onLedgerChange(cb: () => void): () => void {
  window.addEventListener(LEDGER_EVENT, cb);
  return () => window.removeEventListener(LEDGER_EVENT, cb);
}
export const ledgerEntries = (): LedgerEntry[] => ledger.list();

let handles: FirebaseHandles | undefined;
let configError: string | undefined;
export function firebase(): { handles?: FirebaseHandles; error?: string } {
  if (handles || configError) return { handles, error: configError };
  try {
    handles = initFirebase();
  } catch (e) {
    configError = e instanceof ConfigError ? e.message : `Firebase could not start: ${e instanceof Error ? e.message : String(e)}`;
  }
  return { handles, error: configError };
}

let settingsPromise: Promise<CloudSettings> | undefined;
/** Anonymous sign-in, then Remote Config. Both fail soft; neither sees any note text. */
export function settings(): Promise<CloudSettings> {
  const fb = firebase().handles;
  if (!fb) return Promise.resolve(DEFAULT_SETTINGS);
  settingsPromise ??= signInAnonymouslyIfPossible(fb.app).then(() => loadSettings(fb.app));
  return settingsPromise;
}

export { deviceAvailability, type DeviceAvailability };

let detector: OnDeviceDetector | undefined;
let detectorReady = false;
/** Starts (or downloads) Chrome's local model. Must run from a click. */
export async function prepareDevice(onProgress?: (f: number) => void): Promise<void> {
  const fb = firebase().handles;
  if (!fb) throw new Error(configError ?? "Firebase is not configured.");
  detector ??= createOnDeviceDetector(fb.ai);
  await detector.init(onProgress);
  detectorReady = true;
}
export const deviceReady = () => detectorReady;

/**
 * Detects identifiers. Uses the on-device model only when Chrome reports it available and it has been started;
 * otherwise the pattern layer alone (safe mode). The cloud is never asked to detect.
 */
export async function detectText(
  text: string,
  opts: { useModel: boolean; onProgress?: (done: number, total: number) => void; signal?: AbortSignal },
): Promise<Detection> {
  const model = opts.useModel && detector && detectorReady ? detector.detectChunk : undefined;
  return detect(text, {
    model,
    signal: opts.signal,
    onProgress: (p) => opts.onProgress?.(p.chunksDone, p.chunkCount),
  });
}

/** Seals (leak gate + consent check) and sends. Blocked requests are logged without text. */
export async function send(input: PrepareInput, cloud: CloudSettings): Promise<CloudResult> {
  let prepared;
  try {
    prepared = prepareRequest(input);
  } catch (e) {
    ledger.add(blockedEntry(input.task, input.detection, e instanceof Error ? e.message : String(e)));
    notifyLedger();
    throw e;
  }
  const fb = firebase().handles;
  if (!fb) throw new Error(configError ?? "Firebase is not configured.");
  try {
    return await createCloudRunner(fb.ai, ledger).run(prepared, cloud);
  } finally {
    notifyLedger();
  }
}
