import { NextResponse, type NextRequest } from "next/server";
import { USER_FILTERS, USER_SORTS } from "@/lib/adminUsers";
import { ownerOnly } from "@/lib/server/adminGate";
import { agentDb, tierLimits } from "@/lib/server/pi";

const oneOf = <T extends string>(list: readonly T[], v: unknown): T => list.find((x) => x === v) ?? list[0];

/**
 * Owner only. Daily totals and times, never what anyone wrote.
 *   { q?, filter?, sort?, offset? }  a page of 25 people
 *   { uid }                          one person
 */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/users");
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const one = typeof b.uid === "string" && /^[\w-]{1,100}$/.test(b.uid) ? b.uid : null;
    const r = one
      ? await agentDb("admin_user", { uid: one }, req.signal)
      : await agentDb(
          "admin_users",
          {
            free: tierLimits().free.message,
            q: typeof b.q === "string" ? b.q.slice(0, 60) : "",
            filter: oneOf(USER_FILTERS, b.filter),
            sort: oneOf(USER_SORTS, b.sort),
            offset: Number.isInteger(b.offset) ? Math.min(Math.max(Number(b.offset), 0), 100_000) : 0,
          },
          req.signal,
        );
    if (!r) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
