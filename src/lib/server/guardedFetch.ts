/**
 * fetch() for addresses that people (or other servers) gave us: https only, public addresses only
 * (checked again at connect time, so DNS can't change in between), no redirects followed, and a cap
 * on how much is read. Used for everything the MCP client does, its sign-in discovery included.
 */
import https from "node:https";
import { Readable, Transform } from "node:stream";
import { assertPublicUrl, pinnedLookup } from "./safeUrl";

const MAX_BYTES = 30 * 1024 * 1024;
/** Longest silence on a connection. */
const QUIET_MS = 200_000;

export async function guardedFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  if (input instanceof Request) throw new Error("Pass a URL.");
  const url = await assertPublicUrl(String(input));
  if (url.protocol !== "https:") throw new Error("Only https addresses can be connected.");
  const headers = new Headers(init.headers);
  const body = init.body === undefined || init.body === null ? null : Buffer.from(await new Response(init.body).arrayBuffer());
  if (init.body instanceof URLSearchParams && !headers.has("content-type")) headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
  if (body) headers.set("content-length", String(body.length));
  headers.set("accept-encoding", "identity");
  if (!headers.has("user-agent")) headers.set("user-agent", "Zamil/1.0");
  init.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      { method: init.method ?? "GET", headers: Object.fromEntries(headers), lookup: pinnedLookup as unknown as https.RequestOptions["lookup"], timeout: QUIET_MS, signal: init.signal ?? undefined },
      (res) => {
        const status = res.statusCode ?? 502;
        const out = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
          try {
            out.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          } catch {
            // A header the platform doesn't accept.
          }
        }
        if ([204, 205, 304].includes(status) || init.method === "HEAD") {
          res.resume();
          return resolve(new Response(null, { status, headers: out }));
        }
        let read = 0;
        const cap = new Transform({
          transform(chunk: Buffer, _enc, done) {
            read += chunk.length;
            done(read > MAX_BYTES ? new Error("The site sent too much data.") : null, chunk);
          },
        });
        res.on("error", (e) => cap.destroy(e));
        cap.on("close", () => res.destroy());
        res.pipe(cap);
        // An abort after the page is done ends here, not as an unhandled error.
        cap.on("error", () => undefined);
        resolve(new Response(Readable.toWeb(cap) as ReadableStream<Uint8Array>, { status: status < 200 || status > 599 ? 502 : status, headers: out }));
      },
    );
    req.on("timeout", () => req.destroy(new Error("The site took too long to answer.")));
    req.on("error", reject);
    req.end(body ?? undefined);
  });
}
