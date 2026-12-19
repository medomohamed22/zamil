import { describe, expect, it } from "vitest";
import { errorKey, imageRefsForApi, messagesForApi, upsertStep } from "@/lib/client/chatState";
import type { ChatMessage } from "@/lib/agents";

const PNG = "data:image/png;base64,AAAA";
const msg = (m: Partial<ChatMessage>): ChatMessage => ({ id: Math.random().toString(36), role: "user", createdAt: 0, ...m });

describe("messagesForApi", () => {
  it("sends photos only for the two newest user turns that have them", () => {
    const photo = { id: "a", name: "p.png", mime: "image/png", size: 1, dataUrl: PNG };
    const out = messagesForApi([
      msg({ text: "1", attachments: [photo] }),
      msg({ role: "agent", text: "ok" }),
      msg({ text: "2", attachments: [{ ...photo, id: "b" }] }),
      msg({ role: "agent", text: "ok" }),
      msg({ text: "3", attachments: [{ ...photo, id: "c" }] }),
    ]);
    expect(typeof out[0].content).toBe("string");
    expect(Array.isArray(out[2].content)).toBe(true);
    expect(Array.isArray(out[4].content)).toBe(true);
  });

  it("inlines read documents and labels generated images", () => {
    const out = messagesForApi([
      msg({ text: "summarize", attachments: [{ id: "d", name: "a.pdf", mime: "application/pdf", size: 10, text: "Hello doc", textInfo: "PDF, 1 page" }] }),
      msg({ role: "agent", text: "Here", images: [{ id: "img_abc123def456", url: PNG, mime: "image/png", prompt: "x" }] }),
    ]);
    expect(out[0].content).toContain('<document name="a.pdf" info="PDF, 1 page">\nHello doc\n</document>');
    expect(out[1].content).toContain("[image id: img_abc123def456]");
  });

  it("returns only loaded generated images as refs, newest three", () => {
    const imgs = ["1", "2", "3", "4"].map((n) => ({ id: `img_${n}`, url: PNG, mime: "image/png", prompt: "" }));
    const refs = imageRefsForApi([msg({ role: "agent", images: [...imgs, { id: "img_x", url: "", mime: "image/png", prompt: "" }] })]);
    expect(refs.map((r) => r.id)).toEqual(["img_2", "img_3", "img_4"]);
  });
});

describe("small helpers", () => {
  it("upserts steps by id in order", () => {
    const a = upsertStep(undefined, { id: "1", name: "x", status: "running" });
    const b = upsertStep(a, { id: "2", name: "y", status: "running" });
    const c = upsertStep(b, { id: "1", name: "x", status: "done" });
    expect(c.map((s) => `${s.id}:${s.status}`)).toEqual(["1:done", "2:running"]);
  });
  it("maps error codes to messages", () => {
    expect(errorKey("invalid_key")).toBe("errInvalidKey");
    expect(errorKey(undefined)).toBe("cantReach");
  });
});

describe("document budget", () => {
  it("shares one budget across documents and drops text from old turns", () => {
    const doc = (id: string, n: number) => ({ id, name: `${id}.pdf`, mime: "application/pdf", size: 1, text: "x".repeat(n) });
    const turns = [
      msg({ text: "old", attachments: [doc("a", 10)] }),
      msg({ text: "t2", attachments: [doc("b", 10)] }),
      msg({ text: "t3", attachments: [doc("c", 10)] }),
      msg({ text: "new", attachments: [doc("d", 60_000), doc("e", 60_000)] }),
    ];
    const out = messagesForApi(turns);
    expect(out[0].content).toContain('Document "a.pdf" was shared earlier');
    const last = out[3].content as string;
    expect(last.length).toBeLessThan(100_000);
    expect(last.match(/<\/document>/g)).toHaveLength(2);
    expect(last).toContain("[Long document: showing");
  });
});

describe("visibleText and summaries", () => {
  it("hides the suggestion marker while streaming and when complete", async () => {
    const { visibleText, afterSummary } = await import("@/lib/client/chatState");
    expect(visibleText("Hello")).toBe("Hello");
    expect(visibleText("Hello\n<")).toBe("Hello\n");
    expect(visibleText("Hello\n<<sug")).toBe("Hello");
    expect(visibleText("Hello\n<<suggest: a | b")).toBe("Hello");
    expect(visibleText("Hello\n<<suggest: a | b>>")).toBe("Hello");
    expect(visibleText("a << b")).toBe("a << b");
    const h = [{ role: "user" as const, content: "1", id: "a" }, { role: "assistant" as const, content: "2", id: "b" }, { role: "user" as const, content: "3", id: "c" }];
    expect(afterSummary(h, { upToId: "b" }).map((m) => m.id)).toEqual(["c"]);
    expect(afterSummary(h, { upToId: "zz" })).toHaveLength(3);
  });
});

describe("editable files in the history", () => {
  it("sends the spec of the newest files so the model can change them", async () => {
    const { messagesForApi } = await import("@/lib/client/chatState");
    const spec = JSON.stringify({ tool: "create_pptx", args: { title: "Deck", slides: [] } });
    const out = messagesForApi([
      { id: "u1", role: "user", text: "make a deck", createdAt: 1 },
      { id: "a1", role: "agent", text: "Done.", createdAt: 2, files: [{ name: "deck.pptx", mime: "x", base64: "", size: 1, spec }] },
      { id: "u2", role: "user", text: "make the title red", createdAt: 3 },
    ] as never);
    const agent = out.find((m) => m.role === "assistant");
    expect(String(agent?.content)).toContain("file spec");
    expect(String(agent?.content)).toContain('"tool":"create_pptx"');
  });
});
