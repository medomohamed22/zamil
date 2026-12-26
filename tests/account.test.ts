import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apps = { items: [{ id: "ca_1" }, { id: "ca_2" }] as { id: string }[], stuck: false };
vi.mock("@composio/core", () => ({
  ComposioToolInputRequiredError: class extends Error {},
  Composio: class {
    connectedAccounts = {
      list: async () => ({ items: [...apps.items] }),
      delete: async (id: string) => {
        if (!apps.stuck) apps.items = apps.items.filter((a) => a.id !== id);
      },
    };
  },
}));

describe("delete my account", () => {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  let revoked = false;
  let answer: Record<string, unknown> = { ok: true };
  beforeEach(() => {
    calls.length = 0;
    revoked = false;
    answer = { ok: true };
    apps.items = [{ id: "ca_1" }, { id: "ca_2" }];
    apps.stuck = false;
    vi.resetModules();
    for (const [k, v] of Object.entries({ ZAMIL_SESSION_SECRET: "x".repeat(40), NEXT_PUBLIC_SUPABASE_URL: "https://db.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k", ZAMIL_MEDIA_SECRET: "s".repeat(40), ZAMIL_MEDIA_FUNCTION_URL: "https://fn.test/zamil-media", COMPOSIO_API_KEY: "ck" })) vi.stubEnv(k, v);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", async (u: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { p_action?: string; p_args?: Record<string, unknown>; id?: string };
      if (String(u).startsWith("https://fn.test")) {
        calls.push({ action: "file", args: { id: b.id } });
        return Response.json({ ok: true });
      }
      calls.push({ action: b.p_action!, args: b.p_args! });
      if (b.p_action === "account_session") return Response.json({ revoked });
      if (b.p_action === "account_uploads") return Response.json(["up_1"]);
      if (b.p_action === "account_delete") return Response.json(answer);
      return Response.json({ ok: true, left: 5 });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const send = async (body: unknown, signed = true) => {
    const { signSession } = await import("@/lib/server/pi");
    const { POST } = await import("@/app/api/account/delete/route");
    const token = signSession({ uid: "u-12345678", username: "x", net: "mainnet" });
    const r = await POST(new NextRequest("https://zamil.test/api/account/delete", { method: "POST", headers: signed ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }));
    return { status: r.status, body: (await r.json()) as { error?: string; ok?: boolean }, token };
  };
  const did = (a: string) => calls.filter((c) => c.action === a);

  it("cuts the apps, deletes the signed-in user only, and removes uploads", async () => {
    const r = await send({ confirm: "DELETE", uid: "someone-else" });
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(apps.items).toHaveLength(0);
    expect(did("account_delete").map((c) => c.args)).toEqual([{ uid: "u-12345678" }]);
    expect(did("file").map((c) => c.args.id)).toEqual(["up_1"]);
  });
  it("does nothing without the confirmation or a sign-in", async () => {
    expect((await send({})).status).toBe(400);
    expect((await send({ confirm: "delete" })).status).toBe(400);
    expect((await send({ confirm: "DELETE" }, false)).status).toBe(401);
    revoked = true;
    expect((await send({ confirm: "DELETE" })).status).toBe(401);
    expect(did("account_delete")).toHaveLength(0);
    expect(apps.items).toHaveLength(2);
  });
  it("deletes nothing when an app stays connected, and passes on an open payment", async () => {
    apps.stuck = true;
    expect(await send({ confirm: "DELETE" })).toMatchObject({ status: 502, body: { error: "apps_failed" } });
    expect(did("account_delete")).toHaveLength(0);
    apps.stuck = false;
    answer = { ok: false, error: "payment_open" };
    expect(await send({ confirm: "DELETE" })).toMatchObject({ status: 409, body: { error: "payment_open" } });
  });
});
