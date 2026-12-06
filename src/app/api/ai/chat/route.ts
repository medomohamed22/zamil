import { NextResponse, type NextRequest } from "next/server";
import { normalizeThinkingLevel, ZAMIL_SYSTEM_PROMPT } from "@/lib/agents";
import { generateLocalDemo } from "@/lib/ai/fallback";
import { chatWithMeta, chatWithMetaTools, chatWithResponsesTools, type AgentReply } from "@/lib/ai/meta";
import { SKILLS, skillCatalogPrompt } from "@/lib/skills";

interface ChatBody {
  messages?: { role?: string; content?: string }[];
  apiKey?: string;
  model?: string;
  thinking?: string;
  webSearch?: boolean;
}

export async function POST(req: NextRequest) {
  let body: ChatBody;
  try {
    body = (await req.json()) as ChatBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const messages = (body.messages ?? [])
    .filter((m) => typeof m?.content === "string" && m.content.trim() !== "")
    .slice(-12)
    .map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: (m.content as string).trim(),
    }));
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "A user message is required" }, { status: 400 });
  }

  // Precedence: key/model from the request body (user's own key from Settings)
  // win over the server environment; the env wins over the built-in default.
  const bodyKey = typeof body.apiKey === "string" && body.apiKey.trim() !== "" ? body.apiKey.trim() : undefined;
  const bodyModel =
    typeof body.model === "string" && body.model.trim() !== "" ? body.model.trim() : undefined;
  const apiKey = bodyKey ?? process.env.META_API_KEY;
  const model = bodyModel ?? process.env.META_MODEL ?? "muse-ember";
  const thinking = normalizeThinkingLevel(body.thinking);
  const webSearch = body.webSearch !== false;
  const lastUserText = messages[messages.length - 1].content;

  // Demo mode: no key configured yet.
  if (!apiKey) {
    const reply = generateLocalDemo(lastUserText);
    return NextResponse.json({
      mode: "demo",
      model,
      reply,
      sources: [],
      note: "Demo mode — set META_API_KEY to talk to the live model.",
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
    const systemPrompt = `${ZAMIL_SYSTEM_PROMPT}\n\n${skillCatalogPrompt()}`;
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
    return NextResponse.json({
      mode: "demo",
      model,
      reply,
      sources: [],
      note: "Meta API was unreachable — fell back to the local demo generator.",
    });
  }
}
