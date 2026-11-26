import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { renderAnswer } from "../src/ui/render";

// Synthetic test text only.
const html = (text: string, restored: Array<{ start: number; end: number; placeholder: string }> = []) =>
  renderToStaticMarkup(createElement("div", null, ...renderAnswer(text, restored)));

describe("renderAnswer: the restored answer is plain text", () => {
  it("escapes HTML instead of rendering it", () => {
    const out = html('<img src=x onerror="alert(1)"><script>alert(2)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;script&gt;");
  });

  it("never turns Markdown or bare URLs into links", () => {
    const out = html("See [the chart](https://example.test/x?n=Jane) or https://example.test/y");
    expect(out).not.toContain("<a");
    expect(out).not.toContain("href");
    expect(out).toContain("[the chart](https://example.test/x?n=Jane)");
  });

  it("marks only the restored spans, and keeps the text around them", () => {
    const text = "Jane Roe, 71, was admitted. Jane Roe improved.";
    const out = html(text, [
      { start: 28, end: 36, placeholder: "[NAME_1]" },
      { start: 0, end: 8, placeholder: "[NAME_1]" },
    ]);
    expect(out).toBe('<div><mark title="Restored from [NAME_1]">Jane Roe</mark>, 71, was admitted. <mark title="Restored from [NAME_1]">Jane Roe</mark> improved.</div>');
  });

  it("escapes markup inside a restored value too", () => {
    const text = "Hello <b>x</b>";
    const out = html(text, [{ start: 6, end: 14, placeholder: "[NAME_1]" }]);
    expect(out).toContain("<mark title=\"Restored from [NAME_1]\">&lt;b&gt;x&lt;/b&gt;</mark>");
  });
});
