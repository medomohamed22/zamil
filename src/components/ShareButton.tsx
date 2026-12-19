"use client";

import { useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { copyText } from "@/lib/client/chatUtils";
import { Icon } from "./icons";

/** Header button: creates a read-only link (30 days), then opens the share sheet or copies it. */
export function ShareButton({ lang, onShare }: { lang: UILang; onShare: () => Promise<string | null> }) {
  const [state, setState] = useState<"idle" | "busy" | "copied" | "failed">("idle");
  async function go() {
    if (state === "busy") return;
    setState("busy");
    const url = await onShare();
    if (!url) {
      setState("failed");
      setTimeout(() => setState("idle"), 2500);
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ url, title: "Zamil" });
        setState("idle");
        return;
      }
    } catch {
      // Cancelled: fall back to copying.
    }
    await copyText(url);
    setState("copied");
    setTimeout(() => setState("idle"), 2500);
  }
  const label = state === "copied" ? t(lang, "linkCopied") : state === "failed" ? t(lang, "shareFailed") : t(lang, "shareChat");
  return (
    <button
      type="button"
      onClick={() => void go()}
      aria-label={t(lang, "shareChat")}
      title={t(lang, "shareChatHint")}
      className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-200 dark:hover:bg-neutral-900"
      disabled={state === "busy"}
    >
      <Icon name={state === "copied" ? "check" : "share"} className="h-4 w-4" />
      <span className={state === "idle" || state === "busy" ? "hidden sm:inline" : ""}>{label}</span>
    </button>
  );
}
