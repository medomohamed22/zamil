import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { itemLabel, money } from "@/lib/adminUsers";

const SECRET = "x".repeat(40);
describe("the owner's addresses", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("ZAMIL_SESSION_SECRET", SECRET);
    vi.stubEnv("ZAMIL_ADMIN_UID", "uid-owner");
    vi.stubEnv("ZAMIL_MEDIA_SECRET", "");
  });
  afterEach(() => vi.unstubAllEnvs());
  const ask = async (user: { uid: string; username: string } | null, hoursAgo = 0, spoil = false) => {
    const { signSession } = await import("@/lib/server/pi");
    const { ownerOnly } = await import("@/lib/server/adminGate");
    const token = user ? signSession({ ...user, net: "mainnet" }, Date.now() - hoursAgo * 3_600_000) : "";
    const r = await ownerOnly(new Headers(token ? { authorization: `Bearer ${spoil ? `${token.slice(0, -3)}abc` : token}` } : {}), "test");
    return r ? [r.status, ((await r.json()) as { error: string }).error] : "in";
  };
  const owner = { uid: "uid-owner", username: "medomohamed22" };
  it("open only for the owner, with a sign-in from the last day", async () => {
    expect(await ask(owner)).toBe("in");
    expect(await ask(owner, 23)).toBe("in");
    expect(await ask(owner, 25)).toEqual([401, "sign_in_again"]);
    expect(await ask(null)).toEqual([401, "auth_required"]);
    expect(await ask(owner, 0, true)).toEqual([401, "auth_required"]);
    expect(await ask({ uid: "someone", username: "medomohamed22" })).toEqual([403, "forbidden"]);
    expect(await ask({ uid: "uid-owner", username: "someone" }, 48)).toEqual([403, "forbidden"]);
  });
  it("every admin address asks the same gate first", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dirs = readdirSync("src/app/api/admin");
    expect(dirs).toContain("users");
    for (const d of dirs) {
      const code = readFileSync(`src/app/api/admin/${d}/route.ts`, "utf8");
      const handlers = code.match(/export async function (GET|POST|PUT|PATCH|DELETE)[\s\S]*?\{\n[^\n]*\n[^\n]*/g) ?? [];
      expect(handlers.length, d).toBeGreaterThan(0);
      for (const h of handlers) expect(h, d).toMatch(/await ownerOnly\(/);
    }
  });
});
describe("amounts", () => {
  it("keeps small costs readable", () => {
    expect([0, 1_953, 14_179, 366_777, 12_500_000].map(money)).toEqual(["$0", "$0.0020", "$0.014", "$0.367", "$12.50"]);
    expect([itemLabel("msgs400", "ar"), itemLabel("pro", "en"), itemLabel("new", "en")]).toEqual(["+400 رسالة", "Pro", "new"]);
  });
});
