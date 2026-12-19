import { NextResponse, type NextRequest } from "next/server";
import { EMPTY_OPS, extractMemoryOps, worthChecking } from "@/lib/agent/memoryExtract";
import { parseMemories } from "@/lib/agent/request";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { DEFAULT_CHAT_MODEL } from "@/lib/meta/models";
import { sessionFromHeaders } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/ai/memory { user, assistant, memories, project?, force? }
 * → { add, update, remove }. Automatic memory after a reply. Cheap: most
 * messages are skipped without a model call; the rest use the small model
 * with minimal reasoning. Doesn't count toward the daily message limit.
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const apiKey = process.env.META_API_KEY?.trim();
  if (!apiKey) return NextResponse.json(EMPTY_OPS);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const user = typeof body.user === "string" ? body.user.trim() : "";
  const assistant = typeof body.assistant === "string" ? body.assistant.trim() : "";
  if (!user || (!worthChecking(user) && body.force !== true)) return NextResponse.json(EMPTY_OPS);
  if (!rateLimit(`memory:${session.uid}`, 40, 60 * 60 * 1000).ok) return NextResponse.json(EMPTY_OPS);
  const project =
    body.project && typeof body.project === "object" && typeof (body.project as { name?: unknown }).name === "string"
      ? { name: String((body.project as { name: string }).name).slice(0, 80) }
      : null;
  try {
    const ops = await extractMemoryOps(
      { apiKey, baseURL: baseUrlFromEnv() },
      DEFAULT_CHAT_MODEL,
      { user, assistant, memories: parseMemories(body.memories), project },
      req.signal,
    );
    return NextResponse.json(ops);
  } catch {
    return NextResponse.json(EMPTY_OPS);
  }
}
