import { afterEach, describe, expect, it } from "vitest";
import { isAllowedEmail } from "@/lib/server/quota";

describe("private beta allowlist", () => {
  afterEach(() => {
    delete process.env.ZAMIL_ALLOWED_EMAILS;
  });
  it("lets everyone in when the list is empty", () => {
    expect(isAllowedEmail("a@b.com")).toBe(true);
  });
  it("only allows listed emails (case-insensitive)", () => {
    process.env.ZAMIL_ALLOWED_EMAILS = " Owner@Example.com , second@example.com";
    expect(isAllowedEmail("owner@example.com")).toBe(true);
    expect(isAllowedEmail("SECOND@example.com")).toBe(true);
    expect(isAllowedEmail("stranger@example.com")).toBe(false);
    expect(isAllowedEmail(undefined)).toBe(false);
    expect(isAllowedEmail("")).toBe(false);
  });
});
