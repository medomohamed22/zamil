"use client";

import { useMemo, useState } from "react";
import type { ChatConversation } from "@/lib/agents";
import { t, type UILang } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";
import type { Account } from "@/lib/client/sync";
import { GoogleSignIn } from "./GoogleSignIn";

export type View = "chat" | "settings" | "library" | "projects";

interface SidebarProps {
  lang: UILang;
  /** Mobile: drawer open state. Desktop: ignored (always visible unless collapsed). */
  open: boolean;
  collapsed: boolean;
  view: View;
  chats: ChatConversation[];
  activeChatId: string | null;
  onClose: () => void;
  onToggleCollapsed: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onGo: (view: View) => void;
  /** Sections that exist yet (shown in the nav). */
  sections?: { library?: boolean; projects?: boolean };
  account?: Account | null;
  authAvailable?: boolean;
  syncError?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
}

type Group = { key: "pinned" | "today" | "yesterday" | "week" | "older"; chats: ChatConversation[] };

function groupChats(chats: ChatConversation[], now = Date.now()): Group[] {
  const day = 86400_000;
  const startToday = new Date(new Date(now).toDateString()).getTime();
  const groups: Record<Group["key"], ChatConversation[]> = { pinned: [], today: [], yesterday: [], week: [], older: [] };
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (c.pinned) groups.pinned.push(c);
    else if (c.updatedAt >= startToday) groups.today.push(c);
    else if (c.updatedAt >= startToday - day) groups.yesterday.push(c);
    else if (c.updatedAt >= startToday - 7 * day) groups.week.push(c);
    else groups.older.push(c);
  }
  return (["pinned", "today", "yesterday", "week", "older"] as const).map((key) => ({ key, chats: groups[key] })).filter((g) => g.chats.length);
}

const GROUP_LABEL: Record<Group["key"], "pinned" | "today" | "yesterday" | "previous7" | "older"> = {
  pinned: "pinned",
  today: "today",
  yesterday: "yesterday",
  week: "previous7",
  older: "older",
};

/** Text of a chat used for search (title + message text). */
function haystack(c: ChatConversation): string {
  return `${c.title}\n${c.messages.map((m) => m.text ?? "").join("\n")}`.toLowerCase();
}

