import { spentOut } from "@/lib/server/beta";
import { after, NextResponse, type NextRequest } from "next/server";
import { track } from "@/lib/server/track";
import { randomBytes } from "node:crypto";
import { AGENT_LIMITS } from "@/lib/agentLimits";
import { ASSISTANT_ICONS } from "@/lib/assistants";
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import { aiConfig, driverModel, usesClaude } from "@/lib/ai/config";
import { SpendMeter } from "@/lib/ai/spend";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { agentDb, authSession, piDb, type Tier } from "@/lib/server/pi";
import { noteFile } from "@/lib/server/fileNotes";
import { sharedLimit, rateLimit } from "@/lib/server/rateLimit";
import { indexParts } from "@/lib/tools/library";

export const maxDuration = 60;

/** One file: about 800 pages of text. */
const MAX_FILE_CHARS = 1_200_000;

const DRAFTER = `You design a specialised assistant for the user of Zamil, an AI assistant app, from their short description.
- instructions: how this specialist works, written to the assistant ("You…"), in the user's language, under 220 words: what it is expert in, how it approaches the user's requests, what it asks before working, the shape and tone of its answers, what it must check or avoid in this field. Concrete and practical; no empty praise.
- Fields with real risk (health, law, money): include giving general information, stating limits and advising a professional for decisions.
- starters: 3 short things the user would really ask it.
Reply with JSON only: {"name":"1-3 words","description":"one sentence","icon":"${ASSISTANT_ICONS.join("|")}","instructions":"…","starters":["…","…","…"]}`;

/**
 * POST /api/studio { action, … } — the signed-in user's assistants and file library:
 * list, put_assistant, delete_assistant, draft_assistant, add_file, delete_file.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const uid = session.uid;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
  const ok = (d: unknown) => NextResponse.json(d, { headers: { "Cache-Control": "no-store" } });
  const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
  try {
    const tier = (await piDb<{ tier?: Tier } | null>("user_get", { uid }))?.tier ?? "free";
    const lim = AGENT_LIMITS[tier];
    if (b.action === "list") return ok({ ...(await agentDb<object>("studio", { uid })), limits: lim });
    // Deleting always works, also after a pass has ended.
    if (b.action === "delete_assistant") return ok(await agentDb("assistant_delete", { uid, id: str(b.id, 40) }));
    if (b.action === "delete_file") return ok(await agentDb("file_delete", { uid, id: str(b.id, 40) }));
    if (!lim.tasks) return no("paid_only", 403);

    if (b.action === "put_assistant") {
      const name = str(b.name, 60);
      const instructions = str(b.instructions, 6_000);
      if (!name || !instructions) return no("bad_request");
      const id = /^as_[0-9a-f]{16}$/.test(str(b.id, 40)) ? str(b.id, 40) : `as_${randomBytes(8).toString("hex")}`;
      const r = await agentDb<{ ok: boolean; error?: string }>("assistant_put", {
        uid, id, name, instructions,
        icon: (ASSISTANT_ICONS as readonly string[]).includes(str(b.icon, 20)) ? b.icon : "sparkle",
        description: str(b.description, 240),
        skills: list(b.skills, 20, 60),
        file_ids: list(b.file_ids, 50, 40),
        starters: list(b.starters, 4, 120),
        max: lim.assistants,
      });
      if (r.ok && !b.id) after(() => track(uid, ["assistant_new"]));
      return ok({ ...r, id });
    }
    if (b.action === "draft_assistant") {
      const idea = str(b.idea, 1_000);
      if (!idea) return no("bad_request");
      if (await spentOut(uid)) return no("budget", 429);
      if (!(await sharedLimit("assistant", uid, 12, 3_600_000)).ok) return no("rate_limited", 429);
      const meter = new SpendMeter();
      try {
        const model = driverModel(usesClaude(await aiConfig(), session));
        const r = await aiChat(
          { apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() },
          { model, reasoningEffort: "low", maxTokens: 1_200, messages: [{ role: "system", content: DRAFTER }, { role: "user", content: idea }] },
        );
        meter.add(`assistant:${r.model ?? model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
        const d = JSON.parse(/\{[\s\S]*\}/.exec(r.content)?.[0] ?? "{}") as Record<string, unknown>;
        if (!str(d.name, 60) || !str(d.instructions, 6_000)) return no("no_draft", 422);
        return ok({ name: str(d.name, 60), description: str(d.description, 240), icon: str(d.icon, 20), instructions: str(d.instructions, 6_000), starters: list(d.starters, 4, 120) });
      } finally {
        await meter.flush(uid);
      }
    }
    if (b.action === "add_file") {
      const name = str(b.name, 160);
      const text = str(b.text, MAX_FILE_CHARS);
      if (!name || text.length < 2) return no("bad_request");
      const id = `f_${randomBytes(5).toString("hex")}`;
      const parts = indexParts(text, name);
      const r = await agentDb<{ ok: boolean; error?: string }>("file_put", {
        uid, id, name, info: str(b.info, 160), chars: text.length, parts, max_files: lim.files, max_chars: lim.fileChars,
      });
      if (r.ok) {
        after(() => track(uid, ["library_add"]));
        // The file can be searched right away; the notes make it easier to find a little later.
        if (rateLimit(`filenotes:${uid}`, 20, 86_400_000).ok) after(() => noteFile({ session, tier, id, name, parts: parts.map((p) => p.t) }));
      }
      return ok({ ...r, id });
    }
    return no("unknown_action");
  } catch (e) {
    console.error(JSON.stringify({ event: "studio_api", action: str(b.action, 30), error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return no("upstream_error", 502);
  }
}
