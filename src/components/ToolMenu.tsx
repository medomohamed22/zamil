"use client";

import { useEffect, useRef, useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";

/** A capability the user picked from the "+" menu; sent with the message. */
export type ToolHint = "image" | "search" | "file" | "study" | "video" | "code" | "deep" | "research" | "agent";

export const TOOL_HINTS: { id: ToolHint; icon: IconName; key: "hintImage" | "hintSearch" | "hintFile" | "hintStudy" | "hintVideo" | "hintCode" | "hintDeep" | "hintResearch" | "hintAgent" }[] = [
  { id: "image", icon: "sparkle", key: "hintImage" },
  { id: "search", icon: "globe", key: "hintSearch" },
  { id: "file", icon: "file", key: "hintFile" },
  { id: "deep", icon: "brain", key: "hintDeep" },
  { id: "research", icon: "search", key: "hintResearch" },
  { id: "agent", icon: "list", key: "hintAgent" },
];

export function hintLabel(lang: UILang, hint: ToolHint): string {
  const h = TOOL_HINTS.find((x) => x.id === hint);
  return h ? t(lang, h.key) : hint;
}

/** The composer's "+" button: attach files/photos, or pick a capability. */
export function ToolMenu({
  lang,
  disabled,
  onAttach,
  onCamera,
  onLocation,
  onPick,
}: {
  lang: UILang;
  disabled?: boolean;
  onAttach: () => void;
  onCamera: () => void;
  onLocation: () => void;
  onPick: (hint: ToolHint) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  const item = (icon: IconName, label: string, fn: () => void) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      onClick={() => {
        fn();
        setOpen(false);
      }}
      className="flex min-h-10 w-full items-center gap-2.5 px-3 text-[13px] transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
    >
      <Icon name={icon} className="h-4 w-4 shrink-0" />
      <span dir="auto">{label}</span>
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-label={t(lang, "toolsMenu")}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
      >
        <Icon name="plus" className={`h-5 w-5 transition ${open ? "rotate-45" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute bottom-12 start-0 z-30 w-52 overflow-hidden rounded-2xl border border-black/10 bg-white py-1 shadow-xl dark:border-white/15 dark:bg-neutral-900">
          {item("paperclip", t(lang, "attachFile"), onAttach)}
          {item("camera", t(lang, "takePhoto"), onCamera)}
          {item("globe", t(lang, "shareLocation"), onLocation)}
          <div className="my-1 border-t border-black/10 dark:border-white/10" />
          {TOOL_HINTS.map((h) => item(h.icon, t(lang, h.key), () => onPick(h.id)))}
        </div>
      )}
    </div>
  );
}
