import { NextResponse, type NextRequest } from "next/server";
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
} from "@/lib/agent/request";
import type { AgentErrorCode, AgentEvent, AgentReply } from "@/lib/agent/types";
import { baseUrlFromEnv, MetaApiError } from "@/lib/meta/client";
import { resolveChatModel } from "@/lib/meta/models";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { buildTools } from "@/lib/tools";
import { loadSkills } from "@/lib/skills/loader";
import { isArabicText } from "@/lib/i18n";

/** Tool loops (search, files, images) can take well over a minute. */
export const maxDuration = 300;

/** Server-key requests per IP per hour (users with their own key are not limited). */
const SERVER_KEY_LIMIT = 30;
const SERVER_KEY_WINDOW_MS = 60 * 60 * 1000;
/** Token budget for the chat history sent to the model. */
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

  // The user's own key (Settings) wins over the server key.
  const userKey = nonEmptyString(body.apiKey);
  const apiKey = userKey ?? process.env.META_API_KEY;
  // On the shared server key the server picks the model and caps thinking,
  // so a client cannot spend the shared budget on the priciest settings.
  const model = userKey
    ? resolveChatModel(nonEmptyString(body.model), process.env.META_MODEL)
    : resolveChatModel(process.env.META_MODEL);
  const requestedThinking = normalizeThinkingLevel(body.thinking);
  const thinking = !userKey && requestedThinking === "high" ? "medium" : requestedThinking;
  const webSearch = body.webSearch !== false;
  const wantsStream = body.stream === true;
  const lastText = contentText(allTurns[allTurns.length - 1].content);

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

  const memoryOn = body.memory === true;
  const memories = memoryOn ? parseMemories(body.memories) : [];
  const tools = buildTools({ webSearch, memory: memoryOn });
  const imageRefs = parseImageRefs(body.imageRefs);
  const turns = fitToBudget(labelUploads(allTurns, imageRefs), { budget: HISTORY_BUDGET });
  const started = Date.now();

  const run = async (emit: (e: AgentEvent) => void): Promise<AgentReply> => {
    const result = await runAgent({
      auth: { apiKey, baseURL: baseUrlFromEnv() },
      model,
      thinking,
      systemPrompt: buildSystemPrompt(tools, loadSkills(), new Date(), memories),
      turns,
      tools,
      emit,
      signal: req.signal,
      imageRefs,
      serverKey: !userKey,
      clientId,
      memories,
    });
    // Metadata only — never the key or the user's content.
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
