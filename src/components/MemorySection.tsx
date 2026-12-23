"use client";

import { useState } from "react";
import { isOver } from "@/lib/agent/memoryItem";
import { MEMORY_KINDS, type MemoryItem } from "@/lib/agent/types";
import { TIDY_MIN, type TidyReport } from "@/lib/client/memory";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const L = {
  en: {
    knows: "What Zamil knows about you",
    tidied: "Tidied {d}",
    did: "{m} joined, {r} removed",
    nothing: "everything was already in order",
    now: "Tidy up now",
    busy: "Tidying…",
    undo: "Undo",
    none: "Nothing to tidy right now.",
    since: "since {d}",
    until: "until {d}",
    ended: "ended {d}",
    before: "Before",
    weekly: "Once a week Zamil joins duplicates and removes what no longer matters. What you asked it to remember is never removed.",
  },
  ar: {
    knows: "ما يعرفه زميل عنك",
    tidied: "آخر ترتيب {d}",
    did: "دُمج {m}، وحُذف {r}",
    nothing: "كل شيء كان مرتبًا",
    now: "رتّب الآن",
    busy: "جارٍ الترتيب…",
    undo: "تراجع",
    none: "لا يوجد ما يحتاج ترتيبًا الآن.",
    since: "منذ {d}",
    until: "حتى {d}",
    ended: "انتهى {d}",
    before: "قبل ذلك",
    weekly: "مرة كل أسبوع يدمج زميل المكرر ويحذف ما لم يعد مهمًا. ما طلبت منه تذكّره لا يُحذف أبدًا.",
  },
} as const;

/** Settings → Memory: what is remembered, since when, what it replaced, and the weekly tidy-up. */
export function MemorySection({
  lang,
  memoryOn,
  onToggleMemory,
  memories,
  onDeleteMemory,
  tidy,
  onTidy,
  onUndoTidy,
}: {
  lang: UILang;
  memoryOn: boolean;
  onToggleMemory: () => void;
  memories: MemoryItem[];
  onDeleteMemory: (id: string) => void;
  tidy?: TidyReport | null;
  /** Resolves false when there was nothing to do. */
  onTidy?: () => Promise<boolean>;
  onUndoTidy?: () => void;
}) {
  const s = L[lang];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Memories about the user (project memories live in each project).
  const about = memories.filter((m) => !m.projectId);
  const grouped: Record<string, MemoryItem[]> = {};
  for (const m of about) (grouped[m.kind ?? "other"] ??= []).push(m);
  const loc = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const month = (ms: number) => new Date(ms).toLocaleDateString(loc, { month: "short", year: "numeric" });
  const day = (ms: number) => new Date(ms).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });
  const dates = (m: MemoryItem) =>
    [m.at ? s.since.replace("{d}", month(m.at)) : "", m.until ? (isOver(m) ? s.ended : s.until).replace("{d}", day(m.until)) : ""].filter(Boolean).join(" · ");

  return (
    <section aria-label={t(lang, "memorySection")} className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <Icon name="brain" className="h-4 w-4" />
            {t(lang, "memorySection")}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "memoryNote")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={memoryOn}
          aria-label={t(lang, "memorySection")}
          onClick={onToggleMemory}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${memoryOn ? "bg-black dark:bg-white" : "bg-neutral-300 dark:bg-neutral-700"}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all dark:bg-black ${memoryOn ? "start-[22px]" : "start-0.5"}`} />
        </button>
      </div>

      {memoryOn && onTidy && (about.length >= TIDY_MIN || tidy) && (
        <div className="mt-4 rounded-xl bg-neutral-100 p-3.5 dark:bg-neutral-900">
          {tidy?.summary && (
            <>
              <p className="text-xs font-bold">{s.knows}</p>
              <p dir="auto" className="mt-1 text-sm leading-6">{tidy.summary}</p>
            </>
          )}
          <p className={`text-xs leading-5 text-neutral-500 dark:text-neutral-400 ${tidy?.summary ? "mt-2" : ""}`}>
            {tidy
              ? `${s.tidied.replace("{d}", day(tidy.at))}: ${tidy.merged || tidy.removed ? s.did.replace("{m}", String(tidy.merged)).replace("{r}", String(tidy.removed)) : s.nothing}`
              : s.weekly}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setNote("");
                void onTidy()
                  .then((did) => setNote(did ? "" : s.none))
                  .finally(() => setBusy(false));
              }}
              className="min-h-9 rounded-full bg-black px-4 text-xs font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black"
            >
              {busy ? s.busy : s.now}
            </button>
            {tidy?.before && onUndoTidy && (
              <button type="button" onClick={onUndoTidy} className="min-h-9 rounded-full border border-black/15 px-4 text-xs font-semibold dark:border-white/20">
                {s.undo}
              </button>
            )}
            {note && <span role="status" className="text-xs text-neutral-500">{note}</span>}
          </div>
        </div>
      )}

      {about.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">{t(lang, "memoryEmpty")}</p>
      ) : (
        <div className="mt-3 space-y-3">
          {MEMORY_KINDS.filter((k) => grouped[k]?.length).map((k) => (
            <div key={k}>
              <p className="mb-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400">{t(lang, `memKind_${k}` as Parameters<typeof t>[1])}</p>
              <ul className="divide-y divide-black/10 rounded-xl border border-black/10 dark:divide-white/10 dark:border-white/10">
                {grouped[k].map((m) => (
                  <li key={m.id} className={`flex items-start justify-between gap-3 px-3 py-2.5 ${isOver(m) ? "opacity-60" : ""}`}>
                    <span className="min-w-0 text-sm leading-relaxed" dir="auto">
                      {m.text}{" "}
                      {m.source === "auto" && (
                        <span className="ms-2 rounded-full bg-neutral-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">{t(lang, "memoryAuto")}</span>
                      )}
                      {dates(m) && <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">{dates(m)}</span>}
                      {m.was?.map((w, i) => (
                        <span key={i} className="block text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                          {s.before}: {w.text} ({s.until.replace("{d}", month(w.until))})
                        </span>
                      ))}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label={t(lang, "memoryDelete")}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {about.some((m) => m.source === "auto") && (
            <button
              type="button"
              onClick={() => about.filter((m) => m.source === "auto").forEach((m) => onDeleteMemory(m.id))}
              className="text-xs font-semibold text-neutral-500 underline underline-offset-2 hover:text-black dark:text-neutral-400 dark:hover:text-white"
            >
              {t(lang, "memoryClearAuto")}
            </button>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">{t(lang, "memoryProjectsNote")}</p>
    </section>
  );
}
