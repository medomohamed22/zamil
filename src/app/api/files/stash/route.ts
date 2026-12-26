import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { matchesMime } from "@/lib/extract/safe";
import { mediaStoreEnabled, storeMedia } from "@/lib/server/media";
import { piStashQuota, authSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";

const MAX_BYTES = 4 * 1024 * 1024;
const IMAGE = new Set(["image/webp", "image/png", "image/jpeg"]);

/**
 * POST /api/files/stash — multipart `file` → { url } (stored 30 days).
 * Pi Browser can only download http(s) addresses, so a file that exists
 * only in the page (inline bytes) is stored first and downloaded from there.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!mediaStoreEnabled()) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  if (!(await sharedLimit("stash", session.uid, 40, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 64 * 1024) return NextResponse.json({ error: "too_large" }, { status: 413 });
  // Storage is shared by everyone, so each user gets a small daily allowance (kept in the database).
  const quota = await piStashQuota(session.uid, req.signal).catch(() => null);
  if (!quota?.ok) return NextResponse.json({ error: "quota_exceeded" }, { status: 429 });
  try {
    const form = await req.formData();
    const f = form.get("file");
    if (!(f instanceof File) || f.size === 0 || f.size > MAX_BYTES) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const mime = f.type.split(";")[0].trim();
    const kind = IMAGE.has(mime) ? "image" : mime === "video/mp4" ? "video" : "file";
    const prefix = kind === "image" ? "img" : kind === "video" ? "video" : "file";
    const bytes = Buffer.from(await f.arrayBuffer());
    if (!matchesMime(bytes, mime)) return NextResponse.json({ error: "unsupported" }, { status: 415 });
    const stored = await storeMedia({ id: `${prefix}_${randomBytes(10).toString("hex")}`, kind, mime, bytes, originalBytes: bytes.length, signal: req.signal });
    return NextResponse.json({ url: stored.url });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
