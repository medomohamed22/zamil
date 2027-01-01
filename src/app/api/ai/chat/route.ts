import { tidyReply } from "@/lib/agent/tidy";
import { after, NextResponse, type NextRequest } from "next/server";
import { estimateContentTokens, estimateTextTokens, fitToBudget } from "@/lib/agent/context";
import { generateLocalDemo } from "@/lib/agent/demo";
import { runAgent } from "@/lib/agent/loop";
import { learnFrom } from "@/lib/agent/learn";
import { ARABIC_NOTE, systemPromptParts } from "@/lib/agent/prompt";
import {
  contentText,
  labelUploads,
  noteLayout,
  nonEmptyString,
  normalizeTurns,
  parseFileRefs,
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
import { KEEP, memoryTurns, summarizeTurns, summaryTurns, WINDOW, workingMemory } from "@/lib/agent/compact";
import type { AgentErrorCode, AgentEvent, AgentReply, ChatTurn } from "@/lib/agent/types";
import { baseUrlFromEnv, MetaApiError } from "@/lib/meta/client";
import { budgetState, packSpent, turnCapMicros } from "@/lib/ai/budget";
import { aiConfig, claudeReady, driverModel, usesClaude } from "@/lib/ai/config";
import { isClaude } from "@/lib/ai/models";
import { SpendMeter, spendStatus } from "@/lib/ai/spend";
import { isBeta, siteHost } from "@/lib/edition";
import { approvedResult } from "@/lib/server/sites";
import { trailOf } from "@/lib/tools/sites";
import { betaCap, pickModel, rememberModel } from "@/lib/server/beta";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { assessDifficulty, effortFor, routeGroups, typedText } from "@/lib/tools";
import { logRun } from "@/lib/server/media";
import { buildKit } from "@/lib/server/agentKit";
import { kickTask, uploadsIn } from "@/lib/server/tasks";
import { validTz } from "@/lib/tools/automation";
import { isAdmin } from "@/lib/admin";
import { madeStore } from "@/lib/server/made";
import { pushToUsers } from "@/lib/server/push";
import { saveDetachedReply } from "@/lib/server/detached";
import { agentDb, FREE_TRIAL, notifyPi, piAppForHost, piChatGate, piDb, authSession, type PiChatGate, piQuota } from "@/lib/server/pi";
import { createHash } from "node:crypto";
import { attachUploads } from "@/lib/server/uploads";
import { noteFailure } from "@/lib/server/quality";
import { track } from "@/lib/server/track";
import { featuresOf } from "@/lib/events";
import { DEFAULT_CHAT_MODEL } from "@/lib/meta/models";
import { loadSkills } from "@/lib/skills/loader";
import { isArabicText } from "@/lib/i18n";

/** Tool loops (search, files, images) can take well over a minute. */
export const maxDuration = 300;

/** Server-key requests per IP per hour (users with their own key are not limited). */
const SERVER_KEY_LIMIT = isBeta() ? 120 : 30;
const SERVER_KEY_WINDOW_MS = 60 * 60 * 1000;
/** Token budget for the chat history sent to the model. */
const HISTORY_BUDGET = 32_000;

/** What the client gets: a code it has its own words for. The provider's text (which names it) goes to the log. */
function errorInfo(err: unknown): { code: AgentErrorCode; message: string } {
  if (err instanceof MetaApiError) {
    console.error(JSON.stringify({ event: "ai_error", code: err.code, status: err.status, message: err.message.slice(0, 300) }));
    return { code: err.code, message: "The assistant is unavailable right now." };
  }
  if (err instanceof Error && err.name === "AbortError") return { code: "aborted", message: "Stopped." };
  console.error(JSON.stringify({ event: "ai_error", code: "upstream_error", message: err instanceof Error ? err.message.slice(0, 300) : "" }));
  return { code: "upstream_error", message: "The assistant is unavailable right now." };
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
      // A long tool sends nothing for a while: these empty lines keep phones and proxies from hanging up.
      const beat = setInterval(() => {
        try {
          if (open) controller.enqueue(encoder.encode(": \n\n"));
        } catch {
          open = false;
        }
      }, 20_000);
      try {
        await run(send);
      } catch (err) {
        send({ type: "error", ...errorInfo(err) });
      } finally {
        clearInterval(beat);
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
  let siteSeen: string | undefined;
  let siteTrail: string | undefined;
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
  const hasUpload = typeof lastContent !== "string" && lastContent.some((p) => p.type === "upload");
  const difficulty = assessDifficulty(lastText, { docChars, images: imageCount });
  const thinking = effortFor(difficulty);

  // Pi account required (session token from /api/pi/login).
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!apiKey) {
    if (isBeta()) return NextResponse.json({ error: "model_unavailable" }, { status: 503 });
    return NextResponse.json({ mode: "demo", model: DEFAULT_CHAT_MODEL, reply: generateLocalDemo(lastText) });
  }

  const clientId = clientIp(req.headers);
  // The Android app keeps a reply going on the server if the phone leaves the
  // app mid-reply: when it disconnects, the run continues, is saved to the chat
  // and a notification says it's ready. A Stop in the app sets a flag that ends it.
  const runId = typeof body.runId === "string" && /^[\w-]{8,64}$/.test(body.runId) ? body.runId : null;
  const client = body.client === "android" ? "android" : "web";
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
  // Only what the person typed counts; files are cut to fit instead.
  if (typedText(lastText).length > FREE_TRIAL.inputChars) {
    const u = await piDb<{ tier?: string; extra_messages?: number } | null>("user_get", { uid: session.uid }, req.signal).catch(() => null);
    if (!u || (u.tier === "free" && !u.extra_messages)) {
      after(() => track(session.uid, ["stop_long"]));
      return NextResponse.json({ error: "trial_too_long", limit: FREE_TRIAL.inputChars }, { status: 413 });
    }
  }
  // One database call: shared burst limit + daily message quota.
  const toolHint = parseToolHint(body.toolHint);
  // Who answers: the site-wide setting, unless this user's pass or the whole
  // site has already spent its money (then the cheapest model, or a stop).
  const [cfg, spent] = await Promise.all([aiConfig(), spendStatus(session.uid, req.signal)]);
  // The owner paused the chat: nothing is counted or spent.
  if (cfg.off.chat && !isAdmin(session)) return NextResponse.json({ error: "paused" }, { status: 503, headers: { "Retry-After": "600" } });
  // Test edition: the person's own limit and model (nothing is spent when either can't be read).
  const beta = isBeta() ? spent?.beta : undefined;
  if (isBeta() && !beta) return NextResponse.json({ error: "upstream_error" }, { status: 503 });
  if (beta?.stop) return NextResponse.json({ error: "beta_stop", why: beta.stop }, { status: 429 });
  const pick = beta ? await pickModel(session.uid, beta, body.model) : null;
  if (beta && !pick) return NextResponse.json({ error: "model_unavailable" }, { status: 503 });
  if (pick) after(() => rememberModel(session.uid, pick.key));
  const siteOver = (spent?.today_all ?? 0) >= cfg.dailyUsd * 1_000_000;
  const claudeUser = usesClaude(cfg, session) && !siteOver;
  // A pass that spent its money (very long chats) goes on from the user's message pack.
  const passStop = spent?.tier !== undefined && budgetState(spent.tier, spent) === "stop";
  let msgQuota: PiChatGate;
  try {
    msgQuota = await piChatGate(session.uid, { pack: !packSpent(spent), packFirst: passStop }, req.signal);
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 503 });
  }
  if (msgQuota.error === "no_user") return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (msgQuota.error === "rate_limited") {
    after(() => track(session.uid, ["stop_rate"]));
    return NextResponse.json(
      { error: "rate_limited", message: "Too many requests." },
      { status: 429, headers: { "Retry-After": String(msgQuota.retryAfter ?? 60) } },
    );
  }
  if (!msgQuota.ok) {
    after(() => track(session.uid, [msgQuota.tier === "free" ? "stop_trial" : "stop_message"]));
    return NextResponse.json(
      { error: msgQuota.tier === "free" ? "trial_over" : "quota_exceeded", kind: "message", tier: msgQuota.tier, limit: msgQuota.limit },
      { status: 429 },
    );
  }
  const fromPack = msgQuota.fromPack === true;
  if (!fromPack && budgetState(msgQuota.tier, spent) === "stop") {
    after(() => track(session.uid, ["stop_budget"]));
    return NextResponse.json({ error: "budget_reached", tier: msgQuota.tier }, { status: 429 });
  }
  // An action on a connected site that the person just approved: its answer goes to the model with this message.
  if (body.approved && client === "web") {
    const result = await approvedResult(session.uid, body.approved);
    const last = allTurns[allTurns.length - 1];
    if (result) {
      siteSeen = result.raw;
      siteTrail = trailOf(result.site, result.tool, result.args, result.raw);
      last.content = typeof last.content === "string" ? last.content + result.text : [...last.content, { type: "text", text: result.text }];
    }
  }
  const onClaude = pick ? isClaude(pick.id) : claudeUser;
  const model = pick?.id ?? driverModel(onClaude);
  const meter = new SpendMeter();
  const userKey: string | undefined = undefined;
  const memoryOn = body.memory === true;
  const memories = memoryOn ? parseMemories(body.memories) : [];
  // Free trial: no web search, images, code or apps — files, calculations and quick info only.
  // Someone without a pass who bought messages gets full chat, with the same tools.
  const trial = msgQuota.tier === "free" && !fromPack;
  const imageRefs = parseImageRefs(body.imageRefs);
  // Free trial: only the last few short turns count; no project context or long history.
  const project = trial ? null : parseProject(body.project);
  const rewrite = parseRewrite(body.rewrite);
  const previousAnswer = !trial && typeof body.previous === "string" ? body.previous : undefined;
  // Uploaded files: Claude gets the file itself while it is being talked about (the last three
  // messages), other models and later questions get its text.
  const recentUsers = allTurns.filter((t) => t.role === "user").slice(-3);
  const seeing = onClaude && !trial;
  const opened = (
    await Promise.all(
      [allTurns.filter((t) => !recentUsers.includes(t)), recentUsers].map(async (part, i) => {
        const done = await attachUploads(part, { uid: session.uid, see: seeing && i === 1, question: typedText(lastText), meter, ...(trial ? { maxText: 1_200 } : {}) });
        return part.map((t, k) => [t, done[k]] as const);
      }),
    )
  ).flat();
  const withFiles = allTurns.map((t) => opened.find(([was]) => was === t)?.[1] ?? t);
  const turnsIn = trial ? trimTrialTurns(withFiles) : withFiles;
  const originals = new Map<string, string>();
  const labeled = applyRewrite(applyToolHint(noteLayout(labelUploads(turnsIn, imageRefs, originals)), toolHint), rewrite, previousAnswer);
  const prevSummary = parseSummary(body.summary);
  // When the history no longer fits, cut down to ~60% so the summary (and the
  // cache miss it causes) happens once every several turns, not on every turn.
  // On request it is tidied earlier.
  const room = !trial ? (body.compact === true ? KEEP : WINDOW) : HISTORY_BUDGET;
  let kept = fitToBudget(labeled, { budget: room });
  if (kept.length < labeled.length) kept = fitToBudget(labeled, { budget: !trial ? (body.compact === true ? 8_000 : KEEP) : Math.round(HISTORY_BUDGET * 0.6) });
  const dropped = labeled.slice(0, labeled.length - kept.length);
  const started = Date.now();
  const chatKey = nonEmptyString(body.chatId)?.slice(0, 80) ?? `${clientId}:${webSearch ? "s" : "n"}${memoryOn ? "m" : ""}`;

  const kit = await buildKit({
    uid: session.uid,
    username: session.username,
    tier: msgQuota.tier,
    signal: runSignal,
    meter,
    callbackUrl: `https://${req.headers.get("host") ?? siteHost()}/connected`,
    onClaude,
    off: cfg.off,
    room: beta?.room,
    siteSeen,
    madeFiles: trial ? undefined : parseFileRefs(body.fileRefs),
    client,
    memoryOn,
    message: labeled[labeled.length - 1],
    typed: typedText(lastText),
    appsContext: body.appsContext === true,
    chatId: nonEmptyString(body.chatId)?.slice(0, 80),
    assistantId: nonEmptyString(body.assistantId)?.slice(0, 40),
    clientPython: wantsStream && Array.isArray(body.caps) && body.caps.includes("python"),
    clientStudio: wantsStream && Array.isArray(body.caps) && body.caps.includes("studio"),
    ...(wantsStream && Array.isArray(body.computer) ? { computer: body.computer.filter((x): x is string => typeof x === "string").slice(0, 5).map((x) => x.replace(/["\n\r]/g, " ").slice(0, 80)) } : {}),
    tz: validTz(body.tz),
    lang: isArabicText(lastText) ? "ar" : "en",
    memories,
    // What a background task started from this chat needs to know.
    turns: kept.slice(0, -1).slice(-6).map((t) => ({ role: t.role, content: contentText(t.content).slice(0, 6_000) })).filter((t) => t.content),
    files: uploadsIn(allTurns),
    kick: kickTask,
    later: (work) => after(work),
  });
  const { tools, groups: toolGroups, appsReady, appsAllowed } = kit;

  let steered = false;
  const run = async (emit: (e: AgentEvent) => void): Promise<AgentReply> => {
    if (siteTrail) emit({ type: "trail", text: siteTrail });
    const auth = { apiKey, baseURL: baseUrlFromEnv() };
    // Compaction: summarise messages that no longer fit, once; the client
    // keeps the summary and stops sending those messages.
    let summary = prevSummary;
    let newSummary: { text: string; upToId: string } | undefined;
    const lastDropped = dropped[dropped.length - 1];
    if (dropped.length > 0 && lastDropped?.id) {
      const step = { id: "compact", name: "compact_memory" };
      if (!trial) emit({ type: "tool", step: { ...step, status: "running" } });
      try {
        summary = await (trial ? summarizeTurns : workingMemory)(auth, beta ? model : driverModel(onClaude), prevSummary, dropped, runSignal, meter.add);
        newSummary = { text: summary, upToId: lastDropped.id };
      } catch {
        // Keep going without a new summary: the older messages are still in the chat and are taken in next time.
      }
      if (!trial) emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
    }
    const turns = [...projectTurns(project), ...(summary ? (trial ? summaryTurns : memoryTurns)(summary) : []), ...kept];
    const system = systemPromptParts(tools, loadSkills(), new Date(), memories, validTz(body.tz));
    // Close to the question, where the small model follows it best.
    if (isArabicText(typedText(lastText))) system.volatile += ARABIC_NOTE;
    const answer = () => runAgent({
      auth,
      model,
      thinking: pick?.effort ?? thinking,
      spend: meter.add,
      search: { provider: cfg.search === "claude" && claudeReady() ? "claude" : "meta" },
      maxTurnMicros: beta ? betaCap(beta) : turnCapMicros(msgQuota.tier, fromPack),
      // "Add to this while it runs": only for clients that send the messages that didn't make it.
      ...(runId && body.steer === true && !trial
        ? {
            takeSteer: async (last: boolean) => {
              const texts = await agentDb<string[] | null>("steer_take", { uid: session.uid, id: runId }, runSignal);
              if (!texts?.length) return [];
              // After the answer it is a new request: it counts as a message.
              if (last && !(await piQuota(session.uid, "message", 1, runSignal)).ok) return [];
              steered = true;
              return texts;
            },
          }
        : {}),
      systemPrompt: system.fixed,
      systemVolatile:
        kit.roleNote +
        system.volatile +
        kit.skillsNote +
        // Fixed per user (not per message), so the cached prompt prefix stays the same.
        (!appsAllowed
          ? "\n\nConnected apps (Gmail, Google Calendar, Drive, Notion…) are part of the paid passes (Weekly, Plus, Pro). This user is on the free plan: if they ask you to use one of their apps, say so briefly and point them to Settings → Plans."
          : "") +
        (fromPack && msgQuota.tier === "free"
          ? "\n\n# Extra messages\nThis user bought chat messages without a pass. Images, web search, scheduled tasks and connected apps are in the paid passes (Settings → Plans): if asked for them, say so in one line and help as far as you can without them."
          : "") +
        (trial
          ? `\n\n# Free trial\nThis user is trying Zamil (a few free messages). Answer well but briefly (under 120 words). Images, web search, code, scheduled tasks and connected apps are in the paid passes (Settings → Plans): if asked for them, say so in one line and help as far as you can without them.`
          : ""),
      turns,
      tools,
      emit,
      signal: runSignal,
      imageRefs,
      originals,
      made: madeStore(session.uid),
      serverKey: !userKey,
      codeSteps: !trial,
      consumeQuota: kit.consumeQuota,
      clientId,
      memories,
      projectId: project?.id,
      // A longer memory is read again at every step (mostly from the cache); the dollar limit still holds.
      ...(!trial ? { maxTurnTokens: 900_000 } : {}),
      ...(trial ? { maxReplyTokens: FREE_TRIAL.replyTokens, maxSteps: 4, noEscalate: true } : {}),
      toolGroups,
      preloadGroups: [
        ...new Set([
          ...routeGroups(lastText, imageRefs.size > 0),
          // A picture made here is changed, not made again: its editor is always at hand.
          ...(!trial && [...imageRefs.keys()].some((id) => id.startsWith("img_")) ? ["image_editing"] : []),
          ...hintGroups(toolHint),
          // Groups this chat already used stay loaded, so the tool list (cached prefix) doesn't change.
          ...stickyGroups(body.toolGroups),
          ...(appsReady ? ["apps"] : []),
          ...(siteSeen ? ["sites", "workshop"] : !trial && Array.isArray(body.fileRefs) && body.fileRefs.length ? ["workshop"] : []),
          // A file made earlier in this chat can be edited: keep the file tools ready.
          ...(kept.some((t) => t.role === "assistant" && typeof t.content === "string" && t.content.includes("file spec (to change it")) ? ["files"] : []),
        ]),
      ],
      // If Claude is unavailable, Meta's everyday model finishes the reply.
      // Not in a test: there the answer must come from the model that was chosen.
      fallbackModel: onClaude && !beta ? driverModel(false) : undefined,
      // One cache key per conversation: its prefix (system + tools + history)
      // grows append-only, so every step and every turn reuses the cache.
      promptCacheKey: `zamil-${createHash("sha256").update(chatKey).digest("hex").slice(0, 24)}`,
    });
    let result = await answer();
    // Now and then a model ends its turn with nothing at all: ask once more before saying so.
    if (!result.reply.text.trim() && !result.toolsUsed.length && !result.refused && !runSignal.aborted) result = await answer();
    // Metrics (metadata only — never the key or the user's content).
    // Read now: the name is taken off the reply below.
    const ranOn = result.reply.usage?.model || model;
    after(() =>
      logRun({
        model: ranOn,
        escalated: result.escalated,
        escalation_reason: result.escalated ? "tool-errors" : undefined,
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
    after(() =>
      track(
        session.uid,
        featuresOf({ tools: result.toolsUsed, photos: imageCount > 0, documents: docChars > 0 || hasUpload, assistant: kit.roleNote.includes("# Your role"), steered }),
      ),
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
    if (!result.refused && !runSignal.aborted) {
      // Nothing came out, or tools kept failing: worth a look (no content is kept).
      if (!reply.text.trim() && !reply.files?.length && !reply.images?.length && !reply.draft && !reply.task) after(() => noteFailure(session.uid, "empty_reply", result.toolsUsed, client));
      else if (result.toolErrors >= 2) after(() => noteFailure(session.uid, "tool_errors", result.toolsUsed, client));
    }
    // The owner sees what each reply cost; nobody else gets these numbers.
    // Nor the names of the models behind Zamil.
    if (reply.usage) reply.usage = isAdmin(session) ? { ...reply.usage, cost: meter.bill() } : { ...reply.usage, model: beta && !beta.hide ? model : "", expert: undefined };
    // Follow-up suggestions: the model ends with <<suggest: a | b>>.
    const sug = /\n*<<suggest:\s*([^>]*)>>[\s"'»”.]*$/.exec(reply.text);
    if (sug) {
      reply.text = reply.text.slice(0, sug.index).trimEnd();
      const items = sug[1].split("|").map((x) => x.trim()).filter((x) => x && x.length <= 60).slice(0, 3);
      if (items.length) reply.suggestions = items;
    }
    reply.text = tidyReply(reply.text, lastText);
    // The Android app up to 1.5.0 has no draft card: there the draft is part of the text.
    if (reply.draft && body.client === "android" && !(Array.isArray(body.caps) && body.caps.includes("draft"))) reply.text = `${[reply.draft.subject && `**${reply.draft.subject}**`, reply.draft.body, "---", reply.text].filter(Boolean).join("\n\n")}`;
    if (newSummary) reply.summary = newSummary;
    if (!trial) reply.context = { used: kept.reduce((n, t) => n + estimateContentTokens(t.content), 0) + estimateTextTokens(summary ?? "") + estimateTextTokens(reply.text), limit: WINDOW };
    const learn = learnFrom({
      tools: result.toolsUsed,
      toolErrors: result.toolErrors,
      skillUsed: reply.skill,
      activeSkill: nonEmptyString(body.activeSkill)?.slice(0, 60),
      userText: typedText(lastText),
      paid: !trial && !reply.task,
    });
    if (learn) reply.learn = learn;
    if (result.failedOver) console.warn(JSON.stringify({ event: "answered_by_backup", reason: result.failedOver }));
    if (!reply.text) {
      const ar = isArabicText(lastText);
      if (result.refused) {
        reply.text = ar ? "لا أستطيع المساعدة في هذا الطلب. يمكنك إعادة صياغته أو سؤالي عن شيء آخر." : "I can't help with that request. You can rephrase it or ask me something else.";
        return reply;
      }
      reply.text = reply.files?.length || reply.images?.length || reply.draft
        ? ar ? "تم. ✅" : "Done. ✅"
        : ar ? "لم أتمكن من إنتاج رد. حاول مرة أخرى." : "I couldn't produce a reply. Please try again.";
    }
    return reply;
  };

  // Written after the reply, whether it finished, failed or was stopped.
  const settle = <T>(work: Promise<T>) =>
    work
      .catch(async (err: unknown) => {
        const { code } = errorInfo(err);
        if (code !== "aborted" && !runSignal.aborted) await Promise.all([track(session.uid, [`err_${code}`]), noteFailure(session.uid, code, [], client)]);
        throw err;
      })
      .finally(() => meter.flush(fromPack ? `pack:${session.uid}` : session.uid));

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
      const work = settle(run(emit));
      // Keep the function alive until the reply is done and its cost is written,
      // even if the client disconnected (a website run is aborted, so it ends at once).
      after(() => work.catch(() => undefined));
      const reply = await work;
      send({ type: "done", reply });
      if (detached && !runSignal.aborted) {
        after(() => saveDetachedReply(session.uid, body, allTurns, reply));
      }
    });
  }

  try {
    const reply = await settle(run(() => {}));
    return NextResponse.json({ mode: "live", reply });
  } catch (err) {
    const info = errorInfo(err);
    const status = info.code === "invalid_key" ? 401 : info.code === "rate_limited" ? 429 : 502;
    return NextResponse.json({ error: info.code, message: info.message }, { status });
  }
}

/** A short note at the end of the user's last message (nothing earlier changes, so the cache holds). */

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
