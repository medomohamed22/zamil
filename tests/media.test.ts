import { madeStore } from "@/lib/server/made";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compressImage, compressVideo, isStoredMediaUrl, storeMedia } from "@/lib/server/media";
import { generateImageTool } from "@/lib/tools/images";
import { parseImageRefs } from "@/lib/agent/request";
import type { ToolContext } from "@/lib/agent/types";

const FN = "https://proj.supabase.co/functions/v1/zamil-media";
const SIGNED = "https://proj.supabase.co/storage/v1/object/sign/zamil-media/images/2026-12/img_abc.webp?token=t";

beforeEach(() => {
  vi.stubEnv("ZAMIL_MEDIA_FUNCTION_URL", FN);
  vi.stubEnv("ZAMIL_MEDIA_SECRET", "s".repeat(64));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("compression", () => {
  it("shrinks a generated image to WebP within 1536 px", async () => {
    const input = readFileSync("tests/fixtures/apple.webp");
    const out = await compressImage(input);
    expect(out.mime).toBe("image/webp");
    expect(out.bytes.length).toBeLessThan(input.length / 3);
    expect(Math.max(out.width ?? 0, out.height ?? 0)).toBeLessThanOrEqual(1536);
  });
  it("re-encodes video smaller (or returns the original)", async () => {
    const input = readFileSync("tests/fixtures/clip.mp4");
    const out = await compressVideo(input);
    expect(out.length).toBeLessThanOrEqual(input.length);
    expect(out.subarray(4, 8).toString()).toBe("ftyp");
  }, 30_000);
  it("keeps garbage input unchanged instead of failing", async () => {
    const junk = Buffer.from("not media");
    expect((await compressImage(junk)).bytes).toBe(junk);
    expect(await compressVideo(junk)).toBe(junk);
  });
});

describe("storage", () => {
  it("only trusts signed URLs of our own bucket", () => {
    expect(isStoredMediaUrl(SIGNED)).toBe(true);
    expect(isStoredMediaUrl("https://evil.example/storage/v1/object/sign/zamil-media/x")).toBe(false);
    expect(isStoredMediaUrl("https://proj.supabase.co/storage/v1/object/sign/other/x")).toBe(false);
    expect([...parseImageRefs([{ id: "img_abc123def456", url: SIGNED }, { id: "img_abc123def457", url: "https://evil.example/a.png" }]).keys()]).toEqual([
      "img_abc123def456",
    ]);
  });

  it("uploads through the Edge Function with the secret and metadata", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ url: SIGNED, bytes: 3, expires_at: "2027-01-18" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await storeMedia({ id: "img_abc123", kind: "image", mime: "image/webp", bytes: Buffer.from("abc"), originalBytes: 10 });
    expect(r.url).toBe(SIGNED);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${FN}?action=upload`);
    expect((init.headers as Record<string, string>)["x-zamil-secret"]).toHaveLength(64);
    expect((init.headers as Record<string, string>)["x-original-bytes"]).toBe("10");
  });

  it("generate_image returns a stored URL instead of base64 when storage is on", async () => {
    const png = readFileSync("tests/fixtures/apple.webp").toString("base64");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).startsWith(FN)
          ? new Response(JSON.stringify({ url: SIGNED, bytes: 100 }), { status: 200 })
          : new Response(JSON.stringify({ data: [{ b64_json: png }], output_format: "webp" }), { status: 200 }),
      ),
    );
    const ctx = { apiKey: "k", baseURL: "https://meta.test/v1", model: "m", thinking: "low", imageRefs: new Map(), made: madeStore(), serverKey: false, clientId: "c", memories: [], emit: () => {} } as ToolContext;
    const r = await generateImageTool.run({ prompt: "apple" }, ctx);
    expect(r.images?.[0].url).toBe(SIGNED);
  });

  it("falls back to an inline (compressed) image when the upload fails", async () => {
    const png = readFileSync("tests/fixtures/apple.webp").toString("base64");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).startsWith(FN)
          ? new Response("{}", { status: 502 })
          : new Response(JSON.stringify({ data: [{ b64_json: png }], output_format: "webp" }), { status: 200 }),
      ),
    );
    const ctx = { apiKey: "k", baseURL: "https://meta.test/v1", model: "m", thinking: "low", imageRefs: new Map(), made: madeStore(), serverKey: false, clientId: "c", memories: [], emit: () => {} } as ToolContext;
    const r = await generateImageTool.run({ prompt: "apple" }, ctx);
    expect(r.images?.[0].url.startsWith("data:image/webp;base64,")).toBe(true);
    expect(r.images![0].url.length).toBeLessThan(png.length / 3);
  });
});
