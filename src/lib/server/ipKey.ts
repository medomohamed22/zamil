import { ipv6Hextets } from "./ip";

/**
 * Client key for rate limits. On Vercel, x-forwarded-for is set by the
 * platform (the first entry is the real client). IPv6 clients are keyed by
 * their /64, since one user usually controls a whole /64.
 */
export function clientIp(headers: Headers): string {
  const raw = (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim();
  if (raw.includes(":")) {
    const h = ipv6Hextets(raw);
    if (h) return `${h.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
  }
  return raw;
}
