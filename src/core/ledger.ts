/**
 * "What left this computer": one entry per cloud request, with the exact text sent, the model, where it ran and
 * when. Stored on the device only (localStorage in the browser).
 *
 * An entry holds only redacted text: what was sent, and the cloud's answer as it arrived (placeholders, not the
 * restored values). The placeholder map and the rehydrated answer are never written here. A blocked request is
 * logged without its text, because that text is what tripped the leak check.
 */
import type { ModelStatus } from "./detector";
import type { Integrity, SealedPayload, Task } from "./request";
export type { Integrity };

export interface LedgerEntry {
  id: string;
  /** ISO time the request was sent (or blocked). */
  at: string;
  task: Task;
  /** "sending" is written before the request leaves, so a closed tab can't hide something that was sent. */
  outcome: "sending" | "sent" | "failed" | "blocked";
  /** How the note was checked before sending. */
  detection: ModelStatus;
  safeModeConsent: boolean;
  /** Flagged texts the clinician confirmed identify no one, sent as written. */
  markedSafe?: string[];
  /** Exactly what was sent. Absent for blocked requests. */
  sent?: { model: string; systemInstruction: string; prompt: string; chars: number };
  /** Where the SDK says it ran ("in_cloud"). */
  inferenceSource?: string;
  /** The answer as it came back, placeholders and all. */
  received?: string;
  placeholdersSent: string[];
  integrity?: Integrity;
  durationMs?: number;
  /** For failed or blocked requests: what happened, never the note text. */
  reason?: string;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = "subrosa.ledger.v1";
export const MAX_ENTRIES = 200;

/**
 * The entries live in memory for the session, so the ledger works even where storage is blocked or full; storage
 * is a best-effort copy that survives reloads. `persisted` says whether the last write reached storage.
 */
export class Ledger {
  private entries: LedgerEntry[];
  persisted = false;

  constructor(private readonly store: KeyValueStore | undefined) {
    this.entries = Ledger.load(store);
  }

  private static load(store: KeyValueStore | undefined): LedgerEntry[] {
    try {
      const raw = store?.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as LedgerEntry[]).slice(0, MAX_ENTRIES) : [];
    } catch {
      return [];
    }
  }

  /** Newest first. */
  list(): LedgerEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  add(entry: LedgerEntry): void {
    this.entries = [entry, ...this.entries].slice(0, MAX_ENTRIES);
    this.save();
  }

  /** Applies a patch to one entry, keeping its id. Returns false if the entry is gone. */
  update(id: string, patch: Partial<Omit<LedgerEntry, "id">>): boolean {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return false;
    this.entries[i] = { ...this.entries[i]!, ...patch, id };
    this.save();
    return true;
  }

  clear(): void {
    this.entries = [];
    try {
      this.store?.removeItem(KEY);
    } catch {
      /* nothing stored, nothing to clear */
    }
  }

  /** Writes to storage, dropping the oldest stored entries if storage is full. Memory keeps them all. */
  private save(): void {
    let keep = this.entries.length;
    this.persisted = false;
    if (!this.store) return;
    while (keep > 0) {
      try {
        this.store.setItem(KEY, JSON.stringify(this.entries.slice(0, keep)));
        this.persisted = true;
        return;
      } catch {
        keep = keep === 1 ? 0 : Math.ceil(keep / 2);
      }
    }
  }
}

export function newEntryId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** The entry written just before a request leaves. Update it with the answer or the error afterwards. */
export function sendingEntry(payload: SealedPayload, model: string, at = new Date()): LedgerEntry {
  return {
    id: newEntryId(),
    at: at.toISOString(),
    task: payload.task,
    outcome: "sending",
    detection: payload.detection,
    safeModeConsent: payload.safeModeConsent,
    markedSafe: [...payload.markedSafe],
    sent: {
      model,
      systemInstruction: payload.systemInstruction,
      prompt: payload.prompt,
      chars: payload.systemInstruction.length + payload.prompt.length,
    },
    placeholdersSent: [...payload.placeholders],
  };
}

/** The entry for a request stopped before it left: no text at all. */
export function blockedEntry(task: Task, detection: ModelStatus, reason: string, at = new Date()): LedgerEntry {
  return {
    id: newEntryId(),
    at: at.toISOString(),
    task,
    outcome: "blocked",
    detection,
    safeModeConsent: false,
    placeholdersSent: [],
    reason,
  };
}
