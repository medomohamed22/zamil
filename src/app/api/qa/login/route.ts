import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { piDb, sameSecret, signSession } from "@/lib/server/pi";
import { sharedLimit, clientIp } from "@/lib/server/rateLimit";

/**
 * TEMPORARY, for recording the demo; removed afterwards. Signs in one test account only.
 * Works while the database holds an unexpired hash of the code (`qa:login`), at most 24 hours.
 */
const ACCOUNT = "zz_qa_demo_account";
const DAY = 86_400_000;

export async function POST(req: NextRequest) {
  const no = () => NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await sharedLimit("qa", clientIp(req.headers), 10, 3_600_000)).ok) return no();
  const body = (await req.json().catch(() => ({}))) as { code?: unknown };
  if (typeof body.code !== "string" || body.code.length < 40) return no();
  const row = await piDb<{ value?: { hash?: string; until?: number } } | null>("kv_get", { key: "qa:login" }).catch(() => null);
  const until = Number(row?.value?.until);
  if (!(until > Date.now() && until <= Date.now() + DAY)) return no();
  if (!sameSecret(createHash("sha256").update(body.code).digest("hex"), row?.value?.hash)) return no();
  // Sessions last 30 days from "now"; this one ends when the recording does.
  return NextResponse.json({ token: signSession({ uid: ACCOUNT, username: "zamil_demo", net: "mainnet" }, until - 30 * DAY), until });
}
