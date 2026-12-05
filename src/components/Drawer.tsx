"use client";

import type { ChatConversation } from "@/lib/agents";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

interface DrawerProps {
  open: boolean;
  lang: UILang;
  chats: ChatConversation[];
  activeChatId: string | null;
  onClose: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onGoTasks: () => void;
  onGoSettings: () => void;
}

export function Drawer({
  open,
  lang,
  chats,
  activeChatId,
  onClose,
  onNewChat,
  onSelectChat,
  onDeleteChat,
  onGoTasks,
  onGoSettings,
}: DrawerProps) {
  const visibleChats = chats.filter((c) => c.messages.length > 0);

  return (
    <div
      className={`fixed inset-0 z-50 ${open ? "" : "pointer-events-none"}`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />
      {/* Panel — slides in from the inline-start side (right in RTL, left in LTR). */}
      <aside
        role="dialog"
        aria-label={t(lang, "menu")}
        className={`absolute inset-y-0 start-0 flex w-[300px] max-w-[85vw] flex-col border-e border-black/10 bg-white shadow-xl transition-transform duration-200 ${
          open ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/10 px-4 py-3">
          <span className="font-display text-2xl font-semibold leading-none">Zamil</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, "close")}
            className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <button
            type="button"
            onClick={onNewChat}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-black/15 bg-white px-3.5 text-sm font-semibold transition hover:bg-neutral-100"
          >
            <Icon name="plus" className="h-4 w-4 shrink-0" />
            {t(lang, "newChat")}
          </button>

          <p className="mt-5 px-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
            {t(lang, "chatHistory")}
          </p>
          {visibleChats.length === 0 ? (
            <p className="mt-2 px-1 text-sm text-neutral-500">{t(lang, "noChats")}</p>
          ) : (
            <ul className="mt-1.5 space-y-0.5">
              {visibleChats.map((chat) => {
                const active = chat.id === activeChatId;
                return (
                  <li key={chat.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id)}
                      className={`flex min-h-11 w-full items-center rounded-xl px-3 text-start text-sm transition ${
                        active ? "bg-neutral-100 font-semibold" : "hover:bg-neutral-100"
                      }`}
                    >
                      <span className="block truncate pe-7">{chat.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteChat(chat.id);
                      }}
                      aria-label={`${t(lang, "deleteChat")}: ${chat.title}`}
                      className="absolute end-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-white hover:text-black"
                    >
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="mt-5 px-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
            {t(lang, "menu")}
          </p>
          <ul className="mt-1.5 space-y-0.5">
            <li>
              <button
                type="button"
                onClick={onGoTasks}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition hover:bg-neutral-100"
              >
                <Icon name="tasks" className="h-4 w-4 shrink-0" />
                {t(lang, "tasks")}
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={onGoSettings}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition hover:bg-neutral-100"
              >
                <Icon name="settings" className="h-4 w-4 shrink-0" />
                {t(lang, "settings")}
              </button>
            </li>
          </ul>
        </div>

        <p className="shrink-0 border-t border-black/10 px-4 py-3 text-xs text-neutral-500">
          {t(lang, "tagline")}
        </p>
      </aside>
    </div>
  );
}
