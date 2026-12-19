/**
 * SSRF guard for server-side fetches of user/model-supplied URLs:
 * http(s) only, default ports only, and the host must resolve to public
 * addresses (no localhost, private ranges, link-local/cloud metadata).
 * Redirects are followed manually so every hop is checked.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return ipv4Private(ip);
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return ipv4Private(mapped[1]);
  return v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https URLs can be read.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Only default ports are allowed.");
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new Error("That address is not reachable from here.");
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new Error("That address is not reachable from here.");
  }
  return url;
}

export interface SafeFetchResult {
  url: string;
  contentType: string;
  bytes: Uint8Array;
}

/** GET a public URL with redirect checks, a byte cap and a timeout. */
export async function safeFetch(
  raw: string,
  opts: { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<SafeFetchResult> {
  const maxBytes = opts.maxBytes ?? 3_000_000;
  let current = raw;
  for (let hop = 0; hop < 5; hop++) {
    const url = await assertPublicUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
    opts.signal?.addEventListener("abort", () => controller.abort(), { once: true });
    try {
      const res = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ZamilBot/1.0; +https://github.com)",
          Accept: "text/html,application/xhtml+xml,text/plain,application/json,application/pdf;q=0.9,*/*;q=0.5",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error(`Redirect without a location (${res.status}).`);
        current = new URL(loc, url).toString();
        continue;
      }
      if (!res.ok) throw new Error(`The page answered ${res.status}.`);
      const declared = Number(res.headers.get("content-length"));
      if (declared > maxBytes) throw new Error("The page is too large to read.");
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
      const bytes = new Uint8Array(Math.min(total, maxBytes));
      let off = 0;
      for (const c of chunks) {
        bytes.set(c.subarray(0, Math.min(c.byteLength, bytes.length - off)), off);
        off += c.byteLength;
        if (off >= bytes.length) break;
      }
      return { url: url.toString(), contentType: res.headers.get("content-type") ?? "", bytes };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects.");
}
