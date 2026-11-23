/**
 * Test cases are written with inline annotations: "Seen by {{NAME|Dr. Alma Quist}} on {{DATE|03/14/2026}}."
 * parseAnnotated strips the markup and returns the plain text plus gold spans at the right offsets.
 * Every annotated value in the test set is synthetic.
 */
import { isPhiType } from "../core/types";
import type { EvalCase, GoldSpan } from "./score";

const MARK = /\{\{([A-Z_]+)\|([^{}|]+)\}\}/g;

export class AnnotationError extends Error {
  override name = "AnnotationError";
}

export function parseAnnotated(id: string, source: string): EvalCase {
  let text = "";
  const gold: GoldSpan[] = [];
  let last = 0;
  for (const m of source.matchAll(MARK)) {
    const [whole, type, value] = m as unknown as [string, string, string];
    if (!isPhiType(type)) throw new AnnotationError(`${id}: unknown type ${type} in ${whole}`);
    text += source.slice(last, m.index);
    gold.push({ start: text.length, end: text.length + value.length, type });
    text += value;
    last = m.index! + whole.length;
  }
  text += source.slice(last);
  if (/\{\{|\}\}/.test(text)) throw new AnnotationError(`${id}: malformed annotation left in text`);
  return { id, text, gold };
}
