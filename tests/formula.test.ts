import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { evaluate } from "@/lib/tools/documents/formula";
import { createPdf, createXlsx, docOptions } from "@/lib/tools/documents/documents";

const val = (rows: (string | number)[][], r: number, c: number) => evaluate([{ name: "S", rows }]).values.get(`S!${r}:${c}`);

describe("spreadsheet formulas", () => {
  it("calculates", () => {
    expect(val([[2, 3, "=A1*B1+1"]], 0, 2)).toBe(7);
    expect(val([["x"], [2], [3], ["=SUM(A1:A3)"]], 3, 0)).toBe(5);
    expect(val([["=-(1+2)^2/3"]], 0, 0)).toBe(3);
    expect(val([[10, '=IF(A1>5,"كبير","صغير")']], 0, 1)).toBe("كبير");
    expect(val([["=ROUND(10/3,2)"]], 0, 0)).toBe(3.33);
    expect(val([[200, "=A1*14%"]], 0, 1)).toBe(28);
    expect(val([["=B1", "=C1*2", 4]], 0, 0)).toBe(8);
  });
  it("reads other sheets", () => {
    const r = evaluate([{ name: "المبيعات", rows: [["المبلغ"], [5], [7]] }, { name: "ملخص", rows: [["=SUM('المبيعات'!A2:A100)"], ["=SUM(المبيعات!A2:A3)*2"]] }]);
    expect(r.values.get("ملخص!0:0")).toBe(12);
    expect(r.values.get("ملخص!1:0")).toBe(24);
  });
  it("names what is wrong, and leaves what it doesn't know to Excel", () => {
    expect(evaluate([{ name: "S", rows: [["سعر", "=A1*2"]] }]).problems[0]).toContain("as a number");
    expect(evaluate([{ name: "S", rows: [["=B1", "=A1"]] }]).problems[0]).toContain("circle");
    expect(evaluate([{ name: "S", rows: [["=غير!A1"]] }]).problems[0]).toContain("does not exist");
    const v = evaluate([{ name: "S", rows: [["=VLOOKUP(1,B1:C2,2)"]] }]);
    expect(v.problems).toEqual([]);
    expect(v.values.get("S!0:0")).toBeNull();
  });
  it("writes live formulas with their results, and skips sums that mean nothing", async () => {
    const r = await createXlsx({
      title: "بقالة",
      sheets: [
        { name: "المشتريات", headers: ["البند", "الكمية", "سعر الوحدة", "الإجمالي"], rows: [["أرز", "5", "180", "=B2*C2"], ["عيش", "20", "2", "=B3*C3"]], totals: true },
        { name: "الملخص", headers: ["البند", "القيمة"], rows: [["المشتريات", "=SUM('المشتريات'!D2:D3)"]] },
      ],
    });
    expect(r.text).not.toContain("problems_found");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.files![0].base64, "base64") as unknown as ArrayBuffer);
    const s = wb.getWorksheet("المشتريات")!;
    expect(s.getCell("D2").value).toMatchObject({ formula: "B2*C2", result: 900 });
    expect(s.getCell("D4").value).toMatchObject({ result: 940 });
    expect(s.getCell("C4").value).toBeNull();
    expect(wb.getWorksheet("الملخص")!.getCell("B2").value).toMatchObject({ result: 940 });
  });
});

describe("papers", () => {
  const long = [{ heading: "مقدمة", paragraphs: Array(12).fill("نص طويل ".repeat(40)) }];
  it("keeps covers for long reports", () => {
    expect(docOptions({ title: "فاتورة", cover: { subtitle: "بيع" }, sections: long }).cover).toBeNull();
    expect(docOptions({ title: "تقرير", cover: {}, sections: [{ heading: "قصير" }] }).cover).toBeNull();
    expect(docOptions({ title: "دراسة السوق", cover: {}, sections: long }).cover).not.toBeNull();
    expect(docOptions({ title: "عرض", cover: {}, slides: [] }).cover).not.toBeNull();
  });
  it("fits one page when asked", async () => {
    const args = { title: "Agenda", sections: Array.from({ length: 6 }, (_, i) => ({ heading: `Part ${i}`, bullets: Array(5).fill("A point to discuss in the meeting") })) };
    expect((await createPdf(args)).text).toContain("2 page(s)");
    expect((await createPdf({ ...args, one_page: true })).text).toContain("1 page(s)");
  });
  it("makes a certificate of one landscape page", async () => {
    const r = await createPdf({ title: "شهادة تقدير", certificate: { name: "مريم أحمد", text: "لحصولها على المركز الأول" } });
    const { PDFDocument } = await import("pdf-lib");
    const d = await PDFDocument.load(Buffer.from(r.files![0].base64, "base64"));
    expect(d.getPageCount()).toBe(1);
    expect(d.getPage(0).getWidth()).toBeGreaterThan(d.getPage(0).getHeight());
  });
});
