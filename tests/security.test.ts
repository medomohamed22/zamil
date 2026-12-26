import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractFile, extractHtml } from "@/lib/extract";
import { matchesMime, openZipSafely } from "@/lib/extract/safe";
import { resetRateLimits, sharedLimit } from "@/lib/server/rateLimit";
import { flushSecurity, noteSecurity } from "@/lib/server/security";

const text = (s: string) => new TextEncoder().encode(s);

describe("files are what they say", () => {
  it("refuses a file under a false name", async () => {
    await expect(extractFile(text("MZ not a pdf"), "a.pdf", "application/pdf")).rejects.toThrow(/not a real PDF/);
    await expect(extractFile(new Uint8Array([77, 90, 0, 0, 1, 2]), "a.txt", "text/plain")).rejects.toThrow(/not a text/);
    const zip = await new JSZip().file("evil.txt", "x").generateAsync({ type: "uint8array" });
    await expect(extractFile(zip, "a.docx", "")).rejects.toThrow(/damaged/);
    expect((await extractFile(text("أهلًا"), "a.txt", "text/plain")).text).toBe("أهلًا");
  });
  it("measures what a zip really holds, not what it claims", async () => {
    const zip = await new JSZip().file("word/document.xml", "a".repeat(3_000_000)).generateAsync({ type: "uint8array", compression: "DEFLATE" });
    expect(openZipSafely(zip)).toContain("word/document.xml");
    const liar = zip.slice();
    const v = new DataView(liar.buffer);
    for (let i = 0; i < liar.length - 46; i++) if (v.getUint32(i, true) === 0x02014b50) v.setUint32(i + 24, 10, true);
    expect(() => openZipSafely(liar, 1_000_000)).toThrow(/too much data/);
  });
  it("checks saved pictures by their bytes", () => {
    expect(matchesMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), "image/png")).toBe(true);
    expect(matchesMime(text("<script>"), "image/png")).toBe(false);
    expect(matchesMime(text("<svg/>"), "image/svg+xml")).toBe(false);
    expect(matchesMime(text("a,b"), "text/csv")).toBe(true);
  });
});

describe("pages built to hang the reader", () => {
  const quick = (html: string) => {
    const t = Date.now();
    const r = extractHtml(html);
    expect(Date.now() - t).toBeLessThan(1500);
    return r.text;
  };
  it("reads them as plain words, quickly", () => {
    expect(quick(`<html><title>T</title><body>${"<div>".repeat(100_000)}hello`)).toContain("hello");
    expect(quick(`<body>${"<p>word</p>".repeat(100_000)}`)).toContain("word");
    // Tricks to hide the tags from a simpler check.
    expect(quick(`<body><x y="><!--">${"<div>".repeat(50_000)}hello<i z="-->">`)).toContain("hello");
    expect(quick(`<body>${"<div></x>".repeat(50_000)}hello`)).toContain("hello");
  });
  it("still reads a normal page with its structure", () => {
    expect(extractHtml("<html><body><h1>Title</h1><ul><li>one<li>two</ul><script>bad()</script></body></html>").text).toBe("# Title\n\n- one\n- two");
  });
});

describe("shared limits and the security log", () => {
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  let answer: (action: string) => unknown = () => ({ ok: true, left: 5 });
  beforeEach(() => {
    calls.length = 0;
    resetRateLimits();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
    vi.stubEnv("ZAMIL_MEDIA_SECRET", "s".repeat(40));
    vi.stubGlobal("fetch", async (_u: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as { p_action: string; p_args: Record<string, unknown> };
      calls.push({ action: b.p_action, args: b.p_args });
      const r = answer(b.p_action);
      if (r instanceof Error) throw r;
      return new Response(JSON.stringify(r));
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    answer = () => ({ ok: true, left: 5 });
  });

  it("obeys the count of all servers, and its own when the database is down", async () => {
    answer = () => ({ ok: false, left: 0, retry_after: 7 });
    expect(await sharedLimit("t", "1.2.3.4", 3, 60_000)).toMatchObject({ ok: false, retryAfter: 7 });
    expect(JSON.stringify(calls)).not.toContain("1.2.3.4");
    answer = () => new Error("down");
    expect((await sharedLimit("u", "a", 2, 60_000)).ok).toBe(true);
    expect((await sharedLimit("u", "a", 2, 60_000)).ok).toBe(true);
    expect((await sharedLimit("u", "a", 2, 60_000)).ok).toBe(false);
  });
  it("asks the database once every so many frequent calls", async () => {
    for (let i = 0; i < 25; i++) await sharedLimit("sync", "a", 100, 60_000, 10);
    expect(calls.map((c) => c.args.cost)).toEqual([10, 10, 10]);
  });
  it("writes a flood as a few counted lines, without addresses", async () => {
    answer = () => ({ alerts: [] });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < 500; i++) noteSecurity("bad_token", new Headers({ "x-real-ip": `9.9.${i % 250}.1` }), "token");
    await flushSecurity();
    expect(calls).toHaveLength(1);
    const items = calls[0].args.items as { n: number }[];
    expect(items.length).toBeLessThanOrEqual(40);
    expect(items.reduce((n, i) => n + i.n, 0)).toBe(500);
    expect(JSON.stringify(calls)).not.toContain("9.9.");
    vi.restoreAllMocks();
  });
});
