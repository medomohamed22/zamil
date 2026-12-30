import { spentOut } from "@/lib/server/beta";
import { after, NextResponse, type NextRequest } from "next/server";
import { track } from "@/lib/server/track";
import { AGENT_LIMITS, TASK_UNITS } from "@/lib/agentLimits";
import { parseMemories } from "@/lib/agent/request";
import { createTask, validTz } from "@/lib/tools/automation";
import { draftSkill } from "@/lib/agent/learn";
import { aiConfig, driverModel, usesClaude } from "@/lib/ai/config";
import { SpendMeter } from "@/lib/ai/spend";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { loadCodeProject } from "@/lib/tools/codeProject";
import { loadStudio } from "@/lib/tools/studio";
import { loadMiniApp } from "@/lib/tools/miniApps";
import { agentDb, authSession, piDb, piQuota, tierLimits, type Tier } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { kickTask, makePlan, plainTurns, uploadsIn } from "@/lib/server/tasks";

export const maxDuration = 300;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);

/**
 * POST /api/tasks { action, … } — agent mode, background tasks, schedules and skills
 * of the signed-in user: plan, start, get, stop, delete, overview, run_schedule,
 * toggle_schedule, delete_schedule, put_skill, delete_skill.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const uid = session.uid;
  const id = str(b.id, 80);
  const ok = (d: unknown) => NextResponse.json(d, { headers: { "Cache-Control": "no-store" } });
  const no = (error: string, status = 400, extra: object = {}) => NextResponse.json({ error, ...extra }, { status });
  const tierOf = async (): Promise<Tier> => (await piDb<{ tier?: Tier } | null>("user_get", { uid }))?.tier ?? "free";
  try {
    switch (b.action) {
      case "mini_app":
        return ok({ html: await loadMiniApp(uid, id) });
      case "code_project":
        return ok({ project: await loadCodeProject(uid, id) });
      case "studio":
        return ok({ job: await loadStudio(uid, id) });
      case "get":
        return ok(await agentDb("task_get", { uid, id }));
      case "overview": {
        const [o, tier] = await Promise.all([agentDb<object>("overview", { uid }), tierOf()]);
        return ok({ ...o, limits: AGENT_LIMITS[tier], tier });
      }
      case "stop":
        return ok(await agentDb("task_stop", { uid, id }));
      case "delete":
        return ok(await agentDb("task_delete", { uid, id }));
      case "delete_schedule":
        return ok(await agentDb("schedule_delete", { uid, id }));
      case "delete_skill":
        return ok(await agentDb("skill_delete", { uid, name: str(b.name, 60) }));
      case "put_skill": {
        const name = str(b.name, 60);
        const body = str(b.body, 8_000);
        if (!name || !body) return no("bad_request");
        if (!AGENT_LIMITS[await tierOf()].tasks) return no("paid_only", 403);
        return ok(await agentDb("skill_put", { uid, name, description: str(b.description, 240) || name, body }));
      }
      case "draft_skill": {
        if (await spentOut(uid)) return no("budget", 429);
        if (!(await sharedLimit("skill", uid, 12, 3_600_000)).ok) return no("rate_limited", 429);
        if (!AGENT_LIMITS[await tierOf()].tasks) return no("paid_only", 403);
        const name = str(b.skill, 60);
        const existing = name ? (await agentDb<{ name: string; description: string; body: string }[]>("skills", { uid })).find((s) => s.name === name) : undefined;
        if (name && !existing) return no("not_found", 404);
        const meter = new SpendMeter();
        try {
          const claude = usesClaude(await aiConfig(), session);
          const draft = await draftSkill(
            { apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() },
            driverModel(claude),
            { turns: plainTurns(b.messages, 14_000), steps: list(b.steps, 30, 160), existing },
            meter.add,
          );
          return draft ? ok(draft) : no("no_draft", 422);
        } finally {
          await meter.flush(uid);
        }
      }
      case "toggle_schedule": {
        const lim = AGENT_LIMITS[await tierOf()];
        return ok(await agentDb("schedule_toggle", { uid, id, enabled: b.enabled === true, max: b.kind === "reminder" ? lim.reminders : lim.schedules }));
      }
      case "plan": {
        if (await spentOut(uid)) return no("budget", 429);
        const prompt = str(b.prompt, 12_000);
        if (!prompt) return no("bad_request");
        if (!(await sharedLimit("plan", uid, 20, 3_600_000)).ok) return no("rate_limited", 429);
        if (!AGENT_LIMITS[await tierOf()].tasks) return no("paid_only", 403);
        const q = await piQuota(uid, "message", 1);
        if (!q.ok) return no("quota_exceeded", 429, { tier: q.tier, limit: q.limit });
        after(() => track(uid, ["agent_mode"]));
        return ok(await makePlan(uid, session.username, prompt, plainTurns(b.messages, 12_000)));
      }
      case "start": {
        const prompt = str(b.prompt, 12_000);
        if (!prompt) return no("bad_request");
        const tier = await tierOf();
        if (!AGENT_LIMITS[tier].tasks) return no("paid_only", 403);
        // Say so now rather than fail in the background.
        const st = await piDb<{ used?: { message?: number } }>("quota_status", { uid });
        const limit = tierLimits()[tier].message;
        if ((st.used?.message ?? 0) + TASK_UNITS > limit) return no("not_enough", 429, { needs: TASK_UNITS, left: Math.max(0, limit - (st.used?.message ?? 0)), tier });
        const title = str(b.title, 100) || prompt.slice(0, 60);
        const turns = plainTurns(b.messages);
        // The request itself is the job; don't say it twice.
        if (turns.at(-1)?.content === prompt) turns.pop();
        const taskId = await createTask({ uid, tier }, title, {
          prompt,
          plan: list(b.plan, 10, 300),
          turns,
          files: uploadsIn(b.messages),
          memories: parseMemories(b.memories),
          lang: b.lang === "en" ? "en" : "ar",
          tz: validTz(b.tz),
          assistantId: str(b.assistantId, 40) || undefined,
        }).catch(() => null);
        if (!taskId) return no("too_many", 409);
        kickTask(taskId);
        after(() => track(uid, ["task"]));
        return ok({ id: taskId, title });
      }
      default:
        return no("unknown_action");
    }
  } catch (e) {
    console.error(JSON.stringify({ event: "tasks_api", action: str(b.action, 30), error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return no("upstream_error", 502);
  }
}
