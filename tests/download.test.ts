import { describe, expect, it } from "vitest";
import { attachmentUrl } from "@/lib/client/download";

describe("attachmentUrl", () => {
  it("asks Supabase storage to send the file as a download", () => {
    const u = attachmentUrl("https://x.supabase.co/storage/v1/object/sign/media/a.webp?token=abc", "zamil-1.webp");
    expect(u).toContain("token=abc");
    expect(u).toContain("download=zamil-1.webp");
  });
  it("leaves other URLs alone", () => {
    expect(attachmentUrl("https://example.com/a.png", "a.png")).toBe("https://example.com/a.png");
  });
});
