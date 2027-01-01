import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Work after the answer needs a real request; it isn't what is tested here.
vi.mock("next/server", async (real) => ({ ...(await real<typeof import("next/server")>()), after: () => undefined }));

/** A stand-in for the database: answers by action, and keeps what was asked. */
type Answer = Record<string, unknown> | unknown[] | null;
const calls: { fn: string; action: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, Answer> = {};
const asked = (action: string) => calls.filter((c) => c.action === action);

beforeEach(() => {
  vi.resetModules();
  calls.length = 0;
  answers = {};
  vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "beta");
  vi.stubEnv("ZAMIL_SESSION_SECRET", "b".repeat(40));
  vi.stubEnv("ZAMIL_ADMIN_UID", "beta-owner");
  vi.stubEnv("ZAMIL_MEDIA_SECRET", "s");
  vi.stubEnv("META_API_KEY", "m");
  vi.stubEnv("ANTHROPIC_API_KEY", "a");
  vi.stubEnv("ZAMIL_CLAUDE_UNTIL", "never");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
  vi.stubGlobal("fetch", async (u: string, o?: { body?: string }) => {
    if (String(u).endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "muse-spark-1.3" }, { id: "muse-spark-1.10" }, { id: "muse-spark-1.10-mini" }, { id: "muse-ember-1.1" }] }));
    const b = JSON.parse(o?.body ?? "{}") as { p_action: string; p_args: Record<string, unknown> };
    calls.push({ fn: String(u).split("/").at(-1)!, action: b.p_action, args: b.p_args });
    return new Response(JSON.stringify(b.p_action in answers ? answers[b.p_action] : { ok: true }));
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const req = (body: unknown, token?: string) => new Request("https://b.test/x", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }) as never;
const state = (o: Record<string, unknown> = {}) => ({ limit: 5e6, spent: 0, models: ["haiku", "opus"], hide: false, stop: null, room: 5e6, ...o });

describe("the two editions stay apart", () => {
  it("each asks its own database functions", async () => {
    const { piDb, agentDb, siteDb, extraDb } = await import("@/lib/server/pi");
    const all = [piDb, agentDb, siteDb, extraDb];
    for (const f of all) await f("x", {});
    vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "");
    for (const f of all) await f("x", {});
    expect(calls.map((c) => c.fn)).toEqual(["zamil_beta_pi_call", "zamil_beta_agent_call", "zamil_beta_sites", "zamil_beta_extra", "zamil_pi_call", "zamil_agent_call", "zamil_sites_call", "zamil_extra_call"]);
  });
  it("the Pi edition has no test sign-in, and the test edition no Pi sign-in or self-delete", async () => {
    expect((await (await import("@/app/api/pi/login/route")).POST(req({ accessToken: "x".repeat(20) }))).status).toBe(404);
    expect((await (await import("@/app/api/account/delete/route")).POST(req({ confirm: "DELETE" }))).status).toBe(404);
    vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "");
    expect((await (await import("@/app/api/beta/login/route")).POST(req({ login: "sam", password: "x" }))).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("the prompt speaks of Pi only in the Pi edition", async () => {
    const { systemPromptParts } = await import("@/lib/agent/prompt");
    expect(systemPromptParts([]).fixed).not.toContain("Pioneers");
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "");
    expect((await import("@/lib/agent/prompt")).systemPromptParts([]).fixed).toContain("# Pi Network\nMany users are");
  });
  it("files come from its own bucket", async () => {
    vi.stubEnv("ZAMIL_MEDIA_FUNCTION_URL", "https://p.supabase.co/functions/v1/zamil-beta-media");
    const { isStoredMediaUrl } = await import("@/lib/server/media");
    expect(isStoredMediaUrl("https://p.supabase.co/storage/v1/object/sign/zamil-beta-media/images/a.webp?token=x")).toBe(true);
    expect(isStoredMediaUrl("https://p.supabase.co/storage/v1/object/sign/zamil-media/images/a.webp?token=x")).toBe(false);
  });
  it("the copied database refuses to name the Pi edition", () => {
    const sql = readFileSync("supabase/migrations/20270120_zamil_beta.sql", "utf8");
    expect(sql).toContain("raise exception 'these still name the Pi edition");
    expect(sql).not.toMatch(/(insert into|update|delete from|join|from) public\.zamil_/);
  });
});

