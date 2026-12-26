import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { assertRealFile } from "@/lib/extract/safe";
import { authSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 300;
const MAX_COLS = 30;

export const maxDuration = 30;

/** What a spreadsheet app would show in the cell (formats, merged cells, formula results). */
function cellText(cell: ExcelJS.Cell): string {
  // A merged range shows its value once, in its first cell.
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return "";
  let v: unknown = cell.value;
  if (v && typeof v === "object" && "formula" in (v as object)) {
    const r = (v as { result?: unknown }).result;
    if (r === undefined || r === null) return "—";
    v = typeof r === "object" && r && "error" in (r as object) ? String((r as { error: unknown }).error) : r;
  }
  if (typeof v === "number") {
    const fmt = cell.numFmt ?? "";
    if (fmt.includes("%")) return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
    return v.toLocaleString("en-US", { maximumFractionDigits: /0\.0/.test(fmt) ? 2 : 6 });
  }
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === "object" && "richText" in (v as object)) {
    return ((v as { richText: { text: string }[] }).richText ?? []).map((r) => r.text).join("");
  }
  if (v && typeof v === "object" && "text" in (v as object)) return String((v as { text: unknown }).text);
  return v === null || v === undefined ? "" : String(v);
}

/**
 * POST /api/files/preview — multipart `file` (.xlsx) → { sheets: [{ name, rows }] }
 * for the in-app spreadsheet preview. Values only (formulas show their
 * result), capped in size; nothing is stored.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("preview", session.uid, 60, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    const form = await req.formData();
    const f = form.get("file");
    if (!(f instanceof File) || f.size > MAX_BYTES) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const bytes = await f.arrayBuffer();
    assertRealFile(new Uint8Array(bytes), "xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const sheets = wb.worksheets.slice(0, 10).map((ws) => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length >= MAX_ROWS) return;
        const cells: string[] = [];
        for (let c = 1; c <= Math.min(ws.columnCount, MAX_COLS); c++) cells.push(cellText(row.getCell(c)));
        rows.push(cells);
      });
      return { name: ws.name, rows, rtl: ws.views?.[0]?.rightToLeft === true };
    });
    return NextResponse.json({ sheets });
  } catch {
    return NextResponse.json({ error: "unreadable" }, { status: 422 });
  }
}
