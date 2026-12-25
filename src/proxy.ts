import { NextResponse, type NextRequest } from "next/server";
import { firstPageLang, LANG_COOKIE } from "@/lib/firstPageLang";

/** Only the first page: people whose phone is in Arabic get the Arabic one. */
export function proxy(req: NextRequest) {
  const lang = firstPageLang({
    asked: req.nextUrl.searchParams.get("lang"),
    chosen: req.cookies.get(LANG_COOKIE)?.value,
    accept: req.headers.get("accept-language"),
  });
  if (lang !== "ar") return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/ar";
  url.searchParams.delete("lang");
  const res = NextResponse.redirect(url, 307);
  // Depends on the visitor, so nobody may keep it for others.
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

export const config = { matcher: "/" };
