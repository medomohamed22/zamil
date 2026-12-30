import { spentOut } from "@/lib/server/beta";
import { after, NextResponse, type NextRequest } from "next/server";
import { EMPTY_OPS, extractMemoryOps, worthChecking } from "@/lib/agent/memoryExtract";
import { parseMemories } from "@/lib/agent/request";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { aiConfig, driverModel, usesClaude } from "@/lib/ai/config";
import { SpendMeter } from "@/lib/ai/spend";
import { tidyMemories } from "@/lib/agent/memoryTidy";
import { AGENT_LIMITS } from "@/lib/agentLimits";
import { authSession, piDb, type Tier } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/ai/memory { user, assistant, memories, project?, force? }
 * → { add, update, remove }. Automatic memory after a reply. Cheap: most
 * messages are skipped without a model call; the rest use the small model
 * with minimal reasoning. Doesn't count toward the daily message limit.
 *
 * { action: "tidy", memories, force? } → { plan }. The weekly tidy-up (paid
 * passes): at most once in six days for the account, or twice a day when asked for.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const apiKey = process.env.META_API_KEY?.trim();
  if (!apiKey) return NextResponse.json(EMPTY_OPS);
  if (await spentOut(session.uid)) return NextResponse.json(EMPTY_OPS);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === "tidy") return tidy(session, body, apiKey);
  const user = typeof body.user === "string" ? body.user.trim() : "";
  const assistant = typeof body.assistant === "string" ? body.assistant.trim() : "";
  if (!user || (!worthChecking(user) && body.force !== true)) return NextResponse.json(EMPTY_OPS);
  if (!rateLimit(`memory:${session.uid}`, 40, 60 * 60 * 1000).ok) return NextResponse.json(EMPTY_OPS);
  const project =
    body.project && typeof body.project === "object" && typeof (body.project as { name?: unknown }).name === "string"
      ? { name: String((body.project as { name: string }).name).slice(0, 80) }
      : null;
  const meter = new SpendMeter();
  after(() => meter.flush(session.uid));
  try {
    const claude = usesClaude(await aiConfig(), session);
    const ops = await extractMemoryOps(
      { apiKey, baseURL: baseUrlFromEnv() },
      driverModel(claude),
      { user, assistant, memories: parseMemories(body.memories), project },
      req.signal,
      meter.add,
    );
    return NextResponse.json(ops);
  } catch {
    return NextResponse.json(EMPTY_OPS);
  }
}

async function tidy(session: { uid: string; username?: string | null }, body: Record<string, unknown>, apiKey: string) {
  const items = parseMemories(body.memories).filter((m) => !m.projectId);
  if (items.length < 2) return NextResponse.json({ plan: null });
  const key = `tidy:${session.uid}`;
  const [u, last] = await Promise.all([
    piDb<{ tier?: Tier } | null>("user_get", { uid: session.uid }).catch(() => null),
    piDb<{ age_s?: number } | null>("kv_get", { key }).catch(() => null),
  ]);
  if (!AGENT_LIMITS[u?.tier ?? "free"].tasks) return NextResponse.json({ plan: null });
  const age = Number(last?.age_s ?? Infinity);
  const allowed = body.force === true ? rateLimit(`tidy:${session.uid}`, 2, 86_400_000).ok : age > 6 * 86_400;
  if (!allowed) return NextResponse.json({ plan: null });
  // Marked first, so two open devices don't both do it.
  await piDb("kv_put", { key, value: {} }).catch(() => null);
  const meter = new SpendMeter();
  after(() => meter.flush(session.uid));
  try {
    const claude = usesClaude(await aiConfig(), session);
    return NextResponse.json({ plan: await tidyMemories({ apiKey, baseURL: baseUrlFromEnv() }, driverModel(claude), items, meter.add) });
  } catch {
    return NextResponse.json({ plan: null });
  }
}
