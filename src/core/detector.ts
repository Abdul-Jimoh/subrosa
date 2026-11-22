/**
 * Runs detection on a note: the pattern layer first (instant), then the on-device model chunk by chunk, then the
 * merge. The model is injected, so this file has no SDK dependency and no path to the network. If the model is
 * missing or fails on a chunk, the result says so; the caller decides what to do, and the cloud is never asked.
 */
import { chunkText } from "./chunk";
import { locateFindings } from "./locate";
import { mergeSpans } from "./merge";
import { detectPatterns } from "./patterns";
import type { ModelFinding, Span } from "./types";

/** Returns findings for one chunk of a note. Implemented with Firebase AI Logic in ONLY_ON_DEVICE mode. */
export type ChunkDetector = (chunk: string) => Promise<ModelFinding[]>;

export type ModelStatus =
  | "complete" // every chunk went through the on-device model
  | "partial" // some chunks failed; those parts are covered by the pattern layer only
  | "failed" // a model was given but every chunk failed: pattern layer only, and the caller must say so
  | "not-used"; // no model was given: pattern layer only, by design (safe mode)

export interface Detection {
  spans: Span[];
  modelStatus: ModelStatus;
  chunkCount: number;
  chunkErrors: Array<{ index: number; message: string }>;
  /** Everything the model returned, before locating: for diagnostics and the evaluation. */
  findings: ModelFinding[];
  /** Model findings that don't appear in the note. */
  unlocated: ModelFinding[];
  timings: { patternsMs: number; modelMs: number };
}

export interface DetectOptions {
  model?: ChunkDetector;
  maxChunkChars?: number;
  /** Called after the pattern layer and after each chunk, with the merged spans so far. */
  onProgress?: (p: { spans: Span[]; chunksDone: number; chunkCount: number }) => void;
  signal?: AbortSignal;
}

export async function detect(note: string, opts: DetectOptions = {}): Promise<Detection> {
  const t0 = performance.now();
  const patternSpans = detectPatterns(note);
  const patternsMs = performance.now() - t0;
  const patternMerged = mergeSpans(patternSpans);
  // The model gets the original text. Masking structured identifiers with [PHONE_1]-style tags first was tried
  // (2026-11-22): Gemini Nano echoed the tag and type names back as findings and missed real names. The reply is
  // kept short instead by asking only for the types patterns can't find (see prompt.ts).
  const chunks = opts.model ? chunkText(note, opts.maxChunkChars) : [];
  opts.onProgress?.({ spans: patternMerged, chunksDone: 0, chunkCount: chunks.length });

  const findings: ModelFinding[] = [];
  const chunkErrors: Detection["chunkErrors"] = [];
  const t1 = performance.now();
  for (const [index, chunk] of chunks.entries()) {
    opts.signal?.throwIfAborted();
    try {
      findings.push(...(await opts.model!(chunk.text)));
    } catch (e) {
      chunkErrors.push({ index, message: e instanceof Error ? e.message : String(e) });
    }
    const located = locateFindings(note, findings);
    opts.onProgress?.({
      spans: mergeSpans([...patternSpans, ...located.spans]),
      chunksDone: index + 1,
      chunkCount: chunks.length,
    });
  }
  const modelMs = performance.now() - t1;

  // Names found by patterns ("Ms. Roe") spread to every other use of the name, exactly like model findings, so
  // safe mode also catches the "Roe" in "her daughter Mira Roe".
  const patternNames: ModelFinding[] = patternMerged
    .filter((s) => s.type === "NAME")
    .map((s) => ({ text: note.slice(s.start, s.end), type: "NAME" }));
  const located = locateFindings(note, [...patternNames, ...findings]);
  const modelStatus: ModelStatus = !opts.model
    ? "not-used"
    : chunkErrors.length === 0
      ? "complete"
      : chunkErrors.length === chunks.length
        ? "failed"
        : "partial";
  return {
    spans: mergeSpans([...patternSpans, ...located.spans]),
    modelStatus,
    chunkCount: chunks.length,
    chunkErrors,
    findings,
    unlocated: located.unlocated,
    timings: { patternsMs, modelMs },
  };
}
