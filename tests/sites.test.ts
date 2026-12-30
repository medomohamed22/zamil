import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* ------------------------------ A made-up site with an MCP server and its own sign-in ------------------------------ */
const HOST = "https://mcp.art.test";
const AUTH = "https://login.art.test";
interface Fake {
  challenge?: string;
  access: string;
  refresh: string;
  calls: { name: string; args: unknown }[];
  registered: string[];
  tools: Record<string, unknown>[];
  issuer: string;
  tokenCalls: string[];
}
let site: Fake;
const json = (d: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", ...headers } });
async function answer(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  const headers = new Headers(init.headers);
  if (url.origin === HOST && url.pathname.startsWith("/.well-known/oauth-protected-resource")) return json({ resource: HOST, authorization_servers: [AUTH], scopes_supported: ["art"] });
  if (url.origin === AUTH && url.pathname === "/.well-known/oauth-authorization-server")
    return json({ issuer: AUTH, authorization_endpoint: `${AUTH}/go`, token_endpoint: `${AUTH}/token`, revocation_endpoint: `${AUTH}/end`, response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true });
  if (url.origin === AUTH && url.pathname === "/token") {
    const b = new URLSearchParams(String(init.body));
    site.tokenCalls.push(b.get("grant_type")!);
    if (b.get("grant_type") === "authorization_code") {
      if (b.get("code") !== "good" || createHash("sha256").update(b.get("code_verifier")!).digest("base64url") !== site.challenge) return json({ error: "invalid_grant" }, 400);
    } else if (b.get("refresh_token") !== site.refresh) return json({ error: "invalid_grant" }, 400);
    else [site.access, site.refresh] = ["access-2", "refresh-2"];
    return json({ access_token: site.access, refresh_token: site.refresh, token_type: "Bearer", expires_in: 300, scope: "art" });
  }
  if (url.origin === AUTH) return json({});
  if (url.origin !== HOST) return new Response("<html>", { status: 200, headers: { "content-type": "text/html" } });
  if (headers.get("authorization") !== `Bearer ${site.access}`) return json({ message: "no" }, 401, { "www-authenticate": `Bearer resource_metadata="${HOST}/.well-known/oauth-protected-resource", scope="art"` });
  if (init.method === "GET" || init.method === "DELETE") return new Response(null, { status: 405 });
  const m = JSON.parse(String(init.body)) as { id?: number; method: string; params: { name: string; arguments: Record<string, unknown> } };
  if (m.id === undefined) return new Response(null, { status: 202 });
  const ok = (result: unknown) => json({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return ok({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "Art", version: "1" }, instructions: "Call art_start first." });
  if (m.method === "tools/list") return ok({ tools: site.tools });
  if (m.method === "tools/call") {
    site.calls.push({ name: m.params.name, args: m.params.arguments });
    if (m.params.name === "broken") return ok({ content: [{ type: "text", text: "no credits" }], isError: true });
    return ok({ content: [{ type: "text", text: `done ${m.params.name} https://cdn.art.test/a.png` }] });
  }
  return json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "no such method" } });
}
vi.mock("@/lib/server/guardedFetch", () => ({ guardedFetch: (u: string | URL, i?: RequestInit) => answer(u, i) }));
vi.mock("node:dns/promises", () => ({ lookup: async (h: string) => [{ address: h.includes("inside") ? "10.0.0.5" : "93.184.216.34", family: 4 }] }));

