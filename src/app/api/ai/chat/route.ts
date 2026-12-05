import { NextResponse, type NextRequest } from "next/server";
import { getAgent, type AgentId } from "@/lib/agents";
import { generateLocalDemo } from "@/lib/ai/fallback";
import { chatWithMeta, type AgentReply } from "@/lib/ai/meta";

interface ChatBody {
  agentId?: string;
  messages?: { role?: string; content?: string }[];
}

const VALID_IDS = new Set(["sales", "support", "research", "coder"]);

export async function POST(req: NextRequest) {
  let body: ChatBody;
  try {
    body = (await req.json()) as ChatBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const agentId = (body.agentId ?? "") as AgentId;
  if (!VALID_IDS.has(agentId)) {
    return NextResponse.json({ error: "Unknown agentId" }, { status: 400 });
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

  const agent = getAgent(agentId);
  const model = process.env.META_MODEL ?? "muse-ember";
  const lastUserText = messages[messages.length - 1].content;

  // Demo mode: no key configured yet.
  if (!process.env.META_API_KEY) {
    const reply = generateLocalDemo(agentId, lastUserText);
    return NextResponse.json({
      mode: "demo",
      model,
      agentId,
      reply,
      note: "Demo mode — set META_API_KEY to talk to the live model.",
    });
  }

  try {
    const reply: AgentReply = await chatWithMeta({
      systemPrompt: agent.systemPrompt,
      messages,
    });
    return NextResponse.json({ mode: "live", model, agentId, reply });
  } catch {
    const reply = generateLocalDemo(agentId, lastUserText);
    return NextResponse.json({
      mode: "demo",
      model,
      agentId,
      reply,
      note: "Meta API was unreachable — fell back to the local demo generator.",
    });
  }
}
