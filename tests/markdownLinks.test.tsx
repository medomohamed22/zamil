import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownText, shortUrl } from "@/components/Markdown";

describe("links in replies", () => {
  it("shows a markdown link's label, not the long address", () => {
    const html = renderToStaticMarkup(
      <MarkdownText lang="ar" text="[عرض الإيميل في Gmail](https://mail.google.com/mail/u/0/#inbox/1a28f82f775438ed)" />,
    );
    expect(html).toContain('href="https://mail.google.com/mail/u/0/#inbox/1a28f82f775438ed"');
    expect(html).toContain("عرض الإيميل في Gmail");
    expect(html).not.toContain(">https://mail.google.com");
  });

  it("shortens bare addresses and keeps trailing punctuation outside", () => {
    const html = renderToStaticMarkup(<MarkdownText lang="en" text="See https://example.com/a/very/long/path?x=1." />);
    expect(html).toContain('href="https://example.com/a/very/long/path?x=1"');
    expect(html).toContain("example.com/…");
    expect(shortUrl("https://www.minepi.com/")).toBe("minepi.com");
  });

  it("ignores non-web links", () => {
    const html = renderToStaticMarkup(<MarkdownText lang="en" text="[x](javascript:alert(1))" />);
    expect(html).not.toContain("<a");
  });
});
