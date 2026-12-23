"use client";

import { useCallback, useEffect, useState } from "react";
import { copyText } from "@/lib/client/chatUtils";
import { saveFromApp } from "@/lib/client/download";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { fieldsOf, SPACE_TEXT, toCsv, totals, type SpaceRow, type SpaceSummary, type SpaceTab, type StudyCard } from "@/lib/spaceText";
import { Icon } from "./icons";

export async function spaceApi<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/space", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "failed");
  return d;
}

const card = "rounded-2xl border border-black/10 p-4 dark:border-white/15";
const btn = "min-h-10 rounded-full border border-black/15 px-4 text-[13px] font-semibold disabled:opacity-40 dark:border-white/20";
const dark = "border-transparent bg-black text-white dark:bg-white dark:text-black";
const muted = "text-[13px] leading-6 text-neutral-500 dark:text-neutral-400";

/** What the user keeps with Zamil: records, study cards, published pages. `target` opens one of them. */
export function SpaceView({ lang, target }: { lang: UILang; target?: { tab: SpaceTab; id?: string } }) {
  const s = SPACE_TEXT[lang];
  const [tab, setTab] = useState<SpaceTab>(target?.tab ?? "records");
  const [data, setData] = useState<SpaceSummary | null>(null);
  const [error, setError] = useState(false);
  const [list, setList] = useState<string | null>(target?.tab === "records" ? (target.id ?? null) : null);
  const [study, setStudy] = useState<{ id: string; all: boolean } | null>(target?.tab === "cards" && target.id ? { id: target.id, all: false } : null);
  const [sure, setSure] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await spaceApi<SpaceSummary>({ do: "summary" }));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    // First load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const run = async (body: Record<string, unknown>) => {
    try {
      await spaceApi(body);
      setSure("");
      await load();
    } catch {
      setError(true);
    }
  };

  if (list !== null) return <RecordsTable lang={lang} list={list} onBack={() => { setList(null); void load(); }} />;
  if (study) return <Review lang={lang} deck={study.id} all={study.all} onBack={() => { setStudy(null); void load(); }} />;

  const empty = (title: string, hint: string) => (
    <div className="py-14 text-center">
      <p className="text-base font-semibold">{title}</p>
      <p className={`mx-auto mt-1.5 max-w-sm ${muted}`}>{hint}</p>
    </div>
  );
  const confirm = (key: string, text: string, body: Record<string, unknown>) =>
    sure === key && (
      <div role="alertdialog" aria-label={text} className="mt-3 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
        <p className="text-sm">{text}</p>
        <div className="mt-2 flex gap-2">
          <button type="button" className={`${btn} border-transparent bg-red-600 text-white`} onClick={() => void run(body)}>{s.del}</button>
          <button type="button" className={btn} onClick={() => setSure("")}>{s.cancel}</button>
        </div>
      </div>
    );

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div role="tablist" className="flex gap-1 rounded-full bg-neutral-100 p-1 dark:bg-neutral-900">
        {(["records", "cards", "pages"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setSure(""); }} className={`min-h-10 flex-1 rounded-full text-sm font-semibold ${tab === k ? "bg-white shadow-sm dark:bg-black" : "text-neutral-500 dark:text-neutral-400"}`}>
            {s.tabs[k]}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{s.err}</p>}
      {!data && !error && <p className="py-14 text-center text-sm text-neutral-500">…</p>}

      {data && tab === "records" && (data.lists.length === 0 ? empty(s.noRecords, s.recordsHint) : (
        <ul className="mt-4 space-y-2.5">
          {data.lists.map((l) => (
            <li key={l.name}>
              <button type="button" onClick={() => setList(l.name)} className={`${card} flex w-full items-center gap-3 text-start transition hover:bg-neutral-50 dark:hover:bg-neutral-900`}>
                <Icon name="list" className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold"><bdi>{l.name}</bdi></span>
                  <span className={`block ${muted}`}>{s.entries.replace("{n}", String(l.n)).replace("{d}", l.last)}</span>
                </span>
                <Icon name="chevron-right" className="h-4 w-4 shrink-0 text-neutral-400 rtl:-scale-x-100" />
              </button>
            </li>
          ))}
        </ul>
      ))}

      {data && tab === "cards" && (data.decks.length === 0 ? empty(s.noCards, s.cardsHint) : (
        <ul className="mt-4 space-y-2.5">
          {data.decks.map((d) => (
            <li key={d.id} className={card}>
              <p className="text-[15px] font-semibold"><bdi>{d.name}</bdi></p>
              <p className={muted}>{s.cards.replace("{n}", String(d.cards))} · {d.due ? s.due.replace("{n}", String(d.due)) : s.none}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={`${btn} ${d.due ? dark : ""}`} onClick={() => setStudy({ id: d.id, all: d.due === 0 })}>{d.due ? s.review : s.again}</button>
                <button type="button" className={btn} onClick={() => setSure(d.id)}>{s.del}</button>
              </div>
              {confirm(d.id, s.deckSure, { do: "deck_delete", id: d.id })}
            </li>
          ))}
        </ul>
      ))}

      {data && tab === "pages" && (data.pages.length === 0 ? empty(s.noPages, s.pagesHint) : (
        <ul className="mt-4 space-y-2.5">
          {data.pages.map((p) => {
            const url = `${data.site}/p/${p.id}`;
            return (
              <li key={p.id} className={card}>
                <p className="text-[15px] font-semibold"><bdi>{p.title}</bdi></p>
                <p className={p.hidden ? "text-[13px] leading-6 text-red-600 dark:text-red-400" : muted}>{p.hidden ? s.hidden : s.views.replace("{n}", String(p.views))}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={`${btn} ${dark}`} onClick={() => void copyText(url).then((ok) => ok && setCopied(p.id))}>{copied === p.id ? s.copied : s.copy}</button>
                  <a href={url} target="_blank" rel="noreferrer" className={`${btn} inline-flex items-center`}>{s.open}</a>
                  <button type="button" className={btn} onClick={() => setSure(p.id)}>{s.del}</button>
                </div>
                {confirm(p.id, s.pageSure, { do: "page_delete", id: p.id })}
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}

function BackBar({ lang, title, onBack }: { lang: UILang; title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onBack} aria-label={SPACE_TEXT[lang].back} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900">
        <Icon name="chevron-left" className="h-5 w-5 rtl:-scale-x-100" />
      </button>
      <h2 className="min-w-0 flex-1 truncate text-lg font-bold"><bdi>{title}</bdi></h2>
    </div>
  );
}

function RecordsTable({ lang, list, onBack }: { lang: UILang; list: string; onBack: () => void }) {
  const s = SPACE_TEXT[lang];
  const [rows, setRows] = useState<SpaceRow[] | null>(null);
  const [error, setError] = useState(false);
  const [sure, setSure] = useState(false);
  const [shown, setShown] = useState(60);
  useEffect(() => {
    let alive = true;
    spaceApi<SpaceRow[]>({ do: "rec_rows", list }).then((r) => alive && setRows(r), () => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [list]);
  const fields = fieldsOf(rows ?? []);
  const sums = totals(rows ?? [], fields, new Date().toLocaleDateString("en-CA").slice(0, 7));
  const n = (x: number) => x.toLocaleString("en-US");
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <BackBar lang={lang} title={list} onBack={onBack} />
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{s.err}</p>}
      {!rows && !error && <p className="py-14 text-center text-sm text-neutral-500">…</p>}
      {sums.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2.5">
          {sums.slice(0, 2).flatMap((x) => [
            <div key={`${x.field}m`} className={card}>
              <dt className={muted}><bdi>{x.field}</bdi> · {s.month}</dt>
              <dd className="mt-0.5 text-xl font-bold tabular-nums">{n(x.month)}</dd>
            </div>,
            <div key={`${x.field}a`} className={card}>
              <dt className={muted}><bdi>{x.field}</bdi> · {s.all}</dt>
              <dd className="mt-0.5 text-xl font-bold tabular-nums">{n(x.all)}</dd>
            </div>,
          ])}
        </dl>
      )}
      {rows && rows.length > 0 && (
        <>
          <ul className="mt-4 divide-y divide-black/10 rounded-2xl border border-black/10 dark:divide-white/10 dark:border-white/15">
            {rows.slice(0, shown).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium [overflow-wrap:anywhere]"><bdi>{fields.filter((f) => r.data[f] !== undefined).map((f) => (typeof r.data[f] === "number" ? n(r.data[f] as number) : r.data[f])).join(" · ")}</bdi></span>
                  <span className={`block ${muted}`}>{r.at}</span>
                </span>
                <button
                  type="button"
                  aria-label={`${s.del}: ${Object.values(r.data).join(" ")}`}
                  onClick={() => {
                    setRows(rows.filter((x) => x.id !== r.id));
                    void spaceApi({ do: "rec_delete", ids: [r.id] }).catch(() => {
                      setRows(rows);
                      setError(true);
                    });
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900"
                >
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          {rows.length > shown && <button type="button" className={`${btn} mt-3 w-full`} onClick={() => setShown(shown + 200)}>+{rows.length - shown}</button>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => void saveFromApp({ name: `${list}.csv`, blob: async () => new Blob([toCsv(rows, fields, s.date)], { type: "text/csv" }), lang, kind: "file" })}>{s.export}</button>
            <button type="button" className={btn} onClick={() => setSure(true)}>{s.drop}</button>
          </div>
          {sure && (
            <div role="alertdialog" aria-label={s.dropSure} className="mt-3 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
              <p className="text-sm">{s.dropSure}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className={`${btn} border-transparent bg-red-600 text-white`} onClick={() => void spaceApi({ do: "rec_drop", list }).then(onBack, () => setError(true))}>{s.del}</button>
                <button type="button" className={btn} onClick={() => setSure(false)}>{s.cancel}</button>
              </div>
            </div>
          )}
        </>
      )}
      {rows?.length === 0 && <p className="py-14 text-center text-sm font-semibold">{s.noRecords}</p>}
    </div>
  );
}

function Review({ lang, deck, all, onBack }: { lang: UILang; deck: string; all: boolean; onBack: () => void }) {
  const s = SPACE_TEXT[lang];
  const [queue, setQueue] = useState<StudyCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    spaceApi<StudyCard[]>({ do: "cards", id: deck, all }).then(
      (r) => {
        if (!alive) return;
        setQueue(r);
        setTotal(r.length);
        setName(r[0]?.deck ?? "");
      },
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, [deck, all]);
  const c = queue?.[0];
  const grade = (g: 0 | 1 | 2) => {
    if (!c || !queue) return;
    void spaceApi({ do: "review", id: c.id, grade: g }).catch(() => setError(true));
    // A forgotten card comes round again before the end.
    setQueue(g === 0 ? [...queue.slice(1), c] : queue.slice(1));
    setOpen(false);
  };
  const left = queue?.length ?? 0;
  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-4 pb-8">
      <BackBar lang={lang} title={name} onBack={onBack} />
      {total > 0 && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={total - left}>
          <div className="h-full rounded-full bg-black transition-[width] dark:bg-white" style={{ width: `${((total - left) / total) * 100}%` }} />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{s.err}</p>}
      {!queue && !error && <p className="py-14 text-center text-sm text-neutral-500">…</p>}
      {c && (
        <>
          <div className="mt-4 flex min-h-[260px] flex-1 flex-col items-center justify-center gap-5 rounded-3xl border border-black/10 p-6 text-center dark:border-white/15" aria-live="polite">
            <p dir="auto" className="text-xl font-bold leading-9 [overflow-wrap:anywhere]">{c.q}</p>
            {open && <p dir="auto" className="w-full border-t border-black/10 pt-5 text-lg leading-9 [overflow-wrap:anywhere] dark:border-white/15">{c.a}</p>}
          </div>
          <div className="mt-4">
            {open ? (
              <div className="grid grid-cols-3 gap-2">
                {([[0, s.forgot], [1, s.hard], [2, s.knew]] as const).map(([g, label]) => (
                  <button key={g} type="button" onClick={() => grade(g)} className={`min-h-14 rounded-2xl border text-sm font-bold ${g === 2 ? dark : "border-black/15 dark:border-white/20"}`}>{label}</button>
                ))}
              </div>
            ) : (
              <button type="button" onClick={() => setOpen(true)} className={`min-h-14 w-full rounded-2xl border text-base font-bold ${dark}`}>{s.show}</button>
            )}
          </div>
        </>
      )}
      {queue && !c && (
        <div className="py-20 text-center">
          <p className="text-xl font-bold">{total ? s.done : s.none}</p>
          <p className={`mt-2 ${muted}`}>{s.doneHint}</p>
          <button type="button" onClick={onBack} className={`${btn} mt-5`}>{s.back}</button>
        </div>
      )}
    </div>
  );
}
