import { describe, expect, it } from "vitest";
import { asksLogo, meansAi, needsWords, putsLogo } from "@/lib/agent/words";
import { matchingSvg, oneColour, pickEntity, withoutPlate, type Entity } from "@/lib/tools/realLogo";
import { sameTwice } from "@/lib/tools/proof";

const logo = (file: string, more: object = {}) => ({ mainsnak: { datavalue: { value: file } }, rank: "normal", ...more });

describe("the logo of a company that exists", () => {
  const found: Record<string, Entity> = {
    Q1: { id: "Q1", labels: { en: { value: "Realme" } }, descriptions: { en: { value: "Chinese smartphone brand" } }, claims: { P154: [logo("Old.svg", { qualifiers: { P582: [] } }), logo("New.svg"), logo("Older.svg", { qualifiers: { P582: [] } })] } },
    Q2: { id: "Q2", labels: { en: { value: "Realme GT" } }, claims: { P154: [logo("GT.svg")] } },
    Q3: { id: "Q3", labels: { en: { value: "Gamal" } }, claims: {} },
  };
  it("takes the one in use now, only for the exact name", () => {
    expect(pickEntity("realme", ["Q2", "Q1"], found)?.file).toBe("New.svg");
    expect(pickEntity("Gamal", ["Q3"], found)).toBeNull();
    expect(pickEntity("real", ["Q1", "Q2"], found)).toBeNull();
  });
  it("turns it into one colour and opens the white parts", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"><rect width="40" height="20" fill="#ffc915"/><rect x="10" y="5" width="10" height="10" fill="#fff"/></svg>')).png().toBuffer();
    const { data } = await sharp(await oneColour(png, "#000000")).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * 60 + x) * 4, (y * 60 + x) * 4 + 4)];
    expect(at(3, 3)).toEqual([0, 0, 0, 255]);
    expect(at(15, 10)[3]).toBe(0);
    expect(at(55, 10)[3]).toBe(0);
  });
});

describe("a logo file that stands on a coloured plate", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 80 40"><g fill="none"><path d="m0 0h80v40h-80z" fill="#ffc915"/><path d="M20 10h40v20h-40z" fill="#111"/></g></svg>';
  it("leaves only the mark, in the picture and in the vector file", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    const cut = await withoutPlate(png, true);
    expect(cut).not.toBeNull();
    const black = await oneColour(cut!, "#000000");
    const raw = await sharp(black).raw().toBuffer();
    const at = (x: number, y: number) => [...raw.subarray((y * 400 + x) * 4, (y * 400 + x) * 4 + 4)];
    expect(at(10, 10)[3]).toBe(0);
    expect(at(200, 100)).toEqual([0, 0, 0, 255]);
    const out = await matchingSvg(svg, black, true, "#000000");
    expect(out).toContain("#000000");
    expect(out).not.toContain("ffc915");
  });
  it("keeps the plate under white letters, and leaves a clear file alone", async () => {
    const sharp = (await import("sharp")).default;
    const white = await sharp(Buffer.from(svg.replace("#111", "#fff"))).png().toBuffer();
    expect(await withoutPlate(white, true)).toBeNull();
    expect(await withoutPlate(white, false)).not.toBeNull();
    expect(await withoutPlate(await sharp(Buffer.from(svg.replace(/<path[^>]*ffc915"\/>/, ""))).png().toBuffer(), true)).toBeNull();
  });
});

describe("what was really asked for", () => {
  it("a logo put on a phone is no new logo and no poster", () => {
    const q = "طيب ما تعملي تصميم موبايل وحط علي الظهر اللوجو بشكل صحيح";
    expect(putsLogo(q)).toBe(true);
    expect(asksLogo(q)).toBe(false);
    expect(needsWords(q)).toBe(false);
    expect(needsWords("اعملي تصميم موبايل جديد")).toBe(false);
    for (const t of ["اعملي لوجو لمحل اسمه نور", "انا عايز اسمي يكون في الشعار", "حط اسمي في اللوجو", "انشاء لوجو شركة realme"]) expect(asksLogo(t), t).toBe(true);
    expect(needsWords("اعملي تصميم إعلان لمحل موبايلات")).toBe(true);
  });
  it("Ai as a means, not as a file", () => {
    for (const t of ["ابحث عن الشكل الرسمي لي لوجو الشركة و ولدة بي Ai", "ولّده بالـ AI".replace("ـ", ""), "اعمل الصورة ب ai"]) expect(meansAi(t), t).toBe(true);
    for (const t of ["عايز ملف ai", "اديني اللوجو بصيغة AI", "افتح تصميم ai"]) expect(meansAi(t), t).toBe(false);
  });
  it("sees one photo on two slides", () => {
    expect(sameTwice({ slides: [{ image_id: "web_c7a48ff2" }, { image_id: "web_13aae2e3" }] })).toBeNull();
    expect(sameTwice({ slides: [{ image_id: "web_c7a48ff2" }, { image_id: "web_c7a48ff2" }] })).toBe("web_c7a48ff2");
  });
});
