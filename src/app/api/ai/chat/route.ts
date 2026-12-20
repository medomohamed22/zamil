import { after, NextResponse, type NextRequest } from "next/server";
import { fitToBudget } from "@/lib/agent/context";
import { generateLocalDemo } from "@/lib/agent/demo";
import { runAgent } from "@/lib/agent/loop";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import {
  contentText,
  labelUploads,
  nonEmptyString,
  normalizeTurns,
  parseImageRefs,
  parseMemories,
  parseSummary,
  applyToolHint,
  hintGroups,
  parseToolHint,
  applyRewrite,
  parseRewrite,
  parseProject,
  projectTurns,
} from "@/lib/agent/request";
import { summarizeTurns, summaryTurns } from "@/lib/agent/compact";
import type { AgentErrorCode, AgentEvent, AgentReply, ChatTurn } from "@/lib/agent/types";
import { baseUrlFromEnv, MetaApiError } from "@/lib/meta/client";
import { resolveChatModel } from "@/lib/meta/models";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { assessDifficulty, buildToolGroups, buildTools, effortFor, routeGroups, typedText } from "@/lib/tools";
import { logRun } from "@/lib/server/media";
import { APP_WORDS, appTools, connectorsEnabled, userSession } from "@/lib/server/connectors";
import { isAdminUsername } from "@/lib/admin";
import { pushToUsers } from "@/lib/server/push";
import { saveDetachedReply } from "@/lib/server/detached";
import { appLimitsFor, FREE_TRIAL, notifyPi, piAppForHost, piChatGate, piDb, piQuota, piQuotaToolError, authSession, type PiChatGate } from "@/lib/server/pi";
import { createHash } from "node:crypto";
import { DEFAULT_CHAT_MODEL } from "@/lib/meta/models";
import { loadSkills } from "@/lib/skills/loader";
import { isArabicText } from "@/lib/i18n";

/** Tool loops (search, files, images) can take well over a minute. */
export const maxDuration = 300;

/** Server-key requests per IP per hour (users with their own key are not limited). */
const SERVER_KEY_LIMIT = 30;
const SERVER_KEY_WINDOW_MS = 60 * 60 * 1000;
/** Token budget for the chat history sent to the model. */
/** Retry model when the main one fails twice in a turn. */
const FALLBACK_MODEL = "muse-spark-1.3";
const HISTORY_BUDGET = 48_000;

function errorInfo(err: unknown): { code: AgentErrorCode; message: string } {
  if (err instanceof MetaApiError) return { code: err.code, message: err.message };
  if (err instanceof Error && err.name === "AbortError") return { code: "aborted", message: "Stopped." };
  return { code: "upstream_error", message: err instanceof Error ? err.message : "The agent failed." };
}

