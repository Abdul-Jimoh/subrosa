/**
 * Builds what goes to the cloud for a task, and checks what comes back. Pure: no SDK, no network.
 *
 * The only way to get a payload the cloud adapter accepts is `prepareRequest`, which redacts the note (and the
 * clinician's question, if any) with one placeholder map, re-scans the whole prompt with `findLeaks`, and refuses
 * to seal it if anything is found. It also refuses unless the clinician agreed to that exact payload, in every
 * mode: `previewRequest` shows it and gives its digest, and the digest is the consent. Detection misses some
 * identifiers even with the on-device model (5 of 84 on the held-out set), and the leak check only knows what
 * detection found plus the patterns, so reading the exact text is the real safety net.
 */
import type { ModelStatus } from "./detector";
import { redact, rehydrate, type Entity, type Rehydration } from "./placeholders";
import { mergeSpans } from "./merge";
import type { PhiType, Span } from "./types";
import { findLeaks, type Leak } from "./verify";

export const TASKS = ["summary", "discharge-letter", "patient-explanation", "problem-list", "question"] as const;
export type Task = (typeof TASKS)[number];

/** Default instructions per task. Remote Config may replace these; it can never replace PLACEHOLDER_RULES. */
export const DEFAULT_TASK_INSTRUCTIONS: Record<Task, string> = {
  summary:
    "Write a concise clinical summary of this note for a colleague: presenting problem, key findings, assessment and plan.",
  "discharge-letter":
    "Draft a discharge letter to the patient's primary care physician from this note: reason for admission, course, " +
    "diagnoses, medications on discharge, follow-up. Write (to complete) where the note lacks something a letter needs.",
  "patient-explanation":
    "Explain this note to the patient in plain, warm language a 12-year-old could follow. Address the patient as " +
    "\"you\", explain any medical terms, and end with what happens next.",
  "problem-list":
    "Write a problem list from this note: one active problem per line, each with its status and current management.",
  question: "Do what the clinician asks, using only this note. If the note doesn't have what's needed, say so.",
};

/** Fixed in code: these keep rehydration working and must not be configurable remotely. */
export const PLACEHOLDER_RULES = [
  "You are assisting a clinician. Identifying details in the note have been replaced with placeholders in square",
  "brackets, such as [NAME_1], [DATE_2] or [LOCATION_1]. Each placeholder stands for one real value, and the same",
  "placeholder always means the same thing.",
  "- Whenever you refer to one of those values, copy its placeholder exactly, brackets and number included.",
  "- Never invent placeholders, and never guess, describe or fill in what a placeholder stands for.",
  "- Don't mention that the note contains placeholders.",
  "- Use only facts in the note. Write plain text; simple headings and hyphen lists are fine, no tables.",
].join("\n");

export interface PrepareInput {
  task: Task;
  note: string;
  /** Spans from `detect(note)`, plus any the clinician added with `addManualSpans`. */
  noteSpans: Span[];
  /** Required for the "question" task. It is redacted with the same map as the note. */
  question?: string;
  questionSpans?: Span[];
  /** How the note (and question) were checked: anything but "complete" means the on-device model didn't see all of it. */
  detection: ModelStatus;
  /**
   * The `digest` of the preview the clinician read and agreed to send. Required in every mode. Consent is bound to
   * that exact text: if anything about the payload changes, the digest no longer matches and the request is refused.
   */
  consentDigest?: string;
  /**
   * Texts the leak check flagged that the clinician confirmed identify no one ("2-3/10"). They are let through,
   * shown in the preview and recorded in the ledger. Compared case-insensitively, whitespace collapsed.
   */
  markedSafe?: string[];
  /** Per-task instruction, from Remote Config or the defaults. */
  instruction?: string;
}

const sealed = new WeakSet<object>();

/** What the cloud adapter sends, exactly. Can only be created by `prepareRequest`. */
export interface SealedPayload {
  readonly task: Task;
  readonly systemInstruction: string;
  readonly prompt: string;
  /** Placeholders present in the prompt, in order of first appearance. */
  readonly placeholders: readonly string[];
  readonly detection: ModelStatus;
  /** True when detection wasn't complete and the clinician agreed to this exact payload. */
  readonly safeModeConsent: boolean;
  readonly markedSafe: readonly string[];
}

export function isSealed(p: unknown): p is SealedPayload {
  return typeof p === "object" && p !== null && sealed.has(p);
}

/** One piece of the note as it will be sent: kept as written, or replaced by a placeholder. */
export interface Segment {
  text: string;
  placeholder?: string;
  type?: PhiType;
}

