import { NextResponse, type NextRequest } from "next/server";
import { listChatModels, MetaApiError } from "@/lib/meta/client";

/**
 * POST /api/ai/models — list the chat models available to a user's key.
 * Body: { apiKey }. The key is never logged and never echoed back.
 * 400 when the key is missing, 401 for an invalid key, 502 otherwise.
 */
export async function POST(req: NextRequest) {
  let apiKey = "";
  try {
    const body = (await req.json()) as { apiKey?: unknown };
    apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (!apiKey) {
    return NextResponse.json({ error: "An API key is required" }, { status: 400 });
  }
  try {
    const models = await listChatModels({ apiKey }, req.signal);
    return NextResponse.json({ models });
  } catch (error) {
    if (error instanceof MetaApiError && error.code === "invalid_key") {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }
    return NextResponse.json({ error: "Could not reach Meta's API" }, { status: 502 });
  }
}
