"use client";

import { useState } from "react";
import type { Source } from "@/lib/agent/types";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Letter badge per site (no third-party favicon requests: privacy-safe). */
function SiteBadge({ host, className = "" }: { host: string; className?: string }) {
  let h = 0;
  for (const ch of host) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      aria-hidden="true"
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold uppercase text-white ring-2 ring-white dark:ring-black ${className}`}
      style={{ backgroundColor: `hsl(${h} 45% 38%)` }}
    >
      {host.charAt(0)}
    </span>
  );
}

/** Perplexity-style sources: a stacked chip that opens a numbered list. */
export function SourcesBar({ sources, lang }: { sources: Source[]; lang: UILang }) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;
  const hosts = [...new Set(sources.map((s) => hostOf(s.url)))];
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-8 items-center gap-2 rounded-full border border-black/10 bg-neutral-50 py-1 pe-3 ps-1.5 text-xs font-semibold transition hover:bg-neutral-100 dark:border-white/15 dark:bg-neutral-900 dark:hover:bg-neutral-800"
      >
        <span className="flex -space-x-1.5 rtl:space-x-reverse">
          {hosts.slice(0, 4).map((h) => (
            <SiteBadge key={h} host={h} />
          ))}
        </span>
        {t(lang, "sourcesCount").replace("{n}", String(sources.length))}
        <Icon name="chevron-down" className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ol className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {sources.map((s, i) => {
            const host = hostOf(s.url);
            return (
              <li key={s.url}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start gap-2 rounded-xl border border-black/10 px-2.5 py-2 transition hover:bg-neutral-50 dark:border-white/10 dark:hover:bg-neutral-900"
                >
                  <span className="mt-0.5 text-[11px] font-bold tabular-nums text-neutral-400">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="line-clamp-2 text-[13px] font-medium leading-snug">
                      {s.title}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <SiteBadge host={host} className="h-3.5 w-3.5 text-[8px] ring-0" />
                      <span dir="ltr" className="truncate">{host}</span>
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
