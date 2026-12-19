import { after, NextResponse, type NextRequest } from "next/server";
import { normalizeThinkingLevel } from "@/lib/agents";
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
import type { AgentErrorCode, AgentEvent, AgentReply } from "@/lib/agent/types";
import { baseUrlFromEnv, MetaApiError } from "@/lib/meta/client";
import { resolveChatModel } from "@/lib/meta/models";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { buildToolGroups, buildTools, chooseModel, routeGroups } from "@/lib/tools";
import { logRun } from "@/lib/server/media";
import { callerOf, consumeQuota, isAllowedEmail, quotaToolError, userFromToken } from "@/lib/server/quota";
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

  // The AI key and model are server-side only (Vercel env). Keys sent by
  // clients are ignored.
  const userKey: string | undefined = undefined;
  const apiKey = process.env.META_API_KEY?.trim() || undefined;
  // On the shared server key the server picks the model and caps thinking,
  // so a client cannot spend the shared budget on the priciest settings.
  const requestedModel = userKey
    ? resolveChatModel(nonEmptyString(body.model), process.env.META_MODEL)
    : resolveChatModel(process.env.META_MODEL);
  const requestedThinking = normalizeThinkingLevel(body.thinking);
  const thinking = !userKey && requestedThinking === "high" ? "medium" : requestedThinking;
  const webSearch = body.webSearch !== false;
  const wantsStream = body.stream === true;
  const lastText = contentText(allTurns[allTurns.length - 1].content);
  // Escalate to the stronger model only for clearly hard requests or a regenerate
  // (and only for users' own keys — the shared key stays on the cheap model).
  const docChars = (lastText.match(/<document[\s\S]*?<\/document>/g) ?? []).reduce((n, d) => n + d.length, 0);
  const routed = userKey
    ? chooseModel({
        requested: requestedModel,
        defaultModel: DEFAULT_CHAT_MODEL,
        strongModel: FALLBACK_MODEL,
        text: lastText,
        regenerate: body.regenerate === true || body.rewrite === "smarter",
        thinking: requestedThinking,
        docChars,
      })
    : { model: requestedModel, escalated: false as const, reason: undefined };
  const model = routed.model;

  if (!apiKey) {
    const reply = generateLocalDemo(lastText);
    return NextResponse.json({ mode: "demo", model, reply });
  }

  const clientId = clientIp(req.headers);
  if (!userKey) {
    const limit = rateLimit(`chat:${clientId}`, SERVER_KEY_LIMIT, SERVER_KEY_WINDOW_MS);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "rate_limited", message: "Too many requests on the shared key." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }
  }
  // Signed-in Google accounts only; daily limits per account.
  const caller = callerOf(req.headers, clientId);
  if (!caller.token) {
    return NextResponse.json({ error: "auth_required" }, { status: 401 });
  }
  // Private beta: only invited accounts (ZAMIL_ALLOWED_EMAILS) may use the AI.
  if (process.env.ZAMIL_ALLOWED_EMAILS?.trim()) {
    const user = await userFromToken(caller.token, req.signal);
    if (!user) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    if (!isAllowedEmail(user.email)) return NextResponse.json({ error: "not_invited" }, { status: 403 });
  }
  if (!userKey) {
    const q = await consumeQuota(caller, "message", 1, req.signal);
    if (q.tier === "guest") {
      return NextResponse.json({ error: "auth_required" }, { status: 401 });
    }
    if (!q.ok) {
      return NextResponse.json(
        { error: "quota_exceeded", kind: "message", tier: q.tier, limit: q.limit },
        { status: 429 },
      );
    }
  }
  const toolQuota = userKey
    ? undefined
    : async (kind: "image" | "video" | "code", amount = 1) => {
        const r = await consumeQuota(caller, kind, amount, req.signal);
        if (!r.ok) throw new Error(quotaToolError(kind, r));
      };

  const memoryOn = body.memory === true;
  const memories = memoryOn ? parseMemories(body.memories) : [];
  const tools = buildTools({ webSearch, memory: memoryOn });
  const toolGroups = buildToolGroups();
  const imageRefs = parseImageRefs(body.imageRefs);
  const toolHint = parseToolHint(body.toolHint);
  const project = parseProject(body.project);
  const rewrite = parseRewrite(body.rewrite);
  const previousAnswer = typeof body.previous === "string" ? body.previous : undefined;
  const labeled = applyRewrite(applyToolHint(labelUploads(allTurns, imageRefs), toolHint), rewrite, previousAnswer);
  const prevSummary = parseSummary(body.summary);
  const kept = fitToBudget(labeled, { budget: HISTORY_BUDGET });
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
        summary = await summarizeTurns(auth, model, prevSummary, dropped, req.signal);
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
      systemPrompt: buildSystemPrompt(tools, loadSkills(), new Date(), memories),
      turns,
      tools,
      emit,
      signal: req.signal,
      imageRefs,
      serverKey: !userKey,
      consumeQuota: toolQuota,
      clientId,
      memories,
      toolGroups,
      preloadGroups: [...new Set([...routeGroups(lastText, imageRefs.size > 0), ...hintGroups(toolHint)])],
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
      const reply = await run(send);
      send({ type: "done", reply });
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
