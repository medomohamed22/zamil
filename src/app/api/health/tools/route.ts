import { NextResponse, type NextRequest } from "next/server";
import { currencyTool, newsTool, prayerTimesTool, weatherTool, wikipediaTool } from "@/lib/tools/info";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import type { Tool, ToolContext } from "@/lib/agent/types";

export const maxDuration = 30;

/**
 * GET /api/health/tools — checks the free live-data APIs (weather, currency,
 * Wikipedia, news) from this deployment. No model call; rate-limited.
 */
export async function GET(req: NextRequest) {
  const limit = rateLimit(`health-tools:${clientIp(req.headers)}`, 10, 60 * 60 * 1000);
  if (!limit.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const ctx: ToolContext = { apiKey: "", baseURL: "", model: "", thinking: "low", imageRefs: new Map(), serverKey: false, clientId: "health", memories: [], emit: () => {}, signal: req.signal };
  const checks: [string, Tool, Record<string, unknown>][] = [
    ["weather", weatherTool, { city: "Cairo", days: 1 }],
    ["currency", currencyTool, { amount: 1, from: "USD", to: ["EGP"] }],
    ["wikipedia", wikipediaTool, { query: "نجيب محفوظ" }],
    ["news", newsTool, { topic: "technology" }],
    ["prayer", prayerTimesTool, { city: "Cairo" }],
  ];
  const results = await Promise.all(
    checks.map(async ([name, tool, args]) => {
      const t = Date.now();
      try {
        const r = await tool.run(args, ctx);
        return { name, ok: true, ms: Date.now() - t, sample: r.text.slice(0, 120) };
      } catch (err) {
        return { name, ok: false, ms: Date.now() - t, error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );
  return NextResponse.json({ ok: results.every((r) => r.ok), results }, { headers: { "Cache-Control": "no-store" } });
}
