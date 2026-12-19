import { NextResponse, type NextRequest } from "next/server";
import { chatCaps, piDb, sessionFromHeaders } from "@/lib/server/pi";

const MAX_BODY = 4_000_000;

/**
 * POST /api/sync { op, ... } — the signed-in user's chats, memories and projects.
 *   pull   { since? }   → { chats changed after `since` (ms), state }
 *   push   { chats }    → stores newer copies (whole chats)
 *   patch  { chats: [{id, meta, order, messages}] } → only changed messages;
 *                         → { need_full: ids } for chats the server can't rebuild
 *   delete { ids? }     → deletes some or all chats
 *   state  { memories, projects }
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (Number(req.headers.get("content-length")) > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const body = (await req.json().catch(() => ({}))) as { op?: string; chats?: unknown; ids?: unknown; since?: unknown; memories?: unknown; projects?: unknown };
  const uid = session.uid;
  try {
    if (body.op === "pull") {
      const [chats, state] = await Promise.all([piDb("chats_pull", { uid, since: Number.isFinite(Number(body.since)) ? Number(body.since) : 0 }, req.signal), piDb("state_get", { uid }, req.signal)]);
      return NextResponse.json({ chats, state });
    }
    if (body.op === "push" && Array.isArray(body.chats)) {
      await piDb("chats_push", { uid, chats: body.chats.slice(0, 50), caps: chatCaps() }, req.signal);
      return NextResponse.json({ ok: true });
    }
    if (body.op === "patch" && Array.isArray(body.chats)) {
      const r = await piDb<{ need_full?: string[] }>("chats_patch", { uid, chats: body.chats.slice(0, 50), caps: chatCaps() }, req.signal);
      return NextResponse.json({ ok: true, need_full: Array.isArray(r?.need_full) ? r.need_full : [] });
    }
    if (body.op === "delete") {
      await piDb("chats_delete", Array.isArray(body.ids) ? { uid, ids: body.ids.slice(0, 500) } : { uid }, req.signal);
      return NextResponse.json({ ok: true });
    }
    if (body.op === "state") {
      await piDb(
        "state_put",
        { uid, memories: Array.isArray(body.memories) ? body.memories.slice(0, 200) : [], projects: Array.isArray(body.projects) ? body.projects.slice(0, 50) : [] },
        req.signal,
      );
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
