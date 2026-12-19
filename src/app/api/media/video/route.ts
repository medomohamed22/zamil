import { NextResponse, type NextRequest } from "next/server";
import { nonEmptyString } from "@/lib/agent/request";
import { baseUrlFromEnv, MetaApiError, videoContent } from "@/lib/meta/client";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

export const maxDuration = 60;

const VIDEO_ID = /^video_[a-z0-9]{8,40}$/;

/**
 * POST /api/media/video { id, apiKey? } — streams a finished video's MP4
 * from Meta to the browser (not buffered, so size limits don't apply to
 * the JSON chat stream). The key is used for this request only.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id : "";
  if (!VIDEO_ID.test(id)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const userKey = nonEmptyString(body.apiKey);
  const apiKey = userKey ?? process.env.META_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "invalid_key" }, { status: 401 });
  if (!userKey) {
    const limit = rateLimit(`video-dl:${clientIp(req.headers)}`, 20, 60 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
    }
  }
  try {
    const res = await videoContent({ apiKey, baseURL: baseUrlFromEnv() }, id, req.signal);
    return new Response(res.body, {
      headers: {
        "Content-Type": "video/mp4",
        ...(res.headers.get("content-length") ? { "Content-Length": res.headers.get("content-length") as string } : {}),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    const status = err instanceof MetaApiError ? (err.code === "invalid_key" ? 401 : err.status === 404 ? 404 : 502) : 502;
    return NextResponse.json({ error: "failed" }, { status });
  }
}
