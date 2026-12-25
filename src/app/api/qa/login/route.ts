import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { piDb, sameSecret, signSession } from "@/lib/server/pi";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

/**
 * TEMPORARY, for one round of testing; removed afterwards. Signs in the two test accounts only.
 * Works while the database holds an unexpired hash of the code (`qa:login`), at most 24 hours.
 */
const ACCOUNTS = ["zz_qa_haiku", "zz_qa_muse"];
const DAY = 86_400_000;

export async function POST(req: NextRequest) {
  const no = () => NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!rateLimit(`qa:${clientIp(req.headers)}`, 10, 3_600_000).ok) return no();
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; account?: unknown };
  const account = ACCOUNTS.find((a) => a === body.account);
  if (!account || typeof body.code !== "string" || body.code.length < 40) return no();
  const row = await piDb<{ value?: { hash?: string; until?: number } } | null>("kv_get", { key: "qa:login" }).catch(() => null);
  const until = Number(row?.value?.until);
  if (!(until > Date.now() && until <= Date.now() + DAY)) return no();
  if (!sameSecret(createHash("sha256").update(body.code).digest("hex"), row?.value?.hash)) return no();
  // Sessions last 30 days from "now"; this one ends when the test does.
  const token = signSession({ uid: account, username: account, net: "mainnet" }, until - 30 * DAY);
  return NextResponse.json({ token, until });
}
