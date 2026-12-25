import { describe, expect, it } from "vitest";
import { chunks } from "../mobile/src/chat/chunks";

describe("pieces of a reply in the app", () => {
  it("splits at blank lines but keeps code and maths whole", () => {
    expect(chunks("a\nb\n\n\nc")).toEqual(["a\nb", "c"]);
    const code = "```js\nx\n\ny\n```";
    expect(chunks(`one\n\n${code}\n\ntwo`)).toEqual(["one", code, "two"]);
    expect(chunks("$$\nx\n\ny\n$$\n\nz")).toEqual(["$$\nx\n\ny\n$$", "z"]);
    expect(chunks("$$x$$\n\nz")).toEqual(["$$x$$", "z"]);
    expect(chunks("")).toEqual([]);
  });
  it("never changes a finished piece while the reply grows", () => {
    const text = "## A\n\nword word\n\n- x\n- y\n\n```\ncode\n\nmore\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nend";
    let before: string[] = [];
    for (let i = 1; i <= text.length; i++) {
      const now = chunks(text.slice(0, i));
      expect(now.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
      before = now;
    }
    expect(before).toHaveLength(6);
  });
});
