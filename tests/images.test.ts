import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editImageTool, generateImageTool, parseSize } from "@/lib/tools/images";
import { labelUploads, parseImageRefs } from "@/lib/agent/request";
import { resetRateLimits } from "@/lib/server/rateLimit";
import { madeStore } from "@/lib/server/made";
import type { AgentEvent, ToolContext } from "@/lib/agent/types";

const PNG = "data:image/png;base64,AAAA";

function ctx(over: Partial<ToolContext> = {}): ToolContext & { events: AgentEvent[] } {
  const events: AgentEvent[] = [];
  return {
    apiKey: "k",
    baseURL: "https://meta.test/v1",
    model: "muse-ember-1.1",
    thinking: "low",
    imageRefs: new Map(),
    made: madeStore(),
    serverKey: false,
    clientId: "c",
    memories: [],
    emit: (e) => events.push(e),
    events,
    ...over,
  };
}

function mockImagesApi(size = "1024x1024") {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ data: [{ b64_json: "UklGRg==" }], output_format: "webp", size }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return calls;
}

beforeEach(() => resetRateLimits());
afterEach(() => vi.unstubAllGlobals());

describe("generate_image", () => {
  it("calls muse-image-2.0 with the aspect size and announces a placeholder", async () => {
    const calls = mockImagesApi();
    const c = ctx();
    const r = await generateImageTool.run({ prompt: "a cat", aspect_ratio: "portrait" }, c);
    expect(calls[0].url).toBe("https://meta.test/v1/images/generations");
    expect(calls[0].body).toMatchObject({ model: "muse-image-2.0", prompt: "a cat", size: "832x1216" });
    expect(c.events[0]).toMatchObject({ type: "image_pending", width: 832, height: 1216 });
    expect(r.images?.[0].url).toBe("data:image/webp;base64,UklGRg==");
    expect(r.images?.[0].id).toMatch(/^img_[a-z0-9]{12}$/);
  });

  it("enforces the daily limit on the shared server key only", async () => {
    mockImagesApi();
    const shared = ctx({ serverKey: true });
    for (let i = 0; i < 10; i++) await generateImageTool.run({ prompt: "x" }, shared);
    await expect(generateImageTool.run({ prompt: "x" }, shared)).rejects.toThrow(/limit/);
    await expect(generateImageTool.run({ prompt: "x" }, ctx({ serverKey: false }))).resolves.toBeTruthy();
  });
});

describe("edit_image", () => {
  it("sends the referenced images and keeps the source shape without an aspect", async () => {
    const calls = mockImagesApi("512x640");
    const c = ctx({ imageRefs: new Map([["upload_1", PNG]]) });
    const r = await editImageTool.run({ image_ids: ["upload_1"], prompt: "make it green" }, c);
    expect(calls[0].url).toBe("https://meta.test/v1/images/edits");
    expect(calls[0].body.images).toEqual([{ image_url: PNG }]);
    expect(calls[0].body.size).toBeUndefined();
    expect(r.images?.[0]).toMatchObject({ width: 512, height: 640 });
  });

  it("explains unknown ids so the model can retry", async () => {
    await expect(
      editImageTool.run({ image_ids: ["img_nope00"], prompt: "x" }, ctx({ imageRefs: new Map([["upload_1", PNG]]) })),
    ).rejects.toThrow(/Known ids: upload_1/);
  });
});

describe("image refs", () => {
  it("labels uploads in order and registers them", () => {
    const refs = new Map<string, string>();
    const out = labelUploads(
      [
        { role: "user", content: [{ type: "text", text: "a" }, { type: "image_url", image_url: { url: PNG } }] },
        { role: "assistant", content: "ok" },
        { role: "user", content: [{ type: "image_url", image_url: { url: PNG } }] },
      ],
      refs,
    );
    expect([...refs.keys()]).toEqual(["upload_1", "upload_2"]);
    expect(out[2].content).toEqual([
      { type: "text", text: "[attached image id: upload_2]" },
      { type: "image_url", image_url: { url: PNG } },
    ]);
  });

  it("accepts only well-formed generated image refs", () => {
    const refs = parseImageRefs([
      { id: "img_abcdef123456", url: PNG },
      { id: "../etc", url: PNG },
      { id: "img_abcdef654321", url: "https://evil.example/x.png" },
    ]);
    expect([...refs.keys()]).toEqual(["img_abcdef123456"]);
  });

  it("parses sizes", () => {
    expect(parseSize("1408x1760")).toEqual({ width: 1408, height: 1760 });
    expect(parseSize(undefined)).toBeNull();
  });
});

describe("stable upload ids", () => {
  it("uses the client's attachment id and strips it before Meta", () => {
    const refs = new Map<string, string>();
    const out = labelUploads([{ role: "user", content: [{ type: "image_url", image_url: { url: PNG }, ref: "lq3k2-ab12cd" }] }], refs);
    expect([...refs.keys()]).toEqual(["upload_lq3k2-ab12cd"]);
    expect(out[0].content).toEqual([
      { type: "text", text: "[attached image id: upload_lq3k2-ab12cd]" },
      { type: "image_url", image_url: { url: PNG } },
    ]);
  });
});
