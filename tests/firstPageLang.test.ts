import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { firstPageLang } from "@/lib/firstPageLang";
import { proxy } from "@/proxy";

describe("language of the first page", () => {
  it("follows the phone", () => {
    expect(firstPageLang({ accept: "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7" })).toBe("ar");
    expect(firstPageLang({ accept: "ar" })).toBe("ar");
    expect(firstPageLang({ accept: "en-US,en;q=0.9,ar;q=0.8" })).toBe("en");
    expect(firstPageLang({ accept: "en;q=0.5, ar-SA;q=0.9" })).toBe("ar");
    expect(firstPageLang({ accept: "arn-CL,es;q=0.9" })).toBe("en");
    for (const accept of [null, "", "*"]) expect(firstPageLang({ accept })).toBe("en");
  });
  it("a choice wins over the phone, and the address over both", () => {
    expect(firstPageLang({ chosen: "en", accept: "ar" })).toBe("en");
    expect(firstPageLang({ chosen: "ar", accept: "en" })).toBe("ar");
    expect(firstPageLang({ asked: "en", chosen: "ar", accept: "ar" })).toBe("en");
  });
  it("redirects without being cached for others, keeping the rest of the address", () => {
    const go = (path: string, headers: Record<string, string>) => proxy(new NextRequest(`https://z.app${path}`, { headers }));
    const r = go("/?ref=x", { "accept-language": "ar-EG" });
    expect([r.status, r.headers.get("location"), r.headers.get("cache-control")]).toEqual([307, "https://z.app/ar?ref=x", "private, no-store"]);
    expect(go("/?lang=en", { "accept-language": "ar-EG" }).headers.get("location")).toBeNull();
    expect(go("/", { "accept-language": "en" }).headers.get("location")).toBeNull();
  });
});
