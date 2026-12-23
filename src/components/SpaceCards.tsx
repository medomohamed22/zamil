"use client";

import { useState } from "react";
import type { SpaceCard } from "@/lib/agent/types";
import { copyText } from "@/lib/client/chatUtils";
import type { UILang } from "@/lib/i18n";
import { SPACE_TEXT, type SpaceTab } from "@/lib/spaceText";
import { Icon } from "./icons";

export const spaceTarget = (c: SpaceCard): { tab: SpaceTab; id?: string } => ({ tab: c.kind === "deck" ? "cards" : c.kind === "page" ? "pages" : "records", id: c.id });

/** What a reply saved, with a way to open it. */
export function SpaceCards({ cards, lang, onOpen }: { cards: SpaceCard[]; lang: UILang; onOpen: (c: SpaceCard) => void }) {
  const s = SPACE_TEXT[lang];
  const [copied, setCopied] = useState("");
  const pill = "min-h-10 shrink-0 rounded-full border border-black/15 px-4 text-[13px] font-semibold dark:border-white/20";
  return (
    <div className="mt-2.5 space-y-2">
      {cards.map((c) => (
        <div key={`${c.kind}:${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-black/10 px-3.5 py-2.5 dark:border-white/15">
          <Icon name={c.kind === "deck" ? "graduation" : c.kind === "page" ? "globe" : "list"} className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1 basis-32">
            <span className="block truncate text-sm font-semibold"><bdi>{c.title}</bdi></span>
            {c.kind === "page" ? (
              <a href={c.url} target="_blank" rel="noreferrer" className="block truncate text-xs underline underline-offset-2"><bdi dir="ltr">{c.url?.replace("https://", "")}</bdi></a>
            ) : (
              c.note && <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400"><bdi>{c.kind === "deck" ? s.cards.replace("{n}", c.note) : c.note}</bdi></span>
            )}
          </span>
          {c.kind === "page" ? (
            <button type="button" className={pill} onClick={() => void copyText(c.url ?? "").then((ok) => ok && setCopied(c.id))}>{copied === c.id ? s.copied : s.copy}</button>
          ) : (
            <button type="button" className={pill} onClick={() => onOpen(c)}>{c.kind === "deck" ? s.viewDeck : s.viewRecords}</button>
          )}
        </div>
      ))}
    </div>
  );
}
