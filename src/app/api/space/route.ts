import { NextResponse, type NextRequest } from "next/server";
import { AGENT_LIMITS } from "@/lib/agentLimits";
import { SpendMeter } from "@/lib/ai/spend";
import { agentDb, authSession, piDb, type Tier } from "@/lib/server/pi";
import { PublishError, publishPage, SITE } from "@/lib/server/pages";
import { sharedLimit } from "@/lib/server/rateLimit";
import { track } from "@/lib/server/track";
import { loadMiniApp } from "@/lib/tools/miniApps";

export const maxDuration = 60;

/** Reading, tidying up and reviewing always work, also after a pass has ended. */
const PLAIN = new Set(["summary", "rec_rows", "rec_delete", "rec_drop", "cards", "review", "card_delete", "deck_delete", "page_delete"]);

/** POST /api/space { do, … } — the signed-in user's records, study cards and published pages. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const uid = session.uid;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown, max = 80) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : undefined);
  const action = str(b.do, 20) ?? "";
  const no = (error: string, status = 400, more = {}) => NextResponse.json({ error, ...more }, { status });
  try {
    if (action === "publish") {
      if (!(await sharedLimit("publish", uid, 10, 3_600_000)).ok) return no("rate_limited", 429);
      const id = str(b.id, 40) ?? "";
      const [html, user] = await Promise.all([loadMiniApp(uid, id), piDb<{ tier?: Tier } | null>("user_get", { uid })]);
      if (!html) return no("gone", 404);
      const meter = new SpendMeter();
      try {
        const page = await publishPage({ uid, key: id, title: str(b.title, 120) || "Zamil", html, max: AGENT_LIMITS[user?.tier ?? "free"].pages, meter });
        await track(uid, ["publish"]);
        return NextResponse.json(page);
      } finally {
        await meter.flush(uid);
      }
    }
    if (!PLAIN.has(action)) return no("unknown_action");
    if (action === "review" && ![0, 1, 2].includes(Number(b.grade))) return no("bad_request");
    if (["review", "card_delete"].includes(action) && !/^\d{1,18}$/.test(str(b.id) ?? "")) return no("bad_request");
    const ids = Array.isArray(b.ids) ? b.ids.filter((x) => Number.isSafeInteger(x)).slice(0, 500) : undefined;
    if (action === "rec_delete" && !ids) return no("bad_request");
    const r = await agentDb<object>("space", { uid, do: action, id: str(b.id), list: str(b.list), ids, grade: b.grade, all: b.all === true, limit: action === "rec_rows" ? 2_000 : 200 });
    return NextResponse.json(action === "summary" ? { ...r, site: SITE } : r, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof PublishError) return no(e.code, e.code === "limit" ? 403 : 422, { message: e.message });
    console.error(JSON.stringify({ event: "space_api", action, error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return no("upstream_error", 502);
  }
}
