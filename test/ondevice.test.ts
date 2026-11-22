// The gate in front of the SDK: without Chrome's local model, the note must never reach the SDK (which would
// silently call the cloud). The SDK is replaced by a recorder, so nothing here touches the network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let replySource = "on_device";

vi.mock("firebase/ai", () => ({
  InferenceMode: { ONLY_ON_DEVICE: "only_on_device" },
  InferenceSource: { ON_DEVICE: "on_device", IN_CLOUD: "in_cloud" },
  getGenerativeModel: () => ({
    initializeDeviceModel: async () => void calls.push("init"),
    generateContent: async (prompt: string) => {
      calls.push(prompt);
      return {
        response: { inferenceSource: replySource, text: () => '{"findings":[{"text":"Mira Roe","type":"NAME"}]}' },
      };
    },
  }),
}));

const { createOnDeviceDetector, DeviceModelUnavailableError } = await import("../src/ai/ondevice");
const NOTE = "Daughter Mira Roe visited.";
const fakeAi = {} as never;
const g = globalThis as { LanguageModel?: unknown };

beforeEach(() => {
  calls.length = 0;
  replySource = "on_device";
});
afterEach(() => {
  delete g.LanguageModel;
});

describe("on-device detector gate", () => {
  it("never calls the SDK when the browser has no LanguageModel (Firefox, Safari)", async () => {
    delete g.LanguageModel;
    const d = createOnDeviceDetector(fakeAi);
    await expect(d.detectChunk(NOTE)).rejects.toBeInstanceOf(DeviceModelUnavailableError);
    await expect(d.init()).rejects.toBeInstanceOf(DeviceModelUnavailableError);
    expect(calls).toEqual([]);
  });

  it.each(["unavailable", "downloadable", "downloading"])("never calls the SDK when Chrome says %s", async (a) => {
    g.LanguageModel = { availability: async () => a };
    await expect(createOnDeviceDetector(fakeAi).detectChunk(NOTE)).rejects.toBeInstanceOf(DeviceModelUnavailableError);
    expect(calls).toEqual([]);
  });

  it("treats a throwing availability() as unavailable", async () => {
    g.LanguageModel = { availability: async () => { throw new Error("boom"); } };
    await expect(createOnDeviceDetector(fakeAi).detectChunk(NOTE)).rejects.toBeInstanceOf(DeviceModelUnavailableError);
    expect(calls).toEqual([]);
  });

  it("detects when Chrome reports the model available", async () => {
    g.LanguageModel = { availability: async () => "available" };
    expect(await createOnDeviceDetector(fakeAi).detectChunk(NOTE)).toEqual([{ text: "Mira Roe", type: "NAME" }]);
    expect(calls).toHaveLength(1);
  });

  it("rejects a reply the SDK reports as served from the cloud", async () => {
    g.LanguageModel = { availability: async () => "available" };
    replySource = "in_cloud";
    await expect(createOnDeviceDetector(fakeAi).detectChunk(NOTE)).rejects.toThrow(/inferenceSource=in_cloud/);
  });
});
