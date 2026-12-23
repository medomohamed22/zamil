import { NextResponse, type NextRequest } from "next/server";
import { authSession, piDb } from "@/lib/server/pi";

const MAX_BYTES = 3_800_000;

/** POST /api/ai/client-result { id, result } — output of code the user's browser ran for the current reply. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; result?: Record<string, unknown> };
  if (typeof b.id !== "string" || !/^[0-9a-f]{24}$/.test(b.id) || !b.result) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const r = b.result;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 20_000) : "");
  // The key holds the user's own id, so nobody can answer for someone else.
  await piDb("kv_put", {
    key: `ct:${session.uid}:${b.id}`,
    value: {
      ok: r.ok === true,
      unavailable: r.unavailable === true,
      stdout: text(r.stdout),
      stderr: text(r.stderr),
      files: (Array.isArray(r.files) ? r.files : [])
        .slice(0, 6)
        .filter((f): f is { name: string; base64: string } => typeof f?.name === "string" && typeof f?.base64 === "string")
        .map((f) => ({ name: f.name.slice(0, 80), base64: f.base64 })),
    },
  });
  return NextResponse.json({ ok: true });
}
