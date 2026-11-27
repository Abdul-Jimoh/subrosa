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
      generateContent: async (prompt: string) => {
        sdk.ledgerAtSend.push(ledgerRef?.list()[0]?.outcome ?? "none");
        sdk.prompts.push(prompt);
        if (sdk.fail) throw new Error("HTTP 429 quota");
        return { response: { inferenceSource: sdk.source, text: () => sdk.chunks.join("") } };
      },
    };
  },
}));

const { createCloudRunner, CloudTaskError } = await import("../src/ai/cloud");
const { Ledger } = await import("../src/core/ledger");
const { prepareRequest, previewRequest, PLACEHOLDER_RULES } = await import("../src/core/request");
const { DEFAULT_SETTINGS } = await import("../src/ai/settings");

const NOTE = "Patient Jane Roe has chest pain.";
const prepared = () => {
  const input = {
    task: "summary" as const,
    note: NOTE,
    noteSpans: [{ start: 8, end: 16, type: "NAME" as const, sources: ["model" as const] }],
    detection: "complete" as const,
  };
  return prepareRequest({ ...input, consentDigest: previewRequest(input).digest });
};

beforeEach(() => {
  Object.assign(sdk, { params: [], prompts: [], ledgerAtSend: [], source: "in_cloud", fail: false });
});

describe("cloud runner", () => {
  it("sends the sealed prompt in cloud-only mode, logged before sending, and rehydrates on return", async () => {
    const ledger = new Ledger(undefined);
    ledgerRef = ledger;
    const seen: string[] = [];
    const r = await createCloudRunner({} as never, ledger).run(prepared(), DEFAULT_SETTINGS, { onText: (t) => seen.push(t) });
    const p = prepared();
    expect(sdk.params[0]).toMatchObject({ mode: "only_in_cloud", inCloudParams: { model: DEFAULT_SETTINGS.model } });
    // Exactly the sealed text, and exactly what the ledger shows: nothing added on the way out.
    expect((sdk.params[0] as { inCloudParams: { systemInstruction: string } }).inCloudParams.systemInstruction).toBe(PLACEHOLDER_RULES);
    expect(sdk.prompts[0]).toBe(p.payload.prompt);
    expect(ledger.list()[0]!.sent).toMatchObject({ prompt: sdk.prompts[0], systemInstruction: PLACEHOLDER_RULES });
    expect(sdk.prompts[0]).not.toContain("Jane");
    expect(sdk.ledgerAtSend).toEqual(["sending"]);
    expect(seen).toEqual(["[NAME_1] has chest pain."]);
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
