import { describe, expect, it } from "vitest";
import { calculateTool, evaluate } from "@/lib/tools/calculate";
import { loadSkills, parseSkill } from "@/lib/skills/loader";
import { isPrivateAddress, assertPublicUrl } from "@/lib/server/safeUrl";
import { extractFile, extractHtml, kindOf } from "@/lib/extract";
import { readFileSync } from "node:fs";
import { createDocx, createPdf, createPptx, createXlsx, docOptions } from "@/lib/tools/documents/documents";
import { todoTool } from "@/lib/tools/todo";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import { buildTools } from "@/lib/tools";

describe("calculate", () => {
  it("handles precedence, powers, functions and Arabic digits", () => {
    expect(evaluate("2 + 3 * 4")).toBe(14);
    expect(evaluate("2^3^2")).toBe(512);
    expect(evaluate("-(4 - 10) / 3")).toBe(2);
    expect(evaluate("round(4800/7, 2)")).toBe(685.71);
    expect(evaluate("١٢٠٠ × ١٫٥")).toBe(1800);
    expect(evaluate("1,250 * 12")).toBe(15000);
    expect(evaluate("max(3, sqrt(16), 2)")).toBe(4);
    expect(evaluate("min(5,100)")).toBe(5);
    expect(evaluate("max(1,000)")).toBe(1);
    expect(evaluate("1,250,000 / 2")).toBe(625000);
  });
  it("rejects code and bad input", () => {
    expect(() => evaluate("process.exit()")).toThrow();
    expect(() => evaluate("1/0")).toThrow(/zero/);
    expect(() => evaluate("(1+2")).toThrow(/\)/);
  });
  it("formats without float noise", async () => {
    expect((await calculateTool.run({ expression: "0.1+0.2" }, {} as never)).text).toBe("0.1+0.2 = 0.3");
  });
});

describe("skills", () => {
  it("parses frontmatter", () => {
    expect(parseSkill("---\nname: x\ndescription: when y\n---\n# Body")).toEqual({ name: "x", description: "when y", body: "# Body" });
    expect(parseSkill("no frontmatter")).toBeNull();
  });
  it("loads the repo skills with names and descriptions", () => {
    const skills = loadSkills();
    expect(skills.map((s) => s.name)).toEqual(
      expect.arrayContaining(["arabic-documents", "image-prompting", "email-writing", "research-report"]),
    );
    for (const s of skills) {
      expect(s.description.length).toBeGreaterThan(30);
      expect(s.body.length).toBeLessThan(16_000);
    }
  });
  it("lists skills in the system prompt only when load_skill is available", () => {
    const skills = [{ name: "a", description: "use for a", body: "" }];
    const withTool = buildSystemPrompt(buildTools({ webSearch: true }), skills, new Date("2026-12-19"));
    expect(withTool).toContain("- a: use for a");
    expect(withTool).toContain("Today's date: Saturday 2026-12-19");
    expect(buildSystemPrompt([], skills)).not.toContain("# Skills");
  });
});

describe("safeUrl", () => {
  it("flags private and special addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("rejects bad schemes, ports and local hosts before any request", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow(/http/);
    await expect(assertPublicUrl("http://localhost/")).rejects.toThrow();
    await expect(assertPublicUrl("http://127.0.0.1/")).rejects.toThrow();
    await expect(assertPublicUrl("http://[::1]/")).rejects.toThrow();
    await expect(assertPublicUrl("http://8.8.8.8:8080/")).rejects.toThrow(/port/);
    await expect(assertPublicUrl("https://user:pw@example.com/")).rejects.toThrow(/credentials/);
  });
});

describe("extraction round-trip", () => {
  const doc = {
    title: "تقرير تجريبي",
    sections: [{ heading: "الملخص", paragraphs: ["المبيعات زادت بنسبة 18%."], bullets: ["نقطة أولى"] }],
    table: { headers: ["الشهر", "القيمة"], rows: [["يناير", "100"]] },
  };
  const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

  it("reads back a Word file we created", async () => {
    const f = (await createDocx(doc)).files![0];
    const r = await extractFile(bytes(f.base64), f.name, f.mime);
    expect(r.text).toContain("المبيعات زادت بنسبة 18%");
    expect(r.text).toContain("يناير");
  });

  it("reads back an Excel file we created", async () => {
    const f = (await createXlsx({ title: "Sheet", headers: ["Item", "Price"], rows: [["Tea", "12.5"]] })).files![0];
    const r = await extractFile(bytes(f.base64), f.name, f.mime);
    expect(r.text).toMatch(/Item \| Price/);
    expect(r.text).toMatch(/Tea \| 12\.5/);
  });

  it("reads back an English PDF we created", async () => {
    const f = (await createPdf({ title: "Report", sections: [{ paragraphs: ["Revenue grew 18 percent."] }] })).files![0];
    const r = await extractFile(bytes(f.base64), f.name, f.mime);
    expect(r.info).toMatch(/PDF, 1 page/);
    expect(r.text).toContain("Revenue grew 18 percent.");
  });

  it("extracts readable HTML and knows file kinds", () => {
    const r = extractHtml("<html><head><title>T</title><script>x()</script></head><body><h1>Hi</h1><p>One</p><ul><li>a</li><li>b</li></ul></body></html>");
    expect(r.title).toBe("T");
    expect(r.text).toContain("# Hi");
    expect(r.text).toContain("- a");
    expect(r.text).not.toContain("x()");
    expect(kindOf("a.csv", "")).toBe("text");
    expect(kindOf("a.exe", "application/octet-stream")).toBeNull();
  });
});