function SidebarBody(props: SidebarProps & { onAfterNavigate: () => void }) {
  const { lang, chats, activeChatId, view } = props;
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const visible = useMemo(() => {
    const withMessages = chats.filter((c) => c.messages.length > 0);
    const q = query.trim().toLowerCase();
    return q ? withMessages.filter((c) => haystack(c).includes(q)) : withMessages;
  }, [chats, query]);
  const groups = useMemo(() => groupChats(visible), [visible]);

  const nav = (id: View, icon: IconName, label: string) => (
    <button
      type="button"
      onClick={() => {
        props.onGo(id);
        props.onAfterNavigate();
      }}
      aria-current={view === id ? "page" : undefined}
      className={`flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition ${
        view === id ? "bg-neutral-100 dark:bg-neutral-800" : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
      }`}
    >
      <Icon name={icon} className="h-4 w-4 shrink-0" />
      {label}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={() => {
            props.onNewChat();
            props.onAfterNavigate();
          }}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-black px-3.5 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
        >
          <Icon name="plus" className="h-4 w-4 shrink-0" />
          {t(lang, "newChat")}
        </button>
        <label className="relative block">
          <span className="sr-only">{t(lang, "searchChats")}</span>
          <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, "searchChats")}
            dir="auto"
            className="min-h-10 w-full rounded-xl border border-black/10 bg-neutral-50 ps-9 pe-3 text-sm outline-none transition focus:border-black/30 focus:bg-white dark:border-white/10 dark:bg-neutral-900 dark:focus:bg-black"
          />
        </label>
        {(props.sections?.library || props.sections?.projects) && (
          <nav className="space-y-0.5 pt-1">
            {props.sections?.library && nav("library", "image", t(lang, "library"))}
            {props.sections?.projects && nav("projects", "folder", t(lang, "projects"))}
          </nav>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {groups.length === 0 ? (
          <p className="mt-3 px-1 text-sm text-neutral-500 dark:text-neutral-400">{query ? t(lang, "noSearchResults") : t(lang, "noChats")}</p>
        ) : (
          groups.map((g) => (
            <section key={g.key} className="mt-3">
              <h3 className="px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{t(lang, GROUP_LABEL[g.key])}</h3>
              <ul className="mt-1 space-y-0.5">
                {g.chats.map((chat) => {
                  const active = chat.id === activeChatId && view === "chat";
                  if (renaming === chat.id) {
                    return (
                      <li key={chat.id}>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameText.trim()) props.onRenameChat(chat.id, renameText.trim());
                            setRenaming(null);
                          }}
                        >
                          <input
                            autoFocus
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            onBlur={() => setRenaming(null)}
                            dir="auto"
                            aria-label={t(lang, "rename")}
                            className="min-h-10 w-full rounded-xl border border-black/30 px-3 text-sm outline-none dark:border-white/30 dark:bg-black"
                          />
                        </form>
                      </li>
                    );
                  }
                  return (
                    <li key={chat.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => {
                          props.onSelectChat(chat.id);
                          props.onAfterNavigate();
                        }}
                        className={`flex min-h-10 w-full items-center gap-2 rounded-xl px-3 text-start text-sm transition ${
                          active ? "bg-neutral-100 font-semibold dark:bg-neutral-800" : "hover:bg-neutral-100 dark:hover:bg-neutral-900"
                        }`}
                      >
                        {chat.pinned && <Icon name="pin" className="h-3.5 w-3.5 shrink-0 text-neutral-400" />}
                        {chat.projectId && <Icon name="folder" className="h-3.5 w-3.5 shrink-0 text-neutral-400" />}
                        <span className="block min-w-0 flex-1 truncate pe-6" dir="auto">
                          {chat.title || t(lang, "newChat")}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMenuFor(menuFor === chat.id ? null : chat.id)}
                        aria-label={`${t(lang, "chatOptions")}: ${chat.title}`}
                        aria-expanded={menuFor === chat.id}
                        className="absolute end-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 opacity-100 transition hover:bg-white hover:text-black lg:opacity-0 lg:group-hover:opacity-100 dark:hover:bg-neutral-800 dark:hover:text-white"
                      >
                        <Icon name="more" className="h-4 w-4" />
                      </button>
                      {menuFor === chat.id && (
                        <div role="menu" className="absolute end-1 top-10 z-20 w-44 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-lg dark:border-white/15 dark:bg-neutral-900">
                          {(
                            [
                              ["pin", chat.pinned ? t(lang, "unpin") : t(lang, "pin"), () => props.onTogglePin(chat.id)],
                              ["edit", t(lang, "rename"), () => { setRenameText(chat.title); setRenaming(chat.id); }],
                              ["trash", t(lang, "deleteChat"), () => props.onDeleteChat(chat.id)],
                            ] as [IconName, string, () => void][]
                          ).map(([icon, label, fn]) => (
                            <button
                              key={label}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                fn();
                                setMenuFor(null);
                              }}
                              className={`flex min-h-10 w-full items-center gap-2 px-3 text-sm transition hover:bg-neutral-100 dark:hover:bg-neutral-800 ${icon === "trash" ? "text-red-600 dark:text-red-400" : ""}`}
                            >
                              <Icon name={icon} className="h-4 w-4" />
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-black/10 px-3 py-2 dark:border-white/10">
        {props.account ? (
          <div className="flex items-center gap-2.5 px-2 py-2">
            {props.account.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element -- Google profile picture
              <img src={props.account.avatar} alt="" referrerPolicy="no-referrer" className="h-8 w-8 shrink-0 rounded-full" />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black text-xs font-bold uppercase text-white dark:bg-white dark:text-black">
                {props.account.name.charAt(0)}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate text-sm font-semibold">{props.account.name}</span>
              <span className={`block truncate text-[11px] ${props.syncError ? "text-red-600" : "text-neutral-500"}`}>
                {props.syncError ? t(lang, "syncError") : t(lang, "synced")}
              </span>
            </span>
            <button
              type="button"
              onClick={props.onSignOut}
              className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-neutral-500 transition hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
            >
              {t(lang, "signOut")}
            </button>
          </div>
        ) : props.authAvailable ? (
          <GoogleSignIn
            lang={lang}
            fallback={
              <button
                type="button"
                onClick={props.onSignIn}
                className="mb-1 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-black/15 bg-white px-3 text-sm font-semibold transition hover:bg-neutral-50 dark:border-white/20 dark:bg-black dark:hover:bg-neutral-900"
              >
                <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
                  <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z" />
                  <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
                </svg>
                {t(lang, "signInGoogle")}
              </button>
            }
          />
        ) : null}
        {nav("settings", "settings", t(lang, "settings"))}
      </div>
    </div>
  );
}

/**
 * Navigation: a fixed, collapsible column on desktop (lg+) and a slide-in
 * drawer on mobile. Both render the same body.
 */
export function Sidebar(props: SidebarProps) {
  const { lang, open, collapsed, onClose } = props;
  return (
    <>
      {/* Desktop column */}
      {!collapsed && (
        <aside aria-label={t(lang, "menu")} className="hidden w-[272px] shrink-0 flex-col border-e border-black/10 bg-neutral-50 dark:border-white/10 dark:bg-neutral-950 lg:flex">
          <div className="flex h-14 shrink-0 items-center justify-between px-4">
            <span className="font-display text-2xl font-semibold leading-none">Zamil</span>
            <button
              type="button"
              onClick={props.onToggleCollapsed}
              aria-label={t(lang, "hideSidebar")}
              className="flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
              <Icon name="sidebar" className="h-5 w-5" />
            </button>
          </div>
          <SidebarBody {...props} onAfterNavigate={() => {}} />
        </aside>
      )}

      {/* Mobile drawer */}
      <div className={`fixed inset-0 z-50 lg:hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
        <div onClick={onClose} className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`} />
        <aside
          role="dialog"
          aria-label={t(lang, "menu")}
          className={`absolute inset-y-0 start-0 flex w-[300px] max-w-[85vw] flex-col bg-white shadow-xl transition-transform duration-200 dark:bg-black ${
            open ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"
          }`}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-black/10 px-4 dark:border-white/10">
            <span className="font-display text-2xl font-semibold leading-none">Zamil</span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t(lang, "close")}
              className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
            >
              <Icon name="close" className="h-5 w-5" />
            </button>
          </div>
          <SidebarBody {...props} onAfterNavigate={onClose} />
        </aside>
      </div>
    </>
  );
}
