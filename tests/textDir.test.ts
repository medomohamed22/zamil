import { describe, expect, it } from "vitest";
import { textDir } from "@/lib/i18n";

describe("textDir", () => {
  it("reads an Arabic reply right to left even when a line starts in English", () => {
    expect(textDir("Google - تنبيه أمني (النهاردة): تم منح إذن لـ Composio بالوصول لبعض بيانات حسابك", "ar")).toBe("rtl");
    expect(textDir("دول أحدث 10 إيميلات جاتلك", "en")).toBe("rtl");
  });
  it("keeps mostly-English text left to right", () => {
    expect(textDir("Here is your summary of the meeting with Ahmed (أحمد).", "ar")).toBe("ltr");
  });
  it("falls back to the UI language without letters", () => {
    expect(textDir("123 456", "ar")).toBe("rtl");
    expect(textDir("123 456", "en")).toBe("ltr");
  });
});
