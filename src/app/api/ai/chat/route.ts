import { NextResponse, type NextRequest } from "next/server";
import { normalizeThinkingLevel, ZAMIL_SYSTEM_PROMPT } from "@/lib/agents";
import { generateLocalDemo } from "@/lib/ai/fallback";
import { isArabicText } from "@/lib/i18n";
import {
  chatWithMeta,
  chatWithMetaStream,
  chatWithMetaTools,
  chatWithMetaToolsStream,
  chatWithResponsesTools,
  chatWithResponsesToolsStream,
  type AgentReply,
  type ApiMessage,
  type MessageContent,
  type MessageContentPart,
  type StreamEvent,
} from "@/lib/ai/meta";
import { SKILLS, skillCatalogPrompt } from "@/lib/skills";
import { resolveChatModel } from "@/lib/ai/models";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

/** Tool loops (search, files, images) can take well over a minute. */
export const maxDuration = 300;

/** ~6 MB of image bytes per attached photo (base64 is 4/3 of the bytes). */
const MAX_IMAGE_DATA_URL_CHARS = 8_000_000;
/** Server-key requests per IP per hour (users with their own key are not limited). */
const SERVER_KEY_LIMIT = 30;
const SERVER_KEY_WINDOW_MS = 60 * 60 * 1000;

interface ChatBody {
  messages?: { role?: string; content?: unknown }[];
  apiKey?: string;
  model?: string;
  thinking?: string;
  webSearch?: boolean;
  stream?: boolean;
}

/** Normalize a message's content: plain text, or text + image parts
 * (attached photos sent as vision inputs). At most 5 images per message. */
function normalizeContent(raw: unknown): MessageContent | null {
  if (typeof raw === "string") {
    const t = raw.trim();
    return t === "" ? null : t;
  }
  if (Array.isArray(raw)) {
    const parts: MessageContentPart[] = [];
    let images = 0;
    for (const p of raw) {
      if (typeof p !== "object" || p === null) continue;
      const part = p as { type?: unknown; text?: unknown; image_url?: unknown };
      if (part.type === "text" && typeof part.text === "string" && part.text.trim() !== "") {
        parts.push({ type: "text", text: part.text.trim() });
      } else if (
        part.type === "image_url" &&
        images < 5 &&
        typeof part.image_url === "object" &&
        part.image_url !== null
      ) {
        const url = (part.image_url as { url?: unknown }).url;
        if (
          typeof url === "string" &&
          /^data:image\/(png|jpe?g|webp|gif);base64,/.test(url) &&
          url.length <= MAX_IMAGE_DATA_URL_CHARS
        ) {
          parts.push({ type: "image_url", image_url: { url } });
          images += 1;
        }
      }
    }
    return parts.length > 0 ? parts : null;
  }
  return null;
}

