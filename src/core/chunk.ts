/**
 * Splits a note into pieces small enough for the on-device model (Chrome's input limit is about 9,216 tokens,
 * and the reply has to fit too). Cuts fall on paragraph, line, sentence or word boundaries, so a name is not split
 * across two pieces. Only a single "word" longer than maxChars is ever cut through.
 */
export interface Chunk {
  start: number;
  text: string;
}

const BREAKS = [/\n\s*\n/g, /\n/g, /[.!?]\s+/g, /\s+/g];

export function chunkText(text: string, maxChars = 2000): Chunk[] {
  if (maxChars < 1) throw new Error("maxChars must be positive");
  const chunks: Chunk[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      let cut = -1;
      for (const re of BREAKS) {
        let last = -1;
        for (const m of window.matchAll(re)) if (m.index > 0) last = m.index + m[0].length;
        if (last > maxChars / 2) {
          cut = last;
          break;
        }
      }
      if (cut < 0) {
        // No good break in the second half: take the last whitespace anywhere before cutting through a word.
        for (const m of window.matchAll(/\s+/g)) if (m.index > 0) cut = m.index + m[0].length;
      }
      if (cut > 0) end = start + cut;
    }
    const piece = text.slice(start, end);
    if (piece.trim()) chunks.push({ start, text: piece });
    start = end;
  }
  return chunks;
}
