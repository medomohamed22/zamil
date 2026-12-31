import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/agents";
import { earlierFiles, versionsOf } from "@/lib/versions";

const img = (id: string, from?: string) => ({ id, url: `https://x/${id}`, mime: "image/png", prompt: "", ...(from ? { from } : {}) });
const doc = (id: string, from?: string) => ({ name: "a.pptx", mime: "x", base64: "", size: 1, spec: `{"id":"${id}"}`, ...(from ? { from } : {}) });

describe("versions", () => {
  const messages = [
    { id: "1", role: "user", createdAt: 1, attachments: [{ id: "ab-c", name: "p.jpg", mime: "image/jpeg", size: 1, dataUrl: "data:image/jpeg;base64,x" }] },
    { id: "2", role: "agent", createdAt: 2, images: [img("img_1", "upload_ab-c"), img("img_9")], files: [doc("doc_a1")] },
    { id: "3", role: "agent", createdAt: 3, images: [img("img_2", "img_1")], files: [doc("doc_b2", "doc_a1")] },
    { id: "4", role: "agent", createdAt: 4, images: [img("img_3", "upload_ab-c"), img("img_2", "img_1")], files: [doc("doc_c3", "doc_b2")] },
  ] as unknown as ChatMessage[];
  it("puts every picture that goes back to the same photo on one line, once", () => {
    expect(versionsOf(messages, messages[2].images![0]).map((v) => v.img.id)).toEqual(["upload_ab-c", "img_1", "img_2", "img_3"]);
    expect(versionsOf(messages, messages[1].images![1]).map((v) => v.img.id)).toEqual(["img_9"]);
  });
  it("finds the documents before this one and survives a loop", () => {
    expect(earlierFiles(messages, messages[3].files![0]).map((f) => f.spec)).toEqual(['{"id":"doc_b2"}', '{"id":"doc_a1"}']);
    const loop = [{ id: "1", role: "agent", createdAt: 1, images: [img("img_a", "img_b"), img("img_b", "img_a")] }] as unknown as ChatMessage[];
    expect(versionsOf(loop, loop[0].images![0]).length).toBeGreaterThan(0);
  });
});
