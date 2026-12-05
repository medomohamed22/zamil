import { NextResponse, type NextRequest } from "next/server";
import { listModels } from "@/lib/ai/meta";

interface ModelsBody {
  apiKey?: string;
}

/**
 * POST /api/ai/models — list the models available to a user-supplied key.
 * Body: { apiKey }. The key is never logged and never echoed back.
 * 400 when the key is missing, 401 for an invalid key, 502 when Meta is
 * unreachable or returns an unexpected error.
 */
export async function POST(req: NextRequest) {
  let body: ModelsBody;
  try {
    body = (await req.json()) as ModelsBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (!apiKey) {
    return NextResponse.json({ error: "An API key is required" }, { status: 400 });
  }

  try {
    const models = await listModels(apiKey);
    return NextResponse.json({ models });
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 401 || status === 403) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }
    return NextResponse.json({ error: "Could not reach Meta's API" }, { status: 502 });
  }
}
