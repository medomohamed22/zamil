import { after, NextResponse, type NextRequest } from "next/server";
import { isBeta } from "@/lib/edition";
import type { ToolContext } from "@/lib/agent/types";
import { authSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { isStoredMediaUrl } from "@/lib/server/media";
import { WorkshopError } from "@/lib/server/workshop";
import { editPhotoTool } from "@/lib/tools/workshop";
import { isUploadId } from "@/lib/uploadId";

export const maxDuration = 300;

const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const PHOTO = /^data:image\/(png|jpe?g|webp);base64,/;

/**
 * POST /api/photo — changes made by touching a photo. No model takes part: the same exact tool the assistant uses.
 * { chatId, source: {id, url, original?}, objects: [{name, box, points, not, mask}], changes: [...] } → { image }
 */
export async function POST(req: NextRequest) {
  if (!isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("touch", session.uid, 40, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as { chatId?: unknown; source?: { id?: unknown; url?: unknown; original?: unknown }; objects?: unknown; changes?: unknown };
  const id = typeof b.source?.id === "string" && /^[\w-]{4,60}$/.test(b.source.id) ? b.source.id : "";
  const url = typeof b.source?.url === "string" && (isStoredMediaUrl(b.source.url) || (PHOTO.test(b.source.url) && b.source.url.length < 4_000_000)) ? b.source.url : "";
  const objects = (Array.isArray(b.objects) ? b.objects : []).slice(0, 8) as Record<string, unknown>[];
  const changes = (Array.isArray(b.changes) ? b.changes : []).slice(0, 16) as Record<string, unknown>[];
  if (!id || !url || !changes.length) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const masks = new Map<string, Buffer>();
  for (const o of objects) {
    const m = typeof o.mask === "string" && o.mask.length < 1_500_000 ? PNG.exec(o.mask) : null;
    if (m && typeof o.name === "string") masks.set(o.name, Buffer.from(m[1], "base64"));
    delete o.mask;
  }
  const chat = typeof b.chatId === "string" ? b.chatId.slice(0, 80) : "touch";
  const tool = editPhotoTool({ uid: session.uid, chat, files: new Map(), later: (work) => after(work), direct: true, masks });
  const ctx = {
    emit: () => undefined,
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(240_000)]),
    imageRefs: new Map([[id, url]]),
    originals: isUploadId(b.source?.original) ? new Map([[id, b.source.original as string]]) : undefined,
    siteUrls: new Set(),
  } as unknown as ToolContext;
  try {
    const r = await tool.run({ file: id, objects, changes, give: true }, ctx);
    const image = r.images?.[0];
    if (!image) {
      console.error(JSON.stringify({ event: "touch_failed", error: r.text.slice(0, 300) }));
      return NextResponse.json({ error: /NOT SAVED: ([^\n]{0,200})/.exec(r.text) ? "not_possible" : "failed" }, { status: 422 });
    }
    return NextResponse.json({ image: { ...image, from: id } });
  } catch (e) {
    if (req.signal.aborted) return NextResponse.json({ error: "aborted" }, { status: 499 });
    console.error(JSON.stringify({ event: "touch_failed", error: e instanceof Error ? e.message.slice(0, 300) : "" }));
    return NextResponse.json({ error: e instanceof WorkshopError ? "busy" : "failed" }, { status: 503 });
  }
}