describe("todo_write", () => {
  it("normalizes items and reports progress", async () => {
    const r = await todoTool.run(
      { todos: [{ content: "Search", status: "completed" }, { content: "Write", status: "weird" }, { content: "" }] },
      {} as never,
    );
    expect(r.todos).toEqual([
      { content: "Search", status: "completed" },
      { content: "Write", status: "pending" },
    ]);
    expect(r.text).toContain("1/2");
  });
});

describe("zip bomb guard", () => {
  it("measures real Office files and refuses a forged huge one", async () => {
    const { zipUncompressedSize } = await import("@/lib/extract");
    const f = (await createDocx({ title: "x" })).files![0];
    const bytes = new Uint8Array(Buffer.from(f.base64, "base64"));
    const size = zipUncompressedSize(bytes)!;
    expect(size).toBeGreaterThan(1000);
    expect(size).toBeLessThan(5_000_000);
    // Forge every entry's uncompressed size to 1 GB.
    const forged = bytes.slice();
    const v = new DataView(forged.buffer);
    for (let i = 0; i < forged.length - 46; i++) if (v.getUint32(i, true) === 0x02014b50) v.setUint32(i + 24, 1 << 30, true);
    await expect(extractFile(forged, "a.docx", "")).rejects.toThrow(/too much data/);
    await expect(extractFile(new Uint8Array([1, 2, 3]), "a.xlsx", "")).rejects.toThrow(/damaged/);
  });
});

describe("richer documents", () => {
  const img = async () => readFileSync("tests/fixtures/apple.webp");
  it("PDF with cover, accent, picture and page numbers", async () => {
    const opts = { ...docOptions({ accent_color: "#C0392B", cover: { subtitle: "Q3 2026", author: "Zamil" }, sections: [{ paragraphs: ["long ".repeat(800)] }] }), loadImage: img };
    const r = await createPdf({ title: "Sales Report", sections: [{ heading: "Summary", paragraphs: ["Revenue grew."], image_id: "img_x" }] }, opts);
    const f = r.files![0];
    expect(f.outline).toEqual(["Sales Report", "Summary"]);
    const text = (await extractFile(new Uint8Array(Buffer.from(f.base64, "base64")), f.name, f.mime)).text;
    expect(text).toContain("Q3 2026");
    expect(text).toMatch(/1 \/ 1/);
    expect(r.text).toMatch(/2 page\(s\), with cover/);
  });
  it("Word with cover and verification", async () => {
    const r = await createDocx({ title: "تقرير", cover: { subtitle: "ملخص" }, sections: [{ heading: "المقدمة", paragraphs: ["نص"] }] });
    expect(r.text).toMatch(/Verified: all 2 headings/);
  });
  it("Excel: sheets, real numbers, percent and totals", async () => {
    const r = await createXlsx({ title: "Budget", sheets: [{ name: "Q1", headers: ["Item", "Cost", "Share"], rows: [["Rent", "1,250", "50%"], ["Food", "750.5", "30%"]], totals: true }, { name: "Q2", headers: ["Item"], rows: [["x"]] }] });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.files![0].base64, "base64") as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Q1")!;
    expect(ws.getCell("B4").value).toBe(1250);
    expect(ws.getCell("C4").value).toBe(0.5);
    expect((ws.getCell("B6").value as { formula: string }).formula).toBe("SUM(B4:B5)");
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Q1", "Q2"]);
    expect(r.text).toMatch(/Verified/);
  });
  it("PowerPoint with chart, picture and notes", async () => {
    const opts = { ...docOptions({}), loadImage: img };
    const r = await createPptx({ title: "Deck", slides: [
      { title: "Growth", bullets: ["Up 18%"], chart: { type: "bar", labels: ["Q1", "Q2"], series: [{ name: "Sales", values: [10, 12] }] }, notes: "Say hi" },
      { title: "Product", image_id: "img_x" },
    ] }, opts);
    expect(r.text).toMatch(/3 slides, 1 chart\(s\), 1 picture\(s\)/);
  });
});