/** Plain text of a message (text parts joined), for demo replies and checks. */
function messageText(content: MessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

/** True when the message carries attached images or files. */
function messageHasAttachments(content: MessageContent): boolean {
  if (typeof content !== "string") {
    return content.some((p) => p.type === "image_url");
  }
  return /\[Attached file/i.test(content);
}

/** One short line (in the message language) for demo mode: attached items
 * are only visible to the live model once a key is set. */
function demoAttachmentNote(ar: boolean): string {
  return ar
    ? "\n\nملاحظة: الصور والملفات المرفقة تظهر للنموذج المباشر فقط — أضف مفتاحك في الإعدادات."
    : "\n\nNote: attached images and files are visible to the live model only — add your key in Settings.";
}

/** Wrap a streaming run in an SSE response. The run emits events; on
 * failure an error event is sent and the stream closes. */
function sseResponse(
  run: (send: (event: StreamEvent) => void) => Promise<void>,
): Response {
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const send = (event: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      try {
        await run(send);
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Stream failed.",
        });
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            // Ignore.
          }
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

export async function POST(req: NextRequest) {
  let body: ChatBody;
  try {
    body = (await req.json()) as ChatBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const messages: ApiMessage[] = (body.messages ?? [])
    .map((m) => {
      const content = normalizeContent(m?.content);
      if (!content) return null;
      return {
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content,
      };
    })
    .filter((m): m is ApiMessage => m !== null)
    .slice(-12);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "A user message is required" }, { status: 400 });
  }

  // Precedence: key/model from the request body (user's own key from Settings)
  // win over the server environment; the env wins over the built-in default.
  const bodyKey = typeof body.apiKey === "string" && body.apiKey.trim() !== "" ? body.apiKey.trim() : undefined;
  const bodyModel =
    typeof body.model === "string" && body.model.trim() !== "" ? body.model.trim() : undefined;
  const apiKey = bodyKey ?? process.env.META_API_KEY;

  // The server's own key is a shared budget: rate-limit it per IP.
  if (!bodyKey && apiKey) {
    const limit = rateLimit(`chat:${clientIp(req.headers)}`, SERVER_KEY_LIMIT, SERVER_KEY_WINDOW_MS);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "rate_limited", message: "Too many requests — add your own API key in Settings or try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }
  }
  const model = resolveChatModel(bodyModel, process.env.META_MODEL);
  const thinking = normalizeThinkingLevel(body.thinking);
  const webSearch = body.webSearch !== false;
  const wantsStream = body.stream === true;
  const lastMessage = messages[messages.length - 1];
  const lastUserText = messageText(lastMessage.content);
  const hasAttachments = messageHasAttachments(lastMessage.content);

  // Demo mode: no key configured yet.
  if (!apiKey) {
    const reply = generateLocalDemo(lastUserText);
    if (hasAttachments) reply.text += demoAttachmentNote(isArabicText(lastUserText));
    return NextResponse.json({
      mode: "demo",
      model,
      reply,
      sources: [],
      note: "Demo mode — set META_API_KEY to talk to the live model.",
    });
  }

  const systemPrompt = `${ZAMIL_SYSTEM_PROMPT}\n\n${skillCatalogPrompt()}`;

  // Streaming mode: same three-tier fallback as the JSON path, but the
  // reply arrives as SSE deltas. If a tier fails before emitting anything,
  // the next tier is tried; if it fails mid-stream, an error event ends
  // the stream and the client keeps the partial text (and can retry once
  // over plain JSON).
  if (wantsStream) {
    return sseResponse(async (send) => {
      let emitted = false;
      const track = (event: StreamEvent) => {
        if (event.type === "delta" || event.type === "tool" || event.type === "done") {
          emitted = true;
        }
        send(event);
      };
      try {
        await chatWithMetaToolsStream({
          systemPrompt,
          messages,
          apiKey,
          model,
          thinking,
          skills: SKILLS,
          signal: req.signal,
          onEvent: track,
        });
        return;
      } catch (err) {
        if (emitted) throw err;
      }
      try {
        await chatWithResponsesToolsStream({
          systemPrompt,
          messages,
          apiKey,
          model,
          thinking,
          skills: SKILLS,
          webSearch,
          signal: req.signal,
          onEvent: track,
        });
        return;
      } catch (err) {
        if (emitted) throw err;
      }
      // Last resort: plain tool-less stream (its prompt promises no tools).
      await chatWithMetaStream({
        systemPrompt: ZAMIL_SYSTEM_PROMPT,
        messages,
        apiKey,
        model,
        thinking,
        signal: req.signal,
        onEvent: track,
      });
    });
  }

  try {
    // Live mode: the function-calling loop lets the model use skills
    // (web search, document creation). The tool loop runs FIRST on the Chat
    // Completions wire; if that wire rejects tools, the SAME loop runs on
    // the Responses wire (which live requests use when web search is on), so
    // a file request still produces a file. Only if both tool wires fail do
    // we fall back to the plain tool-less path — and that path's prompt
    // promises no tools, so the model answers honestly instead of handing
    // the user manual "copy this into Word" instructions.
    let reply: AgentReply;
    try {
      reply = await chatWithMetaTools({
        systemPrompt,
        messages,
        apiKey,
        model,
        thinking,
        skills: SKILLS,
      });
    } catch {
      try {
        reply = await chatWithResponsesTools({
          systemPrompt,
          messages,
          apiKey,
          model,
          thinking,
          skills: SKILLS,
          webSearch,
        });
      } catch {
        reply = await chatWithMeta({
          systemPrompt: ZAMIL_SYSTEM_PROMPT,
          messages,
          apiKey,
          model,
          thinking,
          webSearch,
        });
      }
    }
    return NextResponse.json({
      mode: "live",
      model,
      reply,
      sources: reply.sources ?? [],
      files: reply.files ?? [],
    });
  } catch {
    const reply = generateLocalDemo(lastUserText);
    if (hasAttachments) reply.text += demoAttachmentNote(isArabicText(lastUserText));
    return NextResponse.json({
      mode: "demo",
      model,
      reply,
      sources: [],
      note: "Meta API was unreachable — fell back to the local demo generator.",
    });
  }
}
