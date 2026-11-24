// The cloud adapter: only sealed payloads, ONLY_IN_CLOUD, and a ledger entry before anything leaves. The SDK is
// replaced by a recorder, so nothing here touches the network.
import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = {
  params: [] as unknown[],
  prompts: [] as string[],
  ledgerAtSend: [] as string[],
  source: "in_cloud",
  chunks: ["[NAME_1] has ", "chest pain."],
  fail: false,
};
let ledgerRef: { list(): Array<{ outcome: string }> } | undefined;

vi.mock("firebase/ai", () => ({
  InferenceMode: { ONLY_IN_CLOUD: "only_in_cloud" },
  InferenceSource: { ON_DEVICE: "on_device", IN_CLOUD: "in_cloud" },
  getGenerativeModel: (_ai: unknown, params: unknown) => {
    sdk.params.push(params);
    return {
      generateContentStream: async (prompt: string) => {
        sdk.ledgerAtSend.push(ledgerRef?.list()[0]?.outcome ?? "none");
        sdk.prompts.push(prompt);
        if (sdk.fail) throw new Error("HTTP 429 quota");
        return {
          stream: (async function* () {
            for (const c of sdk.chunks) yield { text: () => c };
          })(),
          response: Promise.resolve({ inferenceSource: sdk.source }),
        };
      },
    };
  },
}));

const { createCloudRunner, CloudTaskError } = await import("../src/ai/cloud");
const { Ledger } = await import("../src/core/ledger");
const { prepareRequest } = await import("../src/core/request");
const { DEFAULT_SETTINGS } = await import("../src/ai/settings");

const NOTE = "Patient Jane Roe has chest pain.";
const prepared = () =>
  prepareRequest({
    task: "summary",
    note: NOTE,
    noteSpans: [{ start: 8, end: 16, type: "NAME", sources: ["model"] }],
    detection: "complete",
  });

beforeEach(() => {
  Object.assign(sdk, { params: [], prompts: [], ledgerAtSend: [], source: "in_cloud", fail: false });
});

describe("cloud runner", () => {
  it("sends the sealed prompt in cloud-only mode, logged before sending, and rehydrates on return", async () => {
    const ledger = new Ledger(undefined);
    ledgerRef = ledger;
    const seen: string[] = [];
    const r = await createCloudRunner({} as never, ledger).run(prepared(), DEFAULT_SETTINGS, { onText: (t) => seen.push(t) });
    expect(sdk.params[0]).toMatchObject({ mode: "only_in_cloud", inCloudParams: { model: DEFAULT_SETTINGS.model } });
    expect(sdk.prompts[0]).not.toContain("Jane");
    expect(sdk.ledgerAtSend).toEqual(["sending"]);
    expect(seen).toEqual(["[NAME_1] has ", "[NAME_1] has chest pain."]);
    expect(r.rehydration.text).toBe("Jane Roe has chest pain.");
    expect(ledger.list()[0]).toMatchObject({ outcome: "sent", inferenceSource: "in_cloud", received: "[NAME_1] has chest pain." });
  });

  it("refuses a payload that didn't come from prepareRequest, without calling the SDK", async () => {
    const p = prepared();
    const forged = { ...p, payload: { ...p.payload, prompt: NOTE } };
    await expect(createCloudRunner({} as never, new Ledger(undefined)).run(forged, DEFAULT_SETTINGS)).rejects.toBeInstanceOf(CloudTaskError);
    expect(sdk.prompts).toEqual([]);
  });

  it("marks the entry failed when the call fails", async () => {
    sdk.fail = true;
    const ledger = new Ledger(undefined);
    await expect(createCloudRunner({} as never, ledger).run(prepared(), DEFAULT_SETTINGS)).rejects.toThrow(/429/);
    expect(ledger.list()[0]).toMatchObject({ outcome: "failed" });
    expect(ledger.list()[0]!.sent?.prompt).toContain("[NAME_1]");
  });

  it("rejects an answer that didn't come from the cloud, and says so in the ledger", async () => {
    sdk.source = "on_device";
    const ledger = new Ledger(undefined);
    await expect(createCloudRunner({} as never, ledger).run(prepared(), DEFAULT_SETTINGS)).rejects.toThrow(/in_cloud/);
    expect(ledger.list()[0]).toMatchObject({ outcome: "failed" });
  });
});
