import type { ClientEvent } from "@/lib/events";
import { api } from "./api";

const seen = new Set<string>();

/** Count a screen or button (a name only, never content). Screens count once per app start. */
export function track(event: ClientEvent) {
  if (event === "open" || event.startsWith("view_")) {
    if (seen.has(event)) return;
    seen.add(event);
  }
  void api("/api/track", { client: "android", events: [event] }).catch(() => {});
}
