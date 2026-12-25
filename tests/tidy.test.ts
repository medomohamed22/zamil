import { describe, expect, it } from "vitest";
import { tidyReply } from "@/lib/agent/tidy";
import { visibleText } from "@/lib/client/chatState";
import { routeGroups } from "@/lib/tools";

describe("a finished reply", () => {
  it("shows no internal ids", () => {
    expect(tidyReply("تم شيل الخلفية: [img_5385ce0c2c2e]", "شيل الخلفية")).toBe("تم شيل الخلفية:");
    expect(tidyReply("خليته نيفي. [image id: pending]", "غير اللون")).toBe("خليته نيفي.");
    expect(tidyReply("```js\nconst a = [img_5385ce0c2c2e]\n```", "كود")).toContain("[img_5385ce0c2c2e]");
  });
  it("drops an English note before an Arabic answer, never a real one", () => {
    expect(tidyReply("Tomorrow is Saturday 2026-12-26 at 17:00.\n\nتم، سأذكّرك.", "فكرني بكرة")).toBe("تم، سأذكّرك.");
    expect(tidyReply("Good luck on your exam!\n\nدي الترجمة.", "ترجم الجملة")).toContain("Good luck");
    expect(tidyReply("How are you doing today?\n\nI am fine.", "hello")).toContain("How are you");
  });
  it("hides the suggestions line even with a stray quote after it", () => {
    expect(visibleText('تمام.\n<<suggest: أ | ب>>"')).toBe("تمام.");
  });
  it("knows what my space is", () => {
    expect(routeGroups("عندي ايه محفوظ في مساحتي؟", false)).toContain("records");
  });
});

describe("tables from a model", () => {
  it("become lists whatever shape the rows came in", async () => {
    const { rowsAsLists } = await import("@/lib/agent/loop");
    const a = { sections: [{ table: { headers: ["a", "b"], rows: [{ x: "10:00", y: 5 }, { cells: ["1", "2"] }, "p | q", ["k", "l"]] } }] };
    rowsAsLists(a);
    expect(a.sections[0].table.rows).toEqual([["10:00", "5"], ["1", "2"], ["p", "q"], ["k", "l"]]);
  });
});
