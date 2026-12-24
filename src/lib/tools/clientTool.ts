/** Work the user's own browser does for a reply: the server asks, the page answers (/api/ai/client-result). */
import { randomBytes } from "node:crypto";
import type { ClientToolEvent, ToolContext } from "@/lib/agent/types";
import { piDb } from "@/lib/server/pi";

export interface ClientToolResult {
  ok?: boolean;
  /** The device can't do it (old browser, download failed). */
  unavailable?: boolean;
  stdout?: string;
  stderr?: string;
  files?: { name: string; base64: string }[];
}

/** null = the device can't, or didn't answer in time. */
export async function askBrowser(uid: string, ask: Omit<ClientToolEvent, "type" | "id">, ctx: ToolContext, waitMs: number): Promise<ClientToolResult | null> {
  const id = randomBytes(12).toString("hex");
  const key = `ct:${uid}:${id}`;
  ctx.emit({ type: "client_tool", id, ...ask });
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 600));
    if (ctx.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const r = await piDb<{ value?: ClientToolResult } | null>("kv_take", { key }).catch(() => null);
    if (r?.value) return r.value.unavailable ? null : r.value;
  }
  return null;
}
