/**
 * Builds what goes to the cloud for a task, and checks what comes back. Pure: no SDK, no network.
 *
 * The only way to get a payload the cloud adapter accepts is `prepareRequest`, which redacts the note (and the
 * clinician's question, if any) with one placeholder map, re-scans the whole prompt with `findLeaks`, and refuses
 * to seal it if anything is found. Unless the on-device model checked the whole note, it also refuses without the
 * clinician's explicit consent (safe mode).
 */
import type { ModelStatus } from "./detector";
import { redact, rehydrate, type Entity, type Rehydration } from "./placeholders";
import type { Span } from "./types";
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
  question: "Answer the clinician's question using only this note. If the note doesn't say, say so.",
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
  /** Spans from `detect(note)`. */
  noteSpans: Span[];
  /** Required for the "question" task. It is redacted with the same map as the note. */
  question?: string;
  questionSpans?: Span[];
  /** How the note (and question) were checked: anything but "complete" means the on-device model didn't see all of it. */
  detection: ModelStatus;
  /** The clinician's explicit go-ahead to send text checked by the pattern layer only. */
  safeModeConsent?: boolean;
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
  readonly safeModeConsent: boolean;
}

export function isSealed(p: unknown): p is SealedPayload {
  return typeof p === "object" && p !== null && sealed.has(p);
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

export function prepareRequest(input: PrepareInput): PreparedRequest {
  const { task, note } = input;
  if (!note.trim()) throw new RequestBlockedError("empty", "The note is empty.");
  const question = task === "question" ? (input.question ?? "").trim() : "";
  if (task === "question" && !question) throw new RequestBlockedError("no-question", "Type a question first.");
  if (input.detection !== "complete" && input.safeModeConsent !== true) {
    throw new RequestBlockedError(
      "needs-consent",
      "The on-device model didn't check the whole note, so only the pattern layer did. Review what would be sent and confirm first.",
    );
  }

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
    redactedQuestion !== undefined ? `\nQuestion:\n"""\n${fence(redactedQuestion)}\n"""` : "",
    `\nNote:\n"""\n${fence(redactedNote)}\n"""`,
  ].join("\n");

  // The last gate: every known identifier, and anything the pattern layer recognises, anywhere in what is sent.
  const leaks = findLeaks(prompt, redaction.entities);
  if (leaks.length > 0) {
    throw new RequestBlockedError("leak", `Blocked: ${leaks.length} identifier(s) would still be sent.`, leaks);
  }

  const placeholders = Array.from(new Set(Array.from(prompt.matchAll(/\[[A-Z]+(?:_[A-Z]+)*_\d+\]/g), (m) => m[0])))
    .filter((p) => redaction.entities.some((e) => e.placeholder === p));
  const payload: SealedPayload = Object.freeze({
    task,
    systemInstruction: PLACEHOLDER_RULES,
    prompt,
    placeholders: Object.freeze(placeholders),
    detection: input.detection,
    safeModeConsent: input.safeModeConsent === true,
  });
  sealed.add(payload);
  return { payload, entities: redaction.entities, redactedNote, redactedQuestion };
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
