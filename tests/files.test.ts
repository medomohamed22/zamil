import { describe, expect, it } from "vitest";
import { daysLeft, fileExpired } from "@/lib/client/files";
import { storeProducedFile } from "@/lib/server/media";

const f = { name: "a.pdf", mime: "application/pdf", base64: "", size: 1 };

describe("stored files", () => {
  it("knows when a stored copy expired", () => {
    const now = Date.parse("2026-12-19T00:00:00Z");
    expect(fileExpired({ ...f, base64: "AA==" }, now)).toBe(false);
    expect(fileExpired(f, now)).toBe(true);
    expect(fileExpired({ ...f, url: "https://x", expiresAt: "2027-01-01T00:00:00Z" }, now)).toBe(false);
    expect(fileExpired({ ...f, url: "https://x", expiresAt: "2026-12-01T00:00:00Z" }, now)).toBe(true);
  });
  it("counts days left", () => {
    const now = Date.parse("2026-12-19T00:00:00Z");
    expect(daysLeft("2026-12-29T00:00:00Z", now)).toBe(10);
    expect(daysLeft("2026-12-01T00:00:00Z", now)).toBe(0);
    expect(daysLeft(undefined, now)).toBeNull();
  });
  it("keeps the file inline when storage is not configured", async () => {
    const out = await storeProducedFile({ ...f, base64: "AA==" });
    expect(out.url).toBeUndefined();
    expect(out.base64).toBe("AA==");
  });
});
