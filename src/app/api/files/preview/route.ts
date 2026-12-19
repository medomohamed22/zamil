import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { sessionFromHeaders } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 300;
const MAX_COLS = 30;

export const maxDuration = 30;

/**
 * POST /api/files/preview — multipart `file` (.xlsx) → { sheets: [{ name, rows }] }
 * for the in-app spreadsheet preview. Values only (formulas show their
 * result), capped in size; nothing is stored.
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!rateLimit(`preview:${session.uid}`, 60, 60 * 60 * 1000).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  try {
    const form = await req.formData();
    const f = form.get("file");
    if (!(f instanceof File) || f.size > MAX_BYTES) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const sheets = wb.worksheets.slice(0, 10).map((ws) => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length >= MAX_ROWS) return;
        const cells: string[] = [];
        for (let c = 1; c <= Math.min(ws.columnCount, MAX_COLS); c++) cells.push(row.getCell(c).text ?? "");
        rows.push(cells);
      });
      return { name: ws.name, rows, rtl: ws.views?.[0]?.rightToLeft === true };
    });
    return NextResponse.json({ sheets });
  } catch {
    return NextResponse.json({ error: "unreadable" }, { status: 422 });
  }
}
