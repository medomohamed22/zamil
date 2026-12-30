import { after, NextResponse, type NextRequest } from "next/server";
import { LOGIN_RULE, PASSWORD_MIN } from "@/lib/beta";
import { isBeta } from "@/lib/edition";
import { checkPassword, hashPassword } from "@/lib/server/beta";
import { betaDb, signSession } from "@/lib/server/pi";
import { clientIp, sharedLimit } from "@/lib/server/rateLimit";
import { noteSecurity } from "@/lib/server/security";
import { track } from "@/lib/server/track";

interface Row {
  uid: string;
  login: string;
  hash: string;
  must_change: boolean;
  disabled: boolean;
  expired: boolean;
}

/**
 * POST /api/beta/login { login, password, newPassword? } — sign-in of the test edition.
 * A first (temporary) password only answers { change: true }: no session until a new one is chosen.
 * With newPassword it is changed, and every older sign-in of the account stops working.
 */
export async function POST(req: NextRequest) {
  if (!isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { login?: unknown; password?: unknown; newPassword?: unknown };
  const login = typeof b.login === "string" ? b.login.trim().toLowerCase() : "";
  const password = typeof b.password === "string" ? b.password : "";
  if (!LOGIN_RULE.test(login) || !password || password.length > 200) return NextResponse.json({ error: "bad_login" }, { status: 401 });
  // Per address, then per account whatever the address.
  const free = (await sharedLimit("beta-login", clientIp(req.headers), 30, 900_000)).ok && (await sharedLimit("beta-account", login, 60, 3_600_000)).ok;
  if (!free) {
    noteSecurity("rate_limited", req.headers, "beta/login");
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  try {
    const row = await betaDb<Row | null>("login_get", { login }, req.signal);
    if (!(await checkPassword(password, row?.hash ?? null)) || !row) {
      noteSecurity("login_failed", req.headers, "beta/login");
      return NextResponse.json({ error: "bad_login" }, { status: 401 });
    }
    if (row.disabled || row.expired) return NextResponse.json({ error: row.disabled ? "disabled" : "expired" }, { status: 403 });
    if (b.newPassword !== undefined) {
      const next = typeof b.newPassword === "string" ? b.newPassword : "";
      if (next.length < PASSWORD_MIN || next.length > 200 || next === password || next.toLowerCase().includes(login)) return NextResponse.json({ error: "weak_password" }, { status: 400 });
      const r = await betaDb<{ ok: boolean }>("password_set", { uid: row.uid, hash: await hashPassword(next), was: row.hash });
      if (!r.ok) return NextResponse.json({ error: "try_again" }, { status: 409 });
    } else if (row.must_change) return NextResponse.json({ change: true });
    await betaDb("login_ok", { uid: row.uid });
    after(() => track(row.uid, ["login"]));
    return NextResponse.json({ token: signSession({ uid: row.uid, username: row.login, net: "mainnet" }), user: { uid: row.uid, username: row.login } });
  } catch (err) {
    console.error(JSON.stringify({ event: "beta_login_failed", error: err instanceof Error ? err.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "login_failed" }, { status: 502 });
  }
}
