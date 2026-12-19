"use client";

import { VIDEO_ENABLED } from "@/lib/features";
import { useMemo, useState } from "react";
import type { ChatConversation } from "@/lib/agents";
import type { ProducedFile, ProducedImage, ProducedVideo } from "@/lib/agent/types";
import { daysLeft } from "@/lib/client/files";
import { t, type UILang } from "@/lib/i18n";
import { FileAttachments } from "./MessageParts";
import { ImageGallery } from "./ImageGallery";
import { Icon } from "./icons";

const TTL_MS = 30 * 86_400_000;
type Tab = "images" | "videos" | "files";

interface Item<T> {
  item: T;
  chatId: string;
  chatTitle: string;
  at: number;
}

/** Everything Zamil made, across all chats: images, videos and files, newest first. */
export function LibraryView({
  lang,
  chats,
  onOpenChat,
}: {
  lang: UILang;
  chats: ChatConversation[];
  onOpenChat: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("images");
  const { images, videos, files } = useMemo(() => {
    const images: Item<ProducedImage>[] = [];
    const videos: Item<ProducedVideo>[] = [];
    const files: Item<ProducedFile>[] = [];
    for (const c of chats) {
      for (const m of c.messages) {
        const base = { chatId: c.id, chatTitle: c.title, at: m.createdAt };
        for (const i of m.images ?? []) if (i.url) images.push({ ...base, item: i });
        for (const v of m.videos ?? []) if (v.url) videos.push({ ...base, item: v });
        for (const f of m.files ?? []) if (f.url || f.base64) files.push({ ...base, item: f });
      }
    }
    const newest = <T,>(a: Item<T>, b: Item<T>) => b.at - a.at;
    return { images: images.sort(newest), videos: videos.sort(newest), files: files.sort(newest) };
  }, [chats]);

  const counts: Record<Tab, number> = { images: images.length, videos: videos.length, files: files.length };
  const expiry = (url: string | undefined, at: number, explicit?: string) => {
    const left = explicit ? daysLeft(explicit) : url?.startsWith("https://") ? daysLeft(at + TTL_MS) : null;
    return left === null ? null : (
      <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
        {t(lang, "daysLeft").replace("{n}", String(left))}
      </span>
    );
  };
  const openChat = (id: string) => (
    <button
      type="button"
      onClick={() => onOpenChat(id)}
      className="flex items-center gap-1 text-[11px] font-semibold text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white"
    >
      <Icon name="chat" className="h-3.5 w-3.5" />
      {t(lang, "openChat")}
    </button>
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-10">
      <h1 className="text-xl font-bold">{t(lang, "library")}</h1>
      <div role="tablist" className="mt-4 flex gap-1 border-b border-black/10 dark:border-white/10">
        {(VIDEO_ENABLED || videos.length > 0 ? (["images", "videos", "files"] as const) : (["images", "files"] as const)).map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px min-h-10 border-b-2 px-3 text-sm font-semibold transition ${
              tab === k ? "border-black dark:border-white" : "border-transparent text-neutral-500 hover:text-black dark:hover:text-white"
            }`}
          >
            {t(lang, k)} <span className="font-normal text-neutral-400">{counts[k]}</span>
          </button>
        ))}
      </div>

      {counts[tab] === 0 && <p className="py-16 text-center text-sm text-neutral-500">{t(lang, "libraryEmpty")}</p>}

      {tab === "images" && images.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {images.map(({ item, chatId, at }) => (
            <li key={item.id} className="relative">
              <ImageGallery images={[item]} pending={[]} lang={lang} />
              <div className="pointer-events-none absolute start-2 top-4">{expiry(item.url, at)}</div>
              <div className="mt-1">{openChat(chatId)}</div>
            </li>
          ))}
        </ul>
      )}

      {tab === "videos" && videos.length > 0 && (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {videos.map(({ item, chatId, at }) => (
            <li key={item.id}>
              <video src={item.url} controls playsInline preload="metadata" className="w-full rounded-xl bg-black" style={{ aspectRatio: `${item.width} / ${item.height}` }}>
                <track kind="captions" />
              </video>
              <div className="mt-1 flex items-center justify-between gap-2">
                {openChat(chatId)}
                {expiry(item.url, at)}
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === "files" && files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {files.map(({ item, chatId, chatTitle, at }) => (
            <li key={`${chatId}-${item.name}-${at}`}>
              <FileAttachments files={[item]} lang={lang} />
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                <span dir="auto" className="truncate">{chatTitle}</span>
                <span className="flex items-center gap-2">
                  {item.expiresAt && !item.base64 && (
                    <span>{t(lang, "daysLeft").replace("{n}", String(daysLeft(item.expiresAt) ?? 0))}</span>
                  )}
                  {openChat(chatId)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