describe("passwords", () => {
  it("are kept scrambled and checked", async () => {
    const { checkPassword, firstPassword, hashPassword } = await import("@/lib/server/beta");
    const p = firstPassword();
    expect(p).toMatch(/^([a-hjkmnp-z2-9]{4}-){3}[a-hjkmnp-z2-9]{4}$/);
    const h = await hashPassword(p);
    expect(h).not.toContain(p);
    expect(await hashPassword(p)).not.toBe(h);
    expect([await checkPassword(p, h), await checkPassword(`${p}x`, h), await checkPassword(p, null), await checkPassword("", "s1$$")]).toEqual([true, false, false, false]);
  });
});

describe("signing in", () => {
  const go = async (body: Record<string, unknown>, row: Record<string, unknown> | null) => {
    const { hashPassword } = await import("@/lib/server/beta");
    answers.login_get = row && { uid: "b_1", login: "sam", hash: await hashPassword("first-pass-1"), must_change: false, disabled: false, expired: false, ...row };
    const r = await (await import("@/app/api/beta/login/route")).POST(req(body));
    return { status: r.status, d: (await r.json()) as { error?: string; token?: string; change?: boolean } };
  };
  it("says the same for a wrong name and a wrong password", async () => {
    expect(await go({ login: "sam", password: "nope" }, {})).toEqual({ status: 401, d: { error: "bad_login" } });
    expect(await go({ login: "nobody", password: "nope" }, null)).toEqual({ status: 401, d: { error: "bad_login" } });
    expect((await go({ login: "sam", password: "first-pass-1" }, { disabled: true })).status).toBe(403);
    expect((await go({ login: "sam", password: "first-pass-1" }, { expired: true })).d.error).toBe("expired");
  });
  it("a first password opens nothing until it is replaced", async () => {
    const first = await go({ login: "Sam ", password: "first-pass-1" }, { must_change: true });
    expect(first).toEqual({ status: 200, d: { change: true } });
    for (const bad of ["short", "first-pass-1", "my-sam-password"]) expect((await go({ login: "sam", password: "first-pass-1", newPassword: bad }, { must_change: true })).d.error).toBe("weak_password");
    expect(asked("password_set")).toEqual([]);
    const done = await go({ login: "sam", password: "first-pass-1", newPassword: "a-good-long-one" }, { must_change: true });
    expect(done.status).toBe(200);
    const { verifySession } = await import("@/lib/server/pi");
    expect(verifySession(done.d.token)).toMatchObject({ uid: "b_1", username: "sam" });
    expect(JSON.stringify(calls)).not.toContain("a-good-long-one");
  }, 20_000);
});

describe("models", () => {
  it("people get only what the owner allowed", async () => {
    const { pickModel, modelChoices } = await import("@/lib/server/beta");
    const s = { models: ["haiku", "spark"], hide: false };
    expect(await pickModel("u", s, "spark")).toEqual({ key: "spark", id: "muse-spark-1.10" });
    expect(await pickModel("u", s, "opus")).toEqual({ key: "haiku", id: "claude-haiku-5-5" });
    expect(modelChoices("u", s)).toEqual([{ key: "haiku", name: "Claude Haiku 5.5" }, { key: "spark", name: "Muse Spark" }]);
    expect(await pickModel("u", { models: [], hide: false }, "haiku")).toBeNull();
  });
  it("each one thinks as hard as the owner chose", async () => {
    const { pickModel } = await import("@/lib/server/beta");
    const s = { models: ["haiku", "opus"], hide: false, efforts: { opus: "xhigh", haiku: "silly" } as never };
    expect(await pickModel("u", s, "opus")).toEqual({ key: "opus", id: "claude-opus-5-6", effort: "xhigh" });
    expect(await pickModel("u", s, "haiku")).toEqual({ key: "haiku", id: "claude-haiku-5-5" });
    const { buildClaudeRequest } = await import("@/lib/claude/client");
    expect(buildClaudeRequest({ model: "claude-opus-5-6", reasoningEffort: "xhigh", messages: [{ role: "user", content: "hi" }] })).toMatchObject({ output_config: { effort: "xhigh" }, max_tokens: 32_000 });
  });
  it("hidden names give nothing away, and mean the same model each time", async () => {
    const { pickModel, modelChoices } = await import("@/lib/server/beta");
    const s = { models: ["haiku", "opus", "ember"], hide: true };
    const shown = modelChoices("u", s);
    expect(shown.map((m) => m.name)).toEqual(["A", "B", "C"]);
    expect(JSON.stringify(shown)).not.toMatch(/haiku|opus|ember|claude|muse/i);
    expect((await pickModel("u", s, "m2"))?.id).toBe((await pickModel("u", { ...s, models: ["ember", "haiku", "opus"] }, "m2"))?.id);
  });
  it("a chosen model that isn't available is said, not swapped", async () => {
    vi.stubEnv("ZAMIL_CLAUDE_UNTIL", "2020-01-01");
    const { pickModel } = await import("@/lib/server/beta");
    expect(await pickModel("u", { models: ["opus", "ember"], hide: false }, "opus")).toBeNull();
    expect((await pickModel("u", { models: ["opus", "ember"], hide: false }, undefined))?.id).toBe("muse-ember-1.1");
  });
});

