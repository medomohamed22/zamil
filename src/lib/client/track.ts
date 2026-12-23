"use client";

import type { ClientEvent } from "@/lib/events";
import { piAuthHeader } from "./pi";

const seen = new Set<string>();
let queue: ClientEvent[] = [];
let timer: number | undefined;

/** Count a screen or button (a name only). Screens count once per visit. */
export function track(event: ClientEvent) {
  if (event === "open" || event.startsWith("view_")) {
    if (seen.has(event)) return;
    seen.add(event);
  }
  queue.push(event);
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const events = queue;
    queue = [];
    const auth = piAuthHeader();
    if (!auth.Authorization) return;
    void fetch("/api/track", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ events }) }).catch(() => undefined);
  }, 1_200);
}
