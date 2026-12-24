"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { desktop, setOpenFolders, type DesktopFolder } from "@/lib/client/desktop";
import { toast } from "@/lib/client/toast";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

/** Zamil for Windows: the folders open for Zamil, above the message box. */
export function FolderBar({ lang }: { lang: UILang }) {
  const inApp = useSyncExternalStore(() => () => {}, () => desktop() !== null, () => false);
  const [folders, setFolders] = useState<DesktopFolder[]>([]);
  const show = (f: DesktopFolder[]) => {
    setFolders(f);
    setOpenFolders(f);
  };
  useEffect(() => {
    const d = desktop();
    if (!d) return;
    void d.lang(lang);
    void d.folders().then((r) => show(r.folders));
  }, [lang, inApp]);
  if (!inApp) return null;
  const d = desktop();
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      {folders.map((f) => (
        <span key={f.path} className="flex items-center gap-1 rounded-full border border-black/15 ps-3 text-xs font-semibold dark:border-white/20">
          <button type="button" title={f.path} onClick={() => void d?.show(f.path)} className="flex min-h-9 items-center gap-2">
            <Icon name="folder" className="h-4 w-4" />
            <bdi className="max-w-[180px] truncate">{f.name}</bdi>
          </button>
          <button type="button" aria-label={`${t(lang, "folderClose")}: ${f.name}`} title={t(lang, "folderClose")} onClick={() => void d?.close(f.path).then((r) => show(r.folders))} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10">
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      {folders.length < 5 && (
        <button
          type="button"
          onClick={() =>
            void d?.choose().then((r) => {
              show(r.folders);
              if (r.error) toast(t(lang, "folderBad"));
            })
          }
          className="flex min-h-9 items-center gap-2 rounded-full border border-dashed border-black/25 px-3 text-xs font-semibold hover:bg-black/5 dark:border-white/30 dark:hover:bg-white/10"
        >
          <Icon name="plus" className="h-4 w-4" />
          {folders.length ? "" : t(lang, "folderOpen")}
          {folders.length > 0 && <span className="sr-only">{t(lang, "folderOpen")}</span>}
        </button>
      )}
    </div>
  );
}
