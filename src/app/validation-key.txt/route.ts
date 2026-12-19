import { piAppForHost } from "@/lib/server/pi";

/** GET /validation-key.txt — Pi Developer Portal domain verification (key from Vercel env, per host). */
export async function GET(req: Request) {
  const key = piAppForHost(req.headers.get("host")).validationKey;
  if (!key) return new Response("Not configured", { status: 404 });
  return new Response(key, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=3600" } });
}