/** Everything the clinician needs to see before sending. Building it sends nothing and seals nothing. */
export interface Preview {
  systemInstruction: string;
  prompt: string;
  /** Fingerprint of exactly what would be sent; pass it back as `consentDigest` to agree to send it. */
  digest: string;
  /** What the leak check still finds, after `markedSafe`. Sending is refused while this is non-empty. */
  leaks: Leak[];
  /** Flagged texts the clinician let through. */
  markedSafe: string[];
  /** True when the on-device model didn't check everything (safe mode): the preview should say so more strongly. */
  safeMode: boolean;
  /** The note, original text alongside placeholders: the "what would be sent" view. */
  noteSegments: Segment[];
  entities: Entity[];
  redactedNote: string;
  redactedQuestion?: string;
}

export interface PreparedRequest {
  payload: SealedPayload;
  /** The placeholder map. Stays on the device; needed to rehydrate the answer. */
  entities: Entity[];
  redactedNote: string;
  redactedQuestion?: string;
}

export class RequestBlockedError extends Error {
  override name = "RequestBlockedError";
  constructor(
    readonly reason: "leak" | "needs-consent" | "empty" | "no-question",
    message: string,
    readonly leaks: Leak[] = [],
  ) {
    super(message);
  }
}

/** Stops a note or question from closing the note block early or posing as instructions. */
const fence = (s: string) => s.replace(/"""/g, "“““");
const normText = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Builds the payload and runs the leak check without sealing anything. Throws only for an empty note or question. */
export function previewRequest(input: PrepareInput): Preview {
  const { task, note } = input;
  if (!note.trim()) throw new RequestBlockedError("empty", "The note is empty.");
  const question = task === "question" ? (input.question ?? "").trim() : "";
  if (task === "question" && !question) throw new RequestBlockedError("no-question", "Type your request first.");

  // One redaction over note + question, so "Roe" in the question gets the same placeholder as in the note.
  const SEP = "\n\n";
  const combined = question ? note + SEP + question : note;
  const qSpans = question ? (input.questionSpans ?? []).map((s) => shift(s, note.length + SEP.length, input.question!, question)) : [];
  const redaction = redact(combined, [...input.noteSpans, ...qSpans]);
  const cut = redactedOffset(note.length, redaction.spans);
  const redactedNote = redaction.text.slice(0, cut);
  const redactedQuestion = question ? redaction.text.slice(cut + SEP.length) : undefined;

  const instruction = (input.instruction ?? DEFAULT_TASK_INSTRUCTIONS[task]).trim();
  const prompt = [
    instruction,
    redactedQuestion !== undefined ? `\nRequest:\n"""\n${fence(redactedQuestion)}\n"""` : "",
    `\nNote:\n"""\n${fence(redactedNote)}\n"""`,
  ].join("\n");

  // The last gate: every known identifier, and anything the pattern layer recognises, anywhere in what is sent.
  const safe = new Set((input.markedSafe ?? []).map(normText).filter(Boolean));
  const found = findLeaks(prompt, redaction.entities);
  const leaks = found.filter((l) => !safe.has(normText(l.text)));
  const markedSafe = Array.from(new Set(found.filter((l) => safe.has(normText(l.text))).map((l) => l.text)));

  const noteSegments: Segment[] = [];
  let cursor = 0;
  for (const s of redaction.spans) {
    if (s.start >= note.length) break;
    if (s.start > cursor) noteSegments.push({ text: note.slice(cursor, s.start) });
    noteSegments.push({ text: note.slice(s.start, s.end), placeholder: s.placeholder, type: s.type });
    cursor = s.end;
  }
  if (cursor < note.length) noteSegments.push({ text: note.slice(cursor) });

  return {
    systemInstruction: PLACEHOLDER_RULES,
    prompt,
    digest: digestOf(task, input.detection, PLACEHOLDER_RULES, prompt, ...markedSafe),
    leaks,
    markedSafe,
    safeMode: input.detection !== "complete",
    noteSegments,
    entities: redaction.entities,
    redactedNote,
    redactedQuestion,
  };
}

/** Seals the payload only if the leak check is clean and the clinician agreed to this exact text. */
export function prepareRequest(input: PrepareInput): PreparedRequest {
  const preview = previewRequest(input);
  if (preview.leaks.length > 0) {
    throw new RequestBlockedError("leak", `Blocked: ${preview.leaks.length} identifier(s) would still be sent.`, preview.leaks);
  }
  if (input.consentDigest !== preview.digest) {
    throw new RequestBlockedError(
      "needs-consent",
      preview.safeMode
        ? "The on-device model didn't check the whole note, so only the pattern layer did. Read what would be sent and confirm first."
        : "Read what would be sent and confirm first: detection can miss identifiers.",
    );
  }
  const placeholders = Array.from(new Set(Array.from(preview.prompt.matchAll(/\[[A-Z]+(?:_[A-Z]+)*_\d+\]/g), (m) => m[0])))
    .filter((p) => preview.entities.some((e) => e.placeholder === p));
  const payload: SealedPayload = Object.freeze({
    task: input.task,
    systemInstruction: preview.systemInstruction,
    prompt: preview.prompt,
    placeholders: Object.freeze(placeholders),
    detection: input.detection,
    safeModeConsent: preview.safeMode,
    markedSafe: Object.freeze([...preview.markedSafe]),
  });
  sealed.add(payload);
  return { payload, entities: preview.entities, redactedNote: preview.redactedNote, redactedQuestion: preview.redactedQuestion };
}

/** The placeholder type for text the clinician hides by hand: read from its shape, so "00482913" becomes [ID_1], not
 *  [NAME_1]. Words fall back to NAME, the most common thing a pattern can't see. */
export function guessManualType(text: string): PhiType {
  const t = text.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return "EMAIL";
  if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return "URL";
  if (/^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(t)) return "DATE";
  // Postcodes (Canada, UK) and street addresses are places, not IDs.
  if (/^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i.test(t) || /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i.test(t)) return "LOCATION";
  if (/^\d+[A-Z]?\s+[A-Za-z]/.test(t)) return "LOCATION";
  // A phone has short digit groups split by separators: "(312) 555-0142", "+44 20 7946 0958". "20230729-0316" doesn't.
  const digits = t.replace(/\D/g, "").length;
  if (/^\+?\(?\d{1,4}\)?(?:[\s.-]\(?\d{1,4}\)?){2,4}$/.test(t) && digits >= 9 && digits <= 15) return "PHONE";
  // Anything else with a digit in it is a number or code: record numbers, "MRN-1234", "OH-25-0612".
  if (/\d/.test(t)) return "ID";
  return "NAME";
}

/**
 * Every occurrence of `text` in the note (any case, any spacing) as a span the clinician chose to hide. Whole-word
 * matches are preferred, so hiding "Ann" leaves "Annual" alone; when there are none, the text is hidden wherever
 * it appears ("Roe" inside "JaneRoe"), so a hide the clinician asked for never silently does nothing.
 */
export function addManualSpans(note: string, spans: Span[], text: string, type: PhiType): Span[] {
  const body = text.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  if (!body) return spans;
  const toSpans = (re: RegExp): Span[] =>
    Array.from(note.matchAll(re), (m) => ({ start: m.index, end: m.index + m[0].length, type, sources: ["manual"] }));
  let added = toSpans(new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu"));
  if (added.length === 0) added = toSpans(new RegExp(body, "giu"));
  return mergeSpans([...spans, ...added]);
}

/** FNV-1a, two seeds: a fingerprint to bind consent to content, not a security hash. */
function digestOf(...parts: string[]): string {
  const text = parts.join("\u0000");
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0") + text.length.toString(16);
}

/** Moves a question span into combined-text coordinates, accounting for the trim. */
function shift(s: Span, base: number, raw: string, trimmed: string): Span {
  const lead = raw.indexOf(trimmed);
  const start = s.start - lead;
  const end = s.end - lead;
  if (start < 0 || end > trimmed.length) throw new Error("question span outside the trimmed question");
  return { ...s, start: base + start, end: base + end };
}

/** Where `offset` in the original text lands in the redacted text (offset must not be inside a span). */
function redactedOffset(offset: number, spans: Array<{ start: number; end: number; redactedStart: number; redactedEnd: number }>): number {
  let delta = 0;
  for (const s of spans) {
    if (s.end <= offset) delta += s.redactedEnd - s.redactedStart - (s.end - s.start);
  }
  return offset + delta;
}

export interface Integrity {
  /** Placeholders sent that the answer doesn't use. Often fine (a summary can drop a phone number). */
  missing: string[];
  /** Bracketed placeholders the answer uses that were never sent: invented by the cloud model, left as written. */
  invented: string[];
  /** Sent placeholders the answer wrote in a bent form ("[Name 1]"), restored anyway. */
  altered: string[];
}

export interface CompletedRequest {
  rehydration: Rehydration;
  integrity: Integrity;
}

/** Fills the placeholders back in, on the device, and reports how faithfully the cloud kept them. */
export function completeRequest(prepared: PreparedRequest, answer: string): CompletedRequest {
  const rehydration = rehydrate(answer, prepared.entities);
  const used = new Set(rehydration.restored.map((r) => r.placeholder));
  return {
    rehydration,
    integrity: {
      missing: prepared.payload.placeholders.filter((p) => !used.has(p)),
      invented: Array.from(new Set(rehydration.unknown)),
      altered: Array.from(new Set(rehydration.altered)),
    },
  };
}
