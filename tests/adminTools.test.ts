import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { giftNote, hideNames, isGift, oddities, planProfit, reportText, unitCosts, type DayReport } from "@/lib/adminTools";
import { DEFAULT_AI_CONFIG, parseAiConfig } from "@/lib/ai/config";

const day: DayReport = { day: "2026-12-28", new_users: 2, active: 3, messages: 40, images: 1, micros: 14_179, micros_usual: 10_000, sales: 1, pi: 26.41, unfinished: 0, errors: 0, alerts: 0 };

describe("gifts", () => {
  it("only come in the offered sizes", () => {
    expect([isGift("messages", 10), isGift("days", 1)]).toEqual([true, true]);
    expect([isGift("messages", 9999), isGift("days", 30), isGift("pro", 1), isGift("messages", "10"), isGift(undefined, 10)]).toEqual([false, false, false, false, false]);
    expect(giftNote("messages", 10).en).toContain("10 extra messages");
    expect(giftNote("days", 1).ar).toContain("يوم");
  });
});

describe("the morning report", () => {
  it("is one short line, and says only what is unusual", () => {
    expect(oddities(day, "en")).toEqual([]);
    expect(reportText(day, "en")).toBe("Yesterday: 2 new, 3 active, 40 messages. Sales: 1 (26.41 π). Cost: $0.014.");
    const odd = { ...day, micros: 900_000, micros_usual: 100_000, unfinished: 2, errors: 9, alerts: 1 };
    expect(oddities(odd, "en")).toHaveLength(4);
    expect(reportText(odd, "ar")).toContain("انتبه");
    expect(reportText(odd, "en").length).toBeLessThan(240);
  });
});

describe("the calculator", () => {
  const data = { messages: 133, message_micros: 343_388, searches: 74, search_micros: 222_971, active_days: 7, pass_messages: 127 };
  it("uses measured costs once there are enough of them", () => {
    expect(unitCosts(data, 10_000)).toEqual({ message: 2_582, image: 10_000, search: 3_013 });
    expect(unitCosts({ ...data, messages: 3, searches: 0 }, 10_000)).toEqual({ message: 2_600, image: 10_000, search: 5_500 });
  });
  it("adds a pass up", () => {
    const r = planProfit({ usd: 10, days: 30, message: 50, image: 4, search: 6 }, { message: 2_600, image: 10_000, search: 5_500 }, 1);
    expect(r.cost).toBeCloseTo(6.09, 2);
    expect(r.profit).toBeCloseTo(3.91, 2);
    expect(planProfit({ usd: 0, days: 7, message: 1, image: 0, search: 0 }, { message: 1, image: 1, search: 1 }, 1).margin).toBe(0);
  });
});

describe("questions about the numbers", () => {
  const people = [{ uid: "a", username: "sam", cost: 1 }, { uid: "b", username: "samira.x", cost: 2 }, { uid: "c", username: null, cost: 3 }];
  it("leave without names and come back with them", () => {
    const { rows, asked, restore } = hideNames(people, "How much did @Samira.x and sam cost?");
    expect(asked).toBe("How much did P2 and P1 cost?");
    expect(JSON.stringify(rows)).not.toMatch(/sam|uid/);
    expect(restore("P2 cost $2, P1 cost $1, P3 and P99 nothing.")).toBe("@samira.x cost $2, @sam cost $1, P3 and P99 nothing.");
  });
});

describe("emergency switches", () => {
  it("are off unless they are exactly true", () => {
    expect(parseAiConfig({}).off).toEqual(DEFAULT_AI_CONFIG.off);
    expect(parseAiConfig({ off: { chat: true, images: "yes", search: 1 } }).off).toEqual({ chat: true, images: false, search: false, payments: false });
    expect([parseAiConfig({}).report, parseAiConfig({ report: false }).report]).toEqual([true, false]);
  });
});

describe("the tools address", () => {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  beforeEach(() => {
    vi.resetModules();
    calls.length = 0;
    vi.stubEnv("ZAMIL_SESSION_SECRET", "x".repeat(40));
    vi.stubEnv("ZAMIL_ADMIN_UID", "uid-owner");
    vi.stubEnv("ZAMIL_MEDIA_SECRET", "s");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
    vi.stubGlobal("fetch", async (_u: string, o: { body: string }) => {
      const b = JSON.parse(o.body) as { p_action: string; p_args: Record<string, unknown> };
      calls.push({ action: b.p_action, args: b.p_args });
      return new Response(JSON.stringify(b.p_action === "admin_message" ? { ok: true, count: 2, uids: [] } : { ok: true }));
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const post = async (body: unknown, who = { uid: "uid-owner", username: "medomohamed22" }) => {
    const { signSession } = await import("@/lib/server/pi");
    const { POST } = await import("@/app/api/admin/tools/route");
    const r = await POST(new Request("https://z.test/api/admin/tools", { method: "POST", headers: { authorization: `Bearer ${signSession({ ...who, net: "mainnet" })}` }, body: JSON.stringify(body) }) as never);
    return r.status;
  };
  const did = () => calls.map((c) => c.action).filter((a) => a.startsWith("admin_"));
  it("refuses strangers and bad requests before touching anything", async () => {
    expect(await post({ op: "gift", uid: "u1", what: "messages", n: 10, key: "12345678" }, { uid: "someone", username: "medomohamed22" })).toBe(403);
    expect(await post({ op: "gift", uid: "u1", what: "messages", n: 5000, key: "12345678" })).toBe(400);
    expect(await post({ op: "gift", uid: "u1", what: "messages", n: 10 })).toBe(400);
    expect(await post({ op: "gift", uid: "u1' or 1=1", what: "messages", n: 10, key: "12345678" })).toBe(400);
    expect(await post({ op: "message", filter: "everyone!", ar: "أهلا بكم", key: "12345678" })).toBe(400);
    expect(await post({ op: "message", filter: "all", ar: "", en: "", key: "12345678" })).toBe(400);
    expect(await post({ op: "drop" })).toBe(400);
    expect(did()).toEqual([]);
  });
  it("does what the owner asked, once per key", async () => {
    expect(await post({ op: "gift", uid: "u1", what: "messages", n: 10, key: "12345678" })).toBe(200);
    expect(calls.at(-1)).toMatchObject({ action: "admin_gift", args: { uid: "u1", n: 10, key: "12345678" } });
    expect(await post({ op: "message", filter: "silent", preview: true })).toBe(200);
    expect(calls.at(-1)?.args).toMatchObject({ preview: true, key: null, skip: ["uid-owner"] });
  });
});
