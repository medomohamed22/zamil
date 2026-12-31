import { after, NextResponse, type NextRequest } from "next/server";
import { SpendMeter } from "@/lib/ai/spend";
import { isBeta } from "@/lib/edition";
import { isDesignFile } from "@/lib/designFile";
import { kindOf } from "@/lib/extract";
import { authSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { isUploadId } from "@/lib/uploadId";
import { MAX_UPLOAD_BYTES, openUpload, startUpload, uploadLink } from "@/lib/server/uploads";

export const maxDuration = 200;

/**
 * POST /api/files/upload
 *   { name, mime, size }  → { id, url }: the client PUTs the original file to url
 *   { open: id }          → { text, info, seen }: the file is read (the chat doesn't wait for this)
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { name?: unknown; mime?: unknown; size?: unknown; open?: unknown; made?: unknown; photo?: unknown; link?: unknown };
  if (b.link !== undefined) {
    const url = isUploadId(b.link) ? await uploadLink(session.uid, b.link).catch(() => null) : null;
    return url ? NextResponse.json({ url }) : NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (b.open !== undefined) {
    if (!isUploadId(b.open)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const id = b.open;
    const meter = new SpendMeter();
    const work = openUpload(session.uid, id, meter).finally(() => meter.flush(session.uid));
    // Finish even if the person closes the app: their next question needs it.
    after(() => work.catch(() => undefined));
    const r = await work.catch(() => null);
    if (!r) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (r.state !== "ready") return NextResponse.json({ error: "unreadable" }, { status: 422 });
    return NextResponse.json({ text: r.text ?? "", info: r.info ?? null, seen: Boolean(r.fileId) });
  }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 160) : "";
  const mime = typeof b.mime === "string" ? b.mime.slice(0, 120) : "";
  const size = Number(b.size) || 0;
  if (!name || size <= 0) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  // Files Studio made on the device, only passing through to be downloaded.
  const made = b.made === true && /^(video\/(mp4|webm)|image\/(gif|png|jpeg)|audio\/(mpeg|wav))$/.test(mime);
  // The photo itself, next to the small copy the model looks at: changes are made on this one.
  const photo = isBeta() && b.photo === true && /^image\/(jpeg|png|webp)$/.test(mime);
  if (!made && !photo && !kindOf(name, mime) && !isDesignFile(name)) return NextResponse.json({ error: "unsupported" }, { status: 415 });
  if (!(await sharedLimit("upload", session.uid, 40, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    return NextResponse.json(await startUpload(session.uid, { name, mime, size }));
  } catch (e) {
    console.error(JSON.stringify({ event: "start_upload_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
