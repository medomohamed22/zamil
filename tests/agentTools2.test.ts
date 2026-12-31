import { describe, expect, it } from "vitest";
import { wrongLayout } from "@/lib/agent/layout";
import { Repeats } from "@/lib/agent/repeat";
import { asksLogo } from "@/lib/agent/words";
import { fromCommons } from "@/lib/tools/webImages";

describe("going round in circles", () => {
  it("reminds at the third identical result, stops the fifth call, and resets when something changes", () => {
    const r = new Repeats();
    expect(r.after("a", { x: 1, y: 2 }, "same", true)).toBeNull();
    expect(r.after("a", { y: 2, x: 1 }, "same", true)).toBeNull();
    expect(r.after("a", { x: 1, y: 2 }, "same", true)).toContain("3rd");
    expect(r.before("a", { x: 1, y: 2 })).toBeNull();
    r.after("a", { x: 1, y: 2 }, "same", true);
    expect(r.before("a", { x: 1, y: 2 })).toContain("Not run");
    expect(r.before("a", { x: 2, y: 2 })).toBeNull();
    expect(r.after("a", { x: 1, y: 2 }, "other", true)).toBeNull();
    expect(r.before("a", { x: 1, y: 2 })).toBeNull();
  });
  it("notices a tool that only fails, whatever the arguments", () => {
    const r = new Repeats();
    r.after("b", { n: 1 }, "e1", false);
    r.after("b", { n: 2 }, "e2", false);
    expect(r.after("b", { n: 3 }, "e3", false)).toContain("3 times in a row");
    expect(r.after("b", { n: 4 }, "fine", true)).toBeNull();
    expect(r.after("b", { n: 5 }, "e", false)).toBeNull();
  });
});

describe("arabic typed on the english keyboard", () => {
  it("is read", () => {
    expect(wrongLayout("انا عايز ppt ggzsvi hgolsi fs")).toBe("ppt للئسره الخمسه بس");
    expect(wrongLayout("hgsghl ugd;l")).toBe("السلام عليكم");
  });
  it("leaves normal text alone", () => {
    for (const t of ["انا عايز ppt عن React و Next.js", "make a pdf about html css and sql", "hello how are you", "what is the best gpu for llm", "عدل ملف report.docx", "Design a premium minimalist Arabic logo", "https://x.com/hgsd fgh", "طول 5 cm و 3 kg", "strengths and weaknesses of my cv"]) expect(wrongLayout(t), t).toBeNull();
  });
});

describe("logos and web pictures", () => {
  it("tells making a logo from placing one", () => {
    for (const t of ["اعملي لوجو باسم جلال", "انا عايز اسمي يكون جوا الشعار", "design a logo for my shop"]) expect(asksLogo(t), t).toBe(true);
    for (const t of ["حط اللوجو على الصورة", "put my logo on this poster", "اعمل بوستر"]) expect(asksLogo(t), t).toBe(false);
  });
  it("keeps usable photos in the order found, with author and licence", () => {
    const info = (over = {}) => [{ url: "https://u/x.jpg", thumburl: "https://u/t.jpg", width: 2000, height: 1300, mime: "image/jpeg", descriptionurl: "https://c/x", extmetadata: { Artist: { value: '<a href="#">Some One</a>' }, LicenseShortName: { value: "CC BY-SA 4.0" } }, ...over }];
    const r = fromCommons({ query: { pages: { 1: { index: 2, title: "File:B_mosque.jpg", imageinfo: info() }, 2: { index: 1, title: "File:Ibn Tulun floor plan.jpg", imageinfo: info() }, 3: { index: 3, title: "File:tiny.jpg", imageinfo: info({ width: 200 }) } } } });
    expect(r).toEqual([{ title: "B mosque", url: "https://u/t.jpg", page: "https://c/x", credit: "Some One, CC BY-SA 4.0, Wikimedia Commons" }]);
  });
});