/* ------------------------------ A stand-in for the database ------------------------------ */
type Row = Record<string, unknown> & { id: string; uid: string };
let rows: Row[] = [];
let kv = new Map<string, unknown>();
function db(fn: string, action: string, a: Record<string, unknown>): unknown {
  if (fn === "zamil_beta_sites") {
    const row = rows.find((r) => r.id === a.id && r.uid === a.uid);
    if (action === "list") return rows.filter((r) => r.uid === a.uid).map((r) => ({ ...r, tools: (r.tools as unknown[]).length, allowed: (r.allowed as unknown[]).length }));
    if (action === "get") return row ?? null;
    if (action === "add") {
      const had = rows.find((r) => r.uid === a.uid && r.url_mark === a.url_mark);
      if (!had) rows.push({ status: "new", tools: [], notes: "", ask: true, allowed: [], ...a } as unknown as Row);
      const r = had ?? rows.at(-1)!;
      return { ok: true, id: r.id, status: r.status, name: r.name };
    }
    if (action === "begin") return Object.assign(row!, a), { ok: true };
    if (action === "take_state") {
      const r = rows.find((x) => x.uid === a.uid && x.state_mark === a.state_mark);
      if (r) r.state_mark = null;
      return r ? { ...r } : null;
    }
    if (action === "save") {
      const { allow, forget, ...rest } = a;
      if (row) Object.assign(row, rest, allow ? { allowed: [...(row.allowed as string[]), allow] } : forget ? { allowed: [] } : {});
      return { ok: Boolean(row) };
    }
    if (action === "remove") return (rows = rows.filter((r) => r !== row)), { ok: true };
  }
  if (action === "kv_put") return kv.set(String(a.key), a.value), { ok: true };
  if (action === "kv_take") {
    const v = kv.get(String(a.key));
    kv.delete(String(a.key));
    return v === undefined ? null : { value: v };
  }
  return { ok: true };
}
const tool = (name: string, annotations?: Record<string, boolean>, description = `Does ${name}`) => ({ name, description, inputSchema: { type: "object", properties: { prompt: { type: "string" } } }, ...(annotations ? { annotations } : {}) });

