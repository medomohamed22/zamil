import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownText } from "@/components/Markdown";

const html = (text: string) => renderToStaticMarkup(<MarkdownText text={text} lang="ar" />);

describe("math in replies", () => {
  it("renders inline and display LaTeX", () => {
    expect(html("الحل: $x^2 = 4$ إذن")).toContain("katex");
    expect(html("$$\\frac{a}{b}$$")).toContain("katex-display");
    expect(html("\\[\na+b\n\\]")).toContain("katex-display");
    expect(html("قيمة \\(y\\) هنا")).toContain("katex");
  });
  it("leaves money alone", () => {
    expect(html("costs $5 and $10 today")).not.toContain("katex");
    expect(html("between $100 and $200")).not.toContain("katex");
  });
});