describe("money", () => {
  it("stops without a clear yes", async () => {
    const { budgetState } = await import("@/lib/ai/budget");
    const base = { d7: 0, d30: 0, today_all: 0 };
    expect(budgetState("pro", null)).toBe("stop");
    expect(budgetState("pro", base)).toBe("stop");
    expect(budgetState("pro", { ...base, beta: state() as never })).toBe("ok");
    expect(budgetState("pro", { ...base, beta: state({ stop: "daily" }) as never })).toBe("stop");
  });
  it("one reply never costs more than what is left", async () => {
    const { betaCap, spentOut } = await import("@/lib/server/beta");
    expect([betaCap(state() as never), betaCap(state({ room: 12_000 }) as never), betaCap(undefined), betaCap(state() as never, true)]).toEqual([500_000, 12_000, 1, 1_000_000]);
    answers.state = state({ stop: "limit" });
    expect(await spentOut("u")).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "");
    expect(await spentOut("u")).toBe(false);
  });
  it("the chat refuses before anything is counted or asked of a model", async () => {
    const { signSession } = await import("@/lib/server/pi");
    const { POST } = await import("@/app/api/ai/chat/route");
    const token = signSession({ uid: "b_1", username: "sam", net: "mainnet" });
    answers = { account_session: { revoked: false }, kv_get: null, spend_status: { d7: 0, d30: 0, today_all: 0, beta: state({ stop: "limit", room: 0 }) } };
    const r = await POST(req({ messages: [{ role: "user", content: "hi" }] }, token));
    expect([r.status, await r.json()]).toEqual([429, { error: "beta_stop", why: "limit" }]);
    answers.spend_status = { d7: 0, d30: 0, today_all: 0 };
    expect((await POST(req({ messages: [{ role: "user", content: "hi" }] }, token))).status).toBe(503);
    expect(asked("chat_gate")).toEqual([]);
  });
});

describe("the owner's page", () => {
  const post = async (body: unknown, who = { uid: "beta-owner", username: "medomohamed22" }) => {
    const { signSession } = await import("@/lib/server/pi");
    const r = await (await import("@/app/api/admin/testers/route")).POST(req(body, signSession({ ...who, net: "mainnet" })));
    return { status: r.status, d: (await r.json()) as { password?: string; error?: string } };
  };
  const good = { op: "create", login: "Sam", limit: 5, models: ["haiku"], hide: true, expires_at: null };
  it("is only for the owner, and refuses nonsense", async () => {
    expect((await post(good, { uid: "b_1", username: "medomohamed22" })).status).toBe(403);
    for (const bad of [{ ...good, login: "a b" }, { ...good, limit: -1 }, { ...good, limit: 9999 }, { ...good, limit: "5" }, { ...good, models: [] }, { ...good, models: ["gpt"] }, { ...good, efforts: { haiku: "huge" } }, { ...good, efforts: { gpt: "low" } }, { ...good, efforts: "high" }, { ...good, expires_at: "soon" }, { op: "caps", daily: 5 }, { op: "update", uid: "b_12345", owner: true }, { op: "remove", uid: "x' or 1" }, { op: "drop" }])
      expect((await post(bad)).status, JSON.stringify(bad)).toBe(400);
    expect(calls.filter((c) => c.fn === "zamil_beta_call")).toEqual([]);
  });
  it("makes an account and shows its password once", async () => {
    const r = await post({ ...good, efforts: { haiku: "high" } });
    expect(r.d.password).toMatch(/^[a-z2-9-]{19}$/);
    const sent = asked("account_create")[0].args;
    expect(sent).toMatchObject({ login: "sam", limit: 5_000_000, models: ["haiku"], efforts: { haiku: "high" }, hide: true, expires_at: null });
    expect(sent.uid).toMatch(/^b_[0-9a-f]{18}$/);
    expect(JSON.stringify(calls)).not.toContain(r.d.password);
    expect((await post({ op: "caps", daily: 3, total: 40 })).status).toBe(200);
    expect(asked("caps")[0].args).toEqual({ daily: 3_000_000, total: 40_000_000 });
  });
});