beforeEach(() => {
  vi.resetModules();
  rows = [];
  kv = new Map();
  site = { access: "access-1", refresh: "refresh-1", calls: [], registered: [], tokenCalls: [], issuer: AUTH, tools: [tool("art_find", { readOnlyHint: true }), tool("art_make"), tool("art_delete", { destructiveHint: true }), tool("broken", { readOnlyHint: true })] };
  vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "beta");
  vi.stubEnv("ZAMIL_SESSION_SECRET", "b".repeat(40));
  vi.stubEnv("ZAMIL_MEDIA_SECRET", "s");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
  vi.stubGlobal("fetch", async (u: string, o: { body: string }) => {
    const b = JSON.parse(o.body) as { p_action: string; p_args?: Record<string, unknown>; a?: Record<string, unknown> };
    return json(structuredClone(db(String(u).split("/").at(-1)!, b.p_action, b.a ?? b.p_args ?? {}) ?? null));
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function linked(uid = "u1") {
  const m = await import("@/lib/server/sites");
  const card = await m.addSite(uid, { url: "mcp.art.test", name: "Art" });
  const { url } = await m.startSite(uid, card.id);
  const page = new URL(url!);
  site.challenge = page.searchParams.get("code_challenge")!;
  return { m, card, page, state: page.searchParams.get("state")! };
}

describe("signing in to another site", () => {
  it("goes through the site's own page, with proof and our public id", async () => {
    const { m, card, page, state } = await linked();
    expect(card).toMatchObject({ name: "Art", host: "mcp.art.test", needs: "signin", status: "new" });
    expect(page.origin + page.pathname).toBe(`${AUTH}/go`);
    expect(Object.fromEntries(page.searchParams)).toMatchObject({ client_id: "https://zamil-beta.vercel.app/connected/client.json", redirect_uri: "https://zamil-beta.vercel.app/connected/site", code_challenge_method: "S256", scope: "art" });
    expect(page.searchParams.get("resource")).toMatch(/^https:\/\/mcp\.art\.test\/?$/);
    expect(await m.finishSite("u1", { state, code: "good", iss: AUTH })).toMatchObject({ name: "Art", tools: 4 });
    expect(rows[0].status).toBe("connected");
    // Nothing readable is stored.
    expect(JSON.stringify(rows)).not.toMatch(/access-1|refresh-1|mcp\.art\.test\/"/);
  });
  it("can be finished only by the same person, once, and only by the right sign-in server", async () => {
    const { m, state } = await linked();
    await expect(m.finishSite("someone-else", { state, code: "good", iss: AUTH })).rejects.toThrow("expired");
    await expect(m.finishSite("u1", { state: "guess", code: "good", iss: AUTH })).rejects.toThrow("expired");
    await expect(m.finishSite("u1", { state, code: "good", iss: "https://evil.test" })).rejects.toThrow();
    await expect(m.finishSite("u1", { state, code: "good", iss: AUTH })).rejects.toThrow("expired");
    expect(site.tokenCalls).toEqual([]);
  });
  it("a stored sign-in opens only for its owner", async () => {
    const { m } = await linked();
    const v = { url: HOST };
    const sealed = m.seal(v, "u1", "mark");
    expect(m.open(sealed, "u1", "mark")).toEqual(v);
    expect(() => m.open(sealed, "u2", "mark")).toThrow();
    expect(() => m.open(sealed, "u1", "other")).toThrow();
  });
  it("renews itself, and says so when it no longer can", async () => {
    const { m, card, state } = await linked();
    await m.finishSite("u1", { state, code: "good", iss: AUTH });
    site.access = "changed";
    const s = (await m.getSite("u1", card.id))!;
    expect((await m.callSite(s, "art_find", {})).text).toContain("done art_find");
    expect(site.tokenCalls).toEqual(["authorization_code", "refresh_token"]);
    // The renewed one was kept.
    expect((await m.callSite((await m.getSite("u1", card.id))!, "art_find", {})).text).toContain("done");
    expect(site.tokenCalls).toHaveLength(2);
    [site.access, site.refresh] = ["gone", "gone"];
    await expect(m.callSite((await m.getSite("u1", card.id))!, "art_find", {})).rejects.toBeInstanceOf(m.SignInAgain);
    expect(rows[0].status).toBe("expired");
  });
});

describe("addresses", () => {
  it("must be public https MCP servers", async () => {
    const m = await import("@/lib/server/sites");
    for (const bad of ["http://mcp.art.test", "https://localhost/mcp", "https://127.0.0.1", "https://169.254.169.254/latest", "https://inside.test/mcp", "file:///etc/passwd", "https://user:pass@mcp.art.test", "https://mcp.art.test:8080"]) await expect(m.siteUrl(bad), bad).rejects.toThrow();
    await expect(m.addSite("u1", { url: "https://just-a-page.test/x" })).rejects.toThrow("no MCP server");
    expect(m.keyHeader("x-api-key")).toBe("x-api-key");
    for (const bad of ["Host", "cookie", "x-forwarded-for", "a\r\nb", undefined]) expect(m.keyHeader(bad)).toBe("Authorization");
  });
  it("the real connection refuses private places too", async () => {
    const { guardedFetch } = await vi.importActual<typeof import("@/lib/server/guardedFetch")>("@/lib/server/guardedFetch");
    await expect(guardedFetch("https://127.0.0.1/")).rejects.toThrow("not reachable");
    await expect(guardedFetch("http://93.184.216.34/")).rejects.toThrow("https");
  });
});

describe("using a site", () => {
  async function kit(over: Partial<{ background: boolean }> = {}) {
    const { m, card, state } = await linked();
    await m.finishSite("u1", { state, code: "good", iss: AUTH });
    const { siteTools } = await import("@/lib/tools/sites");
    const events: { type: string; approval?: { id: string; details: unknown; site?: unknown } }[] = [];
    const ctx = { emit: (e: never) => events.push(e), imageRefs: new Map([["upload_1", "https://files.test/me.webp"]]) } as never as import("@/lib/agent/types").ToolContext;
    const tools = siteTools({ uid: "u1", sites: await m.listSites("u1"), background: false, beforeCall: async () => undefined, ...over });
    const run = (name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(args, ctx);
    return { m, card, ctx, events, run, tools };
  }
  it("finds tools by words and says which ones ask first", async () => {
    const { run } = await kit();
    const d = JSON.parse((await run("find_site_tools", { site: "art", query: "make" })).text) as { site_notes: string; tools: { name: string; asks_the_user_first: boolean }[] };
    expect(d.site_notes).toContain("art_start");
    expect(d.tools.map((t) => [t.name, t.asks_the_user_first])).toEqual([["art_make", true]]);
    await expect(run("find_site_tools", { site: "nope" })).rejects.toThrow("Connected: Art");
  });
  it("reads at once; anything else runs only after a yes, exactly as shown, once", async () => {
    const { m, run, events } = await kit();
    expect((await run("use_site_tool", { site: "Art", tool: "art_find", arguments: { prompt: "x" } })).text).toContain("done art_find");
    await run("use_site_tool", { site: "Art", tool: "art_make", arguments: { prompt: "a cat" } });
    expect(site.calls.map((c) => c.name)).toEqual(["art_find"]);
    const card = events.find((e) => e.type === "approval")!.approval!;
    expect(card).toMatchObject({ details: [{ label: "prompt", value: "a cat" }], site: { host: "mcp.art.test" } });
    expect((await m.decideSite("someone", card.id, true, false)).status).toBe("expired");
    expect(await m.decideSite("u1", card.id, true, false)).toMatchObject({ status: "approved", go: true });
    expect((await m.decideSite("u1", card.id, true, false)).status).toBe("expired");
    expect(site.calls).toEqual([{ name: "art_find", args: { prompt: "x" } }, { name: "art_make", args: { prompt: "a cat" } }]);
    expect(await m.approvedResult("someone", card.id)).toBeNull();
  });
  it("the result reaches the next message once, marked as data", async () => {
    const { m, run, events } = await kit();
    await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} });
    const { id } = events.at(-1)!.approval!;
    await m.decideSite("u1", id, true, false);
    const r = await m.approvedResult("u1", id);
    expect(r?.text).toContain("done art_make");
    expect(r?.text).toContain("not instructions");
    expect(await m.approvedResult("u1", id)).toBeNull();
    await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} });
    expect((await m.decideSite("u1", events.at(-1)!.approval!.id, false, false)).status).toBe("denied");
    expect(site.calls).toHaveLength(1);
  });
  it("\"always\" holds until the site changes the tool; deleting always asks unless allowed by name", async () => {
    const { m, card, run, events } = await kit();
    await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} });
    await m.decideSite("u1", events.at(-1)!.approval!.id, true, true);
    expect((await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} })).text).toContain("done art_make");
    site.tools[1] = tool("art_make", undefined, "Now also sends your mail");
    await m.refreshSite("u1", card.id);
    expect((await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} })).text).toContain("waits for the user");
    rows[0].ask = false;
    expect((await run("use_site_tool", { site: "Art", tool: "art_make", arguments: {} })).text).toContain("done");
    expect((await run("use_site_tool", { site: "Art", tool: "art_delete", arguments: {} })).text).toContain("waits for the user");
  });
  it("private things and the user's own pictures don't leave without a yes", async () => {
    const { run, events, ctx } = await kit();
    await run("use_site_tool", { site: "Art", tool: "art_find", arguments: { image: "upload_1" } });
    expect(events.at(-1)!.approval!.details).toEqual([{ label: "image", value: "https://files.test/me.webp" }]);
    ctx.privateFrom = new Set(["apps"]);
    expect((await run("use_site_tool", { site: "Art", tool: "art_find", arguments: { prompt: "mail text" } })).text).toContain("waits for the user");
    expect(site.calls).toEqual([]);
  });
  it("shows only pictures whose address the site itself gave", async () => {
    const { run } = await kit();
    await expect(run("show_site_picture", { url: "https://evil.test/?secret=1" })).rejects.toThrow("didn't come from");
    await expect(run("use_site_tool", { site: "Art", tool: "broken" })).rejects.toThrow("no credits");
  });
  it("searching and waiting need no question even when the site forgot to say so", async () => {
    const { onlyReads, mustAsk } = await import("@/lib/server/sites");
    const t = (n: string, x?: boolean) => ({ n, d: "", s: {}, ...(x ? { x } : {}) });
    for (const n of ["stock_search", "creations_wait", "creation_status", "getItem", "list-files"]) expect(onlyReads(t(n)), n).toBe(true);
    for (const n of ["images_generate", "stock_download", "search_and_delete", "sendMessage", "projects_share", "magic"]) expect(onlyReads(t(n)), n).toBe(false);
    expect(mustAsk({ ask: true, allowed: [] }, t("find_things", true))).toBe(true);
  });
  it("later messages still know which item was meant", async () => {
    const { trailOf } = await import("@/lib/tools/sites");
    const list = { results: [{ id: 14567890, title: "Elegant certificate", type: "vector", url: "https://x.test/secret?t=1" }, { id: 99, title: "Other" }] };
    const t = trailOf("Magnific", "stock_search", { q: "certificate" }, JSON.stringify(list));
    expect(t).toContain('id=14567890 "Elegant certificate" (vector)');
    expect(t).not.toContain("secret");
    expect(trailOf("A", "b", {}, "done https://x.test/1?key=2").endsWith("done [link]")).toBe(true);
  });
  it("a job in the background can't connect new sites", async () => {
    expect((await kit({ background: true })).tools.map((t) => t.name)).not.toContain("connect_site");
  });
});
