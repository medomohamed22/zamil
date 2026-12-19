/**
 * SSRF guard for server-side fetches of user/model-supplied URLs:
 * http(s) only, default ports only, and the host must resolve to public
 * addresses (no localhost, private ranges, link-local/cloud metadata).
 * Redirects are followed manually so every hop is checked.
 */

import { lookup } from "node:dns/promises";
import { lookup as lookupCb, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isPrivateAddress } from "./ip";

export { isPrivateAddress, ipv6Hextets } from "./ip";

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

/**
 * DNS lookup used at CONNECT time: every resolved address is re-checked,
 * so an answer that changes between the URL check and the connection
 * (DNS rebinding) cannot reach a private address.
 */
export function pinnedLookup(
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (err: Error | null, address: string | LookupAddress[], family?: number) => void,
): void {
  lookupCb(hostname, { family: options.family ?? 0, all: true, verbatim: true }, (err, addrs) => {
    if (err) return callback(err, "", 4);
    const list = addrs as LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      return callback(new Error("That address is not reachable from here."), "", 4);
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

export interface SafeFetchResult {
  url: string;
  contentType: string;
  bytes: Uint8Array;
}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  bytes: Uint8Array;
}

/** One GET with the pinned lookup, a byte cap and a timeout (no redirects). */
function getOnce(url: URL, maxBytes: number, timeoutMs: number, signal?: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        lookup: pinnedLookup as unknown as http.RequestOptions["lookup"],
        timeout: timeoutMs,
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ZamilBot/1.0)",
          Accept: "text/html,application/xhtml+xml,text/plain,application/json,application/pdf;q=0.9,*/*;q=0.5",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        const declared = Number(res.headers["content-length"]);
        if (declared > maxBytes) {
          res.destroy();
          reject(new Error("The page is too large to read."));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > maxBytes) {
            // Keep what fits and stop reading.
            chunks.push(c.subarray(0, c.length - (total - maxBytes)));
            res.destroy();
            resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes: new Uint8Array(Buffer.concat(chunks)) });
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes: new Uint8Array(Buffer.concat(chunks)) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("The page took too long to answer.")));
    req.on("error", reject);
    req.end();
  });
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
    const res = await getOnce(url, maxBytes, opts.timeoutMs ?? 15_000, opts.signal);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.location;
      if (!loc) throw new Error(`Redirect without a location (${res.status}).`);
      current = new URL(loc, url).toString();
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`The page answered ${res.status}.`);
    return { url: url.toString(), contentType: String(res.headers["content-type"] ?? ""), bytes: res.bytes };
  }
  throw new Error("Too many redirects.");
}
