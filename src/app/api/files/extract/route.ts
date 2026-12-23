import { NextResponse, type NextRequest } from "next/server";
import { extractFile, kindOf } from "@/lib/extract";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { authSession } from "@/lib/server/pi";

/** Vercel caps request bodies at 4.5 MB. */
const MAX_BYTES = 4 * 1024 * 1024;
/** Characters of text returned. Long documents are kept whole; the chat then
 * sends only the parts relevant to each question (see lib/client/docSearch). */
const MAX_CHARS = 1_000_000;

export const maxDuration = 60;

/**
 * POST /api/files/extract — multipart form with one `file`.
 * Returns { text, info, chars, truncated }. Files are processed in memory
 * and never stored. No Meta key is needed (no model call).
 */
export async function POST(req: NextRequest) {
  // Signed-in Pi users only: file parsing costs CPU time on the free plan.
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const limit = rateLimit(`extract:${session.uid}:${clientIp(req.headers)}`, 60, 60 * 60 * 1000);
  if (!limit.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  }
  // Refuse oversized bodies before parsing the form (self-hosted servers have no body limit).
  const declared = Number(req.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "too_large", message: "Files up to 4 MB can be read." }, { status: 413 });
  }
  let file: File | null = null;
  try {
    const form = await req.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ error: "bad_request", message: "Expected a multipart form with a file." }, { status: 400 });
  }
  if (!file) return NextResponse.json({ error: "bad_request", message: "No file." }, { status: 400 });
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "too_large", message: "Files up to 4 MB can be read." }, { status: 413 });
  }
  if (!kindOf(file.name, file.type)) {
    return NextResponse.json({ error: "unsupported", message: "This file type can't be read yet." }, { status: 415 });
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { text, info } = await extractFile(bytes, file.name, file.type);
    // A scan comes back as page markers with (almost) no text: the browser then reads it itself.
    const body = text.replace(/--- page \d+ ---/g, "").trim();
    const pages = Number(/(\d+) pages?/.exec(info ?? "")?.[1] ?? 0);
    if (!body || (pages > 0 && body.length / pages < 25)) {
      return NextResponse.json(
        { error: "empty", message: "No text found in this file." },
        { status: 422 },
      );
    }
    const truncated = text.length > MAX_CHARS;
    return NextResponse.json({
      text: truncated ? `${text.slice(0, MAX_CHARS)}\n…[truncated]` : text,
      info: info ?? null,
      chars: text.length,
      truncated,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "failed", message: err instanceof Error ? err.message : "Could not read the file." },
      { status: 422 },
    );
  }
}
