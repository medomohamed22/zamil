import { describe, expect, it } from "vitest";
import { applyToolHint, hintGroups, parseToolHint } from "@/lib/agent/request";
import { nameFromMemories } from "@/lib/client/chatState";
import { generateLocalDemo } from "@/lib/agent/demo";

describe("tool hints", () => {
  it("parses only known hints", () => {
    expect(parseToolHint("image")).toBe("image");
    expect(parseToolHint("rm -rf")).toBeUndefined();
    expect(parseToolHint(3)).toBeUndefined();
  });
  it("maps hints to groups", () => {
    expect(hintGroups("file")).toEqual(["files"]);
    expect(hintGroups("search")).toEqual([]);
    expect(hintGroups(undefined)).toEqual([]);
  });
  it("appends the note to the last user turn only", () => {
    const turns = [
      { role: "user" as const, content: "a" },
      { role: "assistant" as const, content: "b" },
      { role: "user" as const, content: "ارسم قطة" },
    ];
    const out = applyToolHint(turns, "image");
    expect(out[0].content).toBe("a");
    expect(String(out[2].content)).toContain("ارسم قطة");
    expect(String(out[2].content)).toContain("generate_image");
    expect(applyToolHint(turns, undefined)).toBe(turns);
  });
});

describe("nameFromMemories", () => {
  it("finds a name in Arabic and English", () => {
    expect(nameFromMemories([{ text: "User's name is Mohamed" }])).toBe("Mohamed");
    expect(nameFromMemories([{ text: "اسمه محمد ويحب القهوة" }])).toBe("محمد");
    expect(nameFromMemories([{ text: "likes tea" }])).toBeUndefined();
  });
});

describe("no-key reply", () => {
  it("is honest and never fakes an answer", () => {
    expect(generateLocalDemo("اعمل خطة مذاكرة").text).toContain("مفتاح");
    expect(generateLocalDemo("make a study plan").text).toContain("API key");
  });
});

import { parseProject, projectTurns } from "@/lib/agent/request";

describe("projects", () => {
  it("parses and budgets project context", () => {
    const p = parseProject({ name: "متجر", instructions: "رد بالمصري", files: [{ name: "a.txt", text: "x".repeat(70_000) }, { name: "b.txt", text: "y" }] });
    expect(p?.files[0].text.length).toBeLessThanOrEqual(60_000);
    expect(p?.files.length).toBe(1);
    const turns = projectTurns(p);
    expect(turns).toHaveLength(2);
    expect(String(turns[0].content)).toContain("رد بالمصري");
    expect(parseProject({})).toBeNull();
  });
});
