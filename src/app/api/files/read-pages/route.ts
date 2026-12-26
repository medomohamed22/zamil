import { NextResponse, type NextRequest } from "next/server";
import { SpendMeter } from "@/lib/ai/spend";
import { authSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { MAX_READ_PAGES, readAllowance, readImages } from "@/lib/server/readPages";

export const maxDuration = 120;

/**
 * POST /api/files/read-pages { images: [JPEG data URLs], first } → { text }
 * Pages of a document too large to upload, drawn on the user's device, a few at
 * a time. Nothing is stored.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("pages", session.uid, 60, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { images?: unknown; first?: unknown };
  const images = (Array.isArray(b.images) ? b.images : []).filter((u): u is string => typeof u === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u)).slice(0, 4);
  const first = typeof b.first === "number" && Number.isInteger(b.first) && b.first >= 1 && b.first <= MAX_READ_PAGES ? b.first : 1;
  if (!images.length) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const meter = new SpendMeter();
  try {
    const may = await readAllowance(session.uid, images.length);
    if (!may.ok) return NextResponse.json({ error: may.error }, { status: 429 });
    return NextResponse.json({ text: await readImages(images.slice(0, may.pages), first, meter, req.signal) });
  } catch (e) {
    console.error(JSON.stringify({ event: "read_pages_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  } finally {
    await meter.flush(session.uid);
  }
}
