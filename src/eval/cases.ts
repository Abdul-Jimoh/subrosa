/**
 * Loads `.note` test cases: `# key: value` metadata lines, a `---` line, then the annotated note text.
 * Pure (no file system), so the Node runner and the in-browser runner share it.
 */
import { AnnotationError, parseAnnotated } from "./annotated";
import type { EvalCase } from "./score";

export interface NoteMeta {
  source: string;
  licence: string;
  changes: string;
  style?: string;
}

export interface NoteCase extends EvalCase {
  meta: NoteMeta;
}

export function parseNoteFile(id: string, raw: string): NoteCase {
  const sep = raw.indexOf("\n---\n");
  if (sep < 0) throw new AnnotationError(`${id}: missing --- separator`);
  const meta: Record<string, string> = {};
  for (const line of raw.slice(0, sep).split("\n")) {
    const m = /^# ([a-z]+): (.+)$/.exec(line);
    if (!m) throw new AnnotationError(`${id}: bad metadata line: ${line}`);
    meta[m[1]!] = m[2]!;
  }
  for (const key of ["source", "licence", "changes"] as const) {
    if (!meta[key]) throw new AnnotationError(`${id}: missing # ${key}`);
  }
  const body = raw.slice(sep + 5).replace(/\s+$/, "\n");
  return { ...parseAnnotated(id, body), meta: meta as unknown as NoteMeta };
}

/** Takes `{ path: contents }` (from fs or Vite's import.meta.glob) and returns the cases sorted by id. */
export function loadCases(files: Record<string, string>): NoteCase[] {
  return Object.entries(files)
    .map(([path, raw]) => parseNoteFile(path.split("/").pop()!.replace(/\.note$/, ""), raw))
    .sort((a, b) => a.id.localeCompare(b.id));
}