function sse(run: (send: (e: AgentEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (e: AgentEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        await run(send);
      } catch (err) {
        send({ type: "error", ...errorInfo(err) });
      } finally {
        if (open) {
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const allTurns = normalizeTurns(body.messages);
  if (allTurns.length === 0 || allTurns[allTurns.length - 1].role !== "user") {
    return NextResponse.json({ error: "A user message is required" }, { status: 400 });
  }

  // The AI key and model are server-side only (Vercel env).
  const apiKey = process.env.META_API_KEY?.trim() || undefined;
  // Web search is always available (the model decides); reasoning is chosen
  // automatically from how hard the request is — minimal by default.
  const webSearch = true;
  const wantsStream = body.stream === true;
  const lastText = contentText(allTurns[allTurns.length - 1].content);
  const docChars = (lastText.match(/<document[\s\S]*?<\/document>/g) ?? []).reduce((n, d) => n + d.length, 0);
  const lastContent = allTurns[allTurns.length - 1].content;
  const imageCount = typeof lastContent === "string" ? 0 : lastContent.filter((p) => p.type === "image_url").length;
  const difficulty = assessDifficulty(lastText, { docChars, images: imageCount });
  const thinking = effortFor(difficulty);

  // Pi account required (session token from /api/pi/login).
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!apiKey) {
    return NextResponse.json({ mode: "demo", model: DEFAULT_CHAT_MODEL, reply: generateLocalDemo(lastText) });
  }

  const clientId = clientIp(req.headers);
  // The Android app keeps a reply going on the server if the phone leaves the
  // app mid-reply: when it disconnects, the run continues, is saved to the chat
  // and a notification says it's ready. A Stop in the app sets a flag that ends it.
  const runId = typeof body.runId === "string" && /^[\w-]{8,64}$/.test(body.runId) ? body.runId : null;
  const appClient = body.client === "android" && runId !== null;
  const runCtrl = new AbortController();
  let detached = false;
  req.signal.addEventListener("abort", () => {
    if (!appClient) return runCtrl.abort();
    detached = true;
    const poll = setInterval(async () => {
      if (runCtrl.signal.aborted) return clearInterval(poll);
      const r = await piDb<{ value?: unknown } | null>("kv_get", { key: `stop:${runId}` }).catch(() => null);
      if (r?.value) {
        clearInterval(poll);
        runCtrl.abort();
      }
    }, 3000);
  });
  const runSignal = runCtrl.signal;
  const burst = rateLimit(`chat:${session.uid}`, SERVER_KEY_LIMIT, SERVER_KEY_WINDOW_MS);
  if (!burst.ok) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many requests." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfter) } },
    );
  }
  // Free trial: short messages only. Checked before the gate so a too-long
  // message doesn't use up a trial message (the extra lookup runs only then).
  if (lastText.length > FREE_TRIAL.inputChars) {
    const u = await piDb<{ tier?: string } | null>("user_get", { uid: session.uid }, req.signal).catch(() => null);
    if (!u || u.tier === "free") {
      return NextResponse.json({ error: "trial_too_long", limit: FREE_TRIAL.inputChars }, { status: 413 });
    }
  }
  // One database call: shared burst limit + daily message quota (+ an advanced
  // answer for hard requests, on plans that include them).
  const wantsSmart = difficulty === "hard" || body.regenerate === true || body.rewrite === "smarter";
  let msgQuota: PiChatGate;
  try {
    msgQuota = await piChatGate(session.uid, wantsSmart, req.signal);
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 503 });
  }
  if (msgQuota.error === "no_user") return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (msgQuota.error === "rate_limited") {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many requests." },
      { status: 429, headers: { "Retry-After": String(msgQuota.retryAfter ?? 60) } },
    );
  }
  if (!msgQuota.ok) {
    return NextResponse.json(
      { error: msgQuota.tier === "free" ? "trial_over" : "quota_exceeded", kind: "message", tier: msgQuota.tier, limit: msgQuota.limit },
      { status: 429 },
    );
  }
  const smart = msgQuota.smart;
  const model = smart ? FALLBACK_MODEL : resolveChatModel(process.env.META_MODEL);
  const routed = { model, escalated: smart, reason: smart ? "smarter" : undefined };
  const userKey: string | undefined = undefined;
  const toolQuota = async (kind: "image" | "video" | "code", amount = 1) => {
    if (kind === "video") {
      const r = await piDb<{ ok?: boolean }>("video_use", { uid: session.uid }, runSignal);
      if (!r.ok) throw new Error(piQuotaToolError("video", msgQuota.tier));
      return;
    }
    const r = await piQuota(session.uid, kind, amount, runSignal);
    if (!r.ok) throw new Error(piQuotaToolError(kind, r.tier, r.limit));
  };

  const memoryOn = body.memory === true;
  const memories = memoryOn ? parseMemories(body.memories) : [];
  // Free trial: no web search, images, code or apps — files, calculations and quick info only.
  const trial = msgQuota.tier === "free";
  const tools = buildTools({ webSearch: webSearch && !trial, memory: memoryOn, images: !trial });
  const toolGroups = trial ? buildToolGroups().filter((g) => g.name === "files" || g.name === "extras" || g.name === "live_info") : buildToolGroups();
  // Connected apps (Composio): only when the message is about the user's apps,
  // so other messages don't wait on Composio.
  let appsReady = false;
  // App words in the message, or a follow-up ("send it", "delete that") in a chat that just used apps.
  const appsAsked = connectorsEnabled() && (APP_WORDS.test(typedText(lastText)) || body.appsContext === true);
  // Connected apps are a paid-plan feature.
  const appLimits = appLimitsFor(session.username, (u) => isAdminUsername(u));
  const appsAllowed = appLimits[msgQuota.tier].app > 0;
  if (appsAsked && appsAllowed) {
    try {
      const host = req.headers.get("host") ?? "zamil-two.vercel.app";
      const appSession = await userSession(session.uid, `https://${host}/connected`);
      const tools = await appTools(
        appSession,
        async () => {
          const q = await piQuota(session.uid, "app", 1, runSignal, appLimits);
          if (!q.ok) throw new Error(piQuotaToolError("app", q.tier, q.limit));
        },
        session.uid,
      );
      if (tools.length) {
        toolGroups.push({
          name: "apps",
          description: "the user's connected apps: Gmail, Outlook, Google Calendar, Google Tasks, Todoist, Drive, Sheets, Docs, Notion, GitHub, Slack, YouTube, LinkedIn, Zoom (read, search, create)",
          tools,
        });
        appsReady = true;
      }
    } catch (err) {
      console.error(JSON.stringify({ event: "apps_unavailable", message: err instanceof Error ? err.message : String(err) }));
    }
  }
  const imageRefs = parseImageRefs(body.imageRefs);
  const toolHint = parseToolHint(body.toolHint);
  // Free trial: only the last few short turns count; no project context or long history.
  const project = trial ? null : parseProject(body.project);
  const rewrite = parseRewrite(body.rewrite);
  const previousAnswer = !trial && typeof body.previous === "string" ? body.previous : undefined;
  const turnsIn = trial ? trimTrialTurns(allTurns) : allTurns;
  const labeled = applyRewrite(applyToolHint(labelUploads(turnsIn, imageRefs), toolHint), rewrite, previousAnswer);
  const prevSummary = parseSummary(body.summary);
  // When the history no longer fits, cut down to ~60% so the summary (and the
  // cache miss it causes) happens once every several turns, not on every turn.
  let kept = fitToBudget(labeled, { budget: HISTORY_BUDGET });
  if (kept.length < labeled.length) kept = fitToBudget(labeled, { budget: Math.round(HISTORY_BUDGET * 0.6) });
  const dropped = labeled.slice(0, labeled.length - kept.length);
  const started = Date.now();
  const chatKey = nonEmptyString(body.chatId)?.slice(0, 80) ?? `${clientId}:${webSearch ? "s" : "n"}${memoryOn ? "m" : ""}`;

  const run = async (emit: (e: AgentEvent) => void): Promise<AgentReply> => {
    const auth = { apiKey, baseURL: baseUrlFromEnv() };
    // Compaction: summarise messages that no longer fit, once; the client
    // keeps the summary and stops sending those messages.
    let summary = prevSummary;
    let newSummary: { text: string; upToId: string } | undefined;
    const lastDropped = dropped[dropped.length - 1];
    if (dropped.length > 0 && lastDropped?.id) {
      try {
        summary = await summarizeTurns(auth, model, prevSummary, dropped, runSignal);
        newSummary = { text: summary, upToId: lastDropped.id };
      } catch {
        // Keep going without a new summary (older messages are just dropped).
      }
    }
    const turns = [...projectTurns(project), ...(summary ? summaryTurns(summary) : []), ...kept];
    const result = await runAgent({
      auth,
      model,
      thinking,
      systemPrompt:
        buildSystemPrompt(tools, loadSkills(), new Date(), memories) +
        // Fixed per user (not per message), so the cached prompt prefix stays the same.
        (!appsAllowed
          ? "\n\nConnected apps (Gmail, Google Calendar, Drive, Notion…) are part of the paid passes (Weekly, Plus, Pro). This user is on the free plan: if they ask you to use one of their apps, say so briefly and point them to Settings → Plans."
          : "") +
        (trial
          ? `\n\n# Free trial\nThis user is trying Zamil (a few free messages). Answer well but briefly (under 120 words). Images, web search, code and connected apps are in the paid passes (Settings → Plans): if asked for them, say so in one line and help as far as you can without them.`
          : ""),
      turns,
      tools,
      emit,
      signal: runSignal,
      imageRefs,
      serverKey: !userKey,
      consumeQuota: toolQuota,
      clientId,
      memories,
      projectId: project?.id,
      ...(trial ? { maxReplyTokens: FREE_TRIAL.replyTokens, maxSteps: 4, noEscalate: true } : {}),
      toolGroups,
      preloadGroups: [
        ...new Set([
          ...routeGroups(lastText, imageRefs.size > 0),
          ...hintGroups(toolHint),
          // Groups this chat already used stay loaded, so the tool list (cached prefix) doesn't change.
          ...stickyGroups(body.toolGroups).filter((g) => g !== "apps"),
          ...(appsReady ? ["apps"] : []),
          // A file made earlier in this chat can be edited: keep the file tools ready.
          ...(kept.some((t) => t.role === "assistant" && typeof t.content === "string" && t.content.includes("file spec (to change it")) ? ["files"] : []),
        ]),
      ],
      fallbackModel: FALLBACK_MODEL,
      // One cache key per conversation: its prefix (system + tools + history)
      // grows append-only, so every step and every turn reuses the cache.
      promptCacheKey: `zamil-${createHash("sha256").update(chatKey).digest("hex").slice(0, 24)}`,
    });
    // Metrics (metadata only — never the key or the user's content).
    after(() =>
      logRun({
        model: result.reply.usage?.model ?? model,
        escalated: routed.escalated || result.escalated,
        escalation_reason: routed.reason ?? (result.escalated ? "tool-errors" : undefined),
        steps: result.steps,
        prompt_tokens: result.usage.prompt,
        cached_tokens: result.usage.cached,
        completion_tokens: result.usage.completion,
        reasoning_tokens: result.usage.reasoning,
        duration_ms: Date.now() - started,
        tools: result.toolsUsed,
        tool_errors: result.toolErrors,
        images: result.reply.images?.length ?? 0,
        files: result.reply.files?.length ?? 0,
      }),
    );
    // A finished video can take a minute or two: tell the user in the Pi app too.
    if (result.reply.videos?.length) {
      after(() =>
        notifyPi(piAppForHost(req.headers.get("host")), [
          { user_uid: session.uid, title: "Your video is ready", body: "Zamil finished your video. Open the chat to watch it.", subroute: "/chat" },
        ]),
      );
    }
    console.info(
      JSON.stringify({
        event: "agent_turn",
        model,
        steps: result.steps,
        ms: Date.now() - started,
        usage: result.usage,
        files: result.reply.files?.length ?? 0,
        images: result.reply.images?.length ?? 0,
        videos: result.reply.videos?.length ?? 0,
      }),
    );
    const reply = result.reply;
    // Follow-up suggestions: the model ends with <<suggest: a | b>>.
    const sug = /\n*<<suggest:\s*([^>]*)>>\s*$/.exec(reply.text);
    if (sug) {
      reply.text = reply.text.slice(0, sug.index).trimEnd();
      const items = sug[1].split("|").map((x) => x.trim()).filter((x) => x && x.length <= 60).slice(0, 3);
      if (items.length) reply.suggestions = items;
    }
    if (newSummary) reply.summary = newSummary;
    if (!reply.text) {
      const ar = isArabicText(lastText);
      reply.text = reply.files?.length || reply.images?.length || reply.draft
        ? ar ? "تم. ✅" : "Done. ✅"
        : ar ? "لم أتمكن من إنتاج رد. حاول مرة أخرى." : "I couldn't produce a reply. Please try again.";
    }
    return reply;
  };

  if (wantsStream) {
    return sse(async (send) => {
      // While detached, an approval card can only be answered in the app: say so by push.
      const emit = (e: AgentEvent) => {
        if (detached && e.type === "approval") {
          void pushToUsers([session.uid], {
            title: { en: "Zamil needs your approval", ar: "زميل ينتظر موافقتك" },
            body: { en: e.approval.actions.join(", ") || "Open Zamil to approve or reject.", ar: e.approval.actions.join("، ") || "افتح زميل للموافقة أو الرفض." },
            channel: "approvals",
            data: { chatId: String(body.chatId ?? "") },
          });
        }
        send(e);
      };
      const work = run(emit);
      // Keep the function alive until the reply is done, even if the phone disconnected.
      if (appClient) after(() => work.catch(() => undefined));
      const reply = await work;
      send({ type: "done", reply });
      if (detached && !runSignal.aborted) {
        after(() => saveDetachedReply(session.uid, body, allTurns, reply));
      }
    });
  }

  try {
    const reply = await run(() => {});
    return NextResponse.json({ mode: "live", model, reply });
  } catch (err) {
    const info = errorInfo(err);
    const status = info.code === "invalid_key" ? 401 : info.code === "rate_limited" ? 429 : 502;
    return NextResponse.json({ error: info.code, message: info.message }, { status });
  }
}

/** Free trial: the last 6 turns, each kept short, so the trial can't carry a huge history. */
function trimTrialTurns(turns: ChatTurn[]): ChatTurn[] {
  const MAX = 1_500;
  return turns.slice(-6).map((t) => {
    if (typeof t.content === "string") return t.content.length > MAX ? { ...t, content: `${t.content.slice(0, MAX)}…` } : t;
    let images = 0;
    const parts = t.content
      .filter((p) => p.type !== "image_url" || ++images <= 1)
      .map((p) => (p.type === "text" && p.text.length > MAX ? { ...p, text: `${p.text.slice(0, MAX)}…` } : p));
    return { ...t, content: parts };
  });
}

/** Tool groups the client says this chat used (names only; unknown ones are ignored by the loop). */
function stickyGroups(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((g): g is string => typeof g === "string" && /^[a-z_]{1,30}$/.test(g)).slice(0, 4) : [];
}
