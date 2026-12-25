import { NextResponse, type NextRequest } from "next/server";
import { isAdminUsername } from "@/lib/admin";
import { aiConfig, claudeEnded, claudeEnds, claudeReady, driverModel, saveAiConfig } from "@/lib/ai/config";
import { aiChat, usageMicros } from "@/lib/ai/chat";
import { EVAL_ESTIMATE_USD, evalPlan, runEval, type EvalTask } from "@/lib/ai/eval";
import { DRIVER_MODEL, EXPERT_MODEL, META_EXPERT_MODEL } from "@/lib/ai/models";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { SpendMeter } from "@/lib/ai/spend";
import { agentDb, authSession, piDb } from "@/lib/server/pi";

export const maxDuration = 120;

/** Test cases the owner made from real mistakes. */
const cases = (signal: AbortSignal) => agentDb<EvalTask[]>("quality_cases", {}, signal).catch(() => []);

/**
 * POST /api/admin/ai — owner only.
 *   { action: "get" }                  settings, spending ledger, measurement plan
 *   { action: "set", config }          change who uses Claude, the daily cap…
 *   { action: "test" }                 one tiny call per model, to check the key
 *   { action: "eval", task, model }    one measurement
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!isAdminUsername(session.username)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const meter = new SpendMeter();
  try {
    if (body.action === "set") {
      const patch = body.config && typeof body.config === "object" ? (body.config as Record<string, unknown>) : {};
      return NextResponse.json({ config: await saveAiConfig(patch) });
    }
    if (body.action === "test") {
      const results = await Promise.all(
        [...(claudeEnded() ? [] : [DRIVER_MODEL, EXPERT_MODEL]), driverModel(false), META_EXPERT_MODEL].map(async (model) => {
          const started = Date.now();
          try {
            const r = await aiChat({ apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() }, { model, reasoningEffort: "low", maxTokens: 50, signal: req.signal, messages: [{ role: "user", content: "Reply with the single word: ready" }] });
            meter.add(`test:${model}`, usageMicros(r.model ?? model, r.usage));
            const ok = Boolean(r.content.trim());
            return { model, ok, ms: Date.now() - started, ...(ok ? {} : { error: `empty reply (${r.finishReason ?? "no reason"})` }) };
          } catch (e) {
            return { model, ok: false, ms: Date.now() - started, error: e instanceof Error ? e.message.slice(0, 300) : "failed" };
          }
        }),
      );
      return NextResponse.json({ results });
    }
    if (body.action === "eval") {
      const r = await runEval(String(body.task), String(body.model), req.signal, String(body.task).startsWith("c_") ? await cases(req.signal) : []);
      meter.add(`eval:${r.model}`, r.micros);
      return NextResponse.json({ result: r });
    }
    const [config, spend, extra] = await Promise.all([aiConfig(true), piDb("spend_report", { days: 14 }, req.signal), cases(req.signal)]);
    return NextResponse.json({ config, claudeReady: claudeReady(), claudeEnds: claudeEnds(), claudeEnded: claudeEnded(), spend, plan: evalPlan(extra), estimateUsd: EVAL_ESTIMATE_USD }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "failed" }, { status: 502 });
  } finally {
    // Not charged to anyone's pass.
    await meter.flush(null);
  }
}
