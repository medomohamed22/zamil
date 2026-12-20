import { NextResponse, type NextRequest } from "next/server";
import { authSession, piDb } from "@/lib/server/pi";

/** POST /api/app/devices { token, platform?, lang? } registers this phone for push; { token, remove: true } removes it. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; remove?: unknown; platform?: unknown; lang?: unknown };
  const token = typeof body.token === "string" && body.token.length > 20 && body.token.length < 4096 ? body.token : null;
  if (!token) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    if (body.remove === true) await piDb("device_del", { uid: session.uid, token }, req.signal);
    else
      await piDb(
        "device_put",
        { uid: session.uid, token, platform: body.platform === "ios" ? "ios" : "android", lang: body.lang === "ar" ? "ar" : "en" },
        req.signal,
      );
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
