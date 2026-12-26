import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { authSession } from "./pi";
import { noteSecurity } from "./security";

/** For the owner's addresses: null when it is the owner, otherwise the answer to send. */
export async function ownerOnly(headers: Headers, place: string): Promise<NextResponse | null> {
  const session = await authSession(headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (isAdmin(session)) return null;
  noteSecurity("admin_refused", headers, place);
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}
