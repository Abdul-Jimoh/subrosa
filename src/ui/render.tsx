import type { ReactNode } from "react";
import type { Rehydration } from "../core/placeholders";

/** The restored answer as plain text. React escapes everything; nothing is turned into links, HTML or Markdown, so a
 *  cloud answer can't inject markup or a link to an outside page. Restored details are wrapped in <mark>. */
export function renderAnswer(text: string, restored: Rehydration["restored"]): ReactNode[] {
  const out: ReactNode[] = [];
  let cursor = 0;
  [...restored].sort((a, b) => a.start - b.start).forEach((s, i) => {
    if (s.start < cursor) return;
    out.push(text.slice(cursor, s.start));
    out.push(<mark key={i} title={`Restored from ${s.placeholder}`}>{text.slice(s.start, s.end)}</mark>);
    cursor = s.end;
  });
  out.push(text.slice(cursor));
  return out;
}
