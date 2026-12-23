"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ASSISTANT_ICONS, templates, type AssistantRow } from "@/lib/assistants";
import { piAuthHeader } from "@/lib/client/pi";
import { ReadError, readFileText } from "@/lib/client/readFile";
import type { UILang } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";

interface FileRow {
  id: string;
  name: string;
  info: string;
  chars: number;
  created_at: string;
}
interface Studio {
  assistants: AssistantRow[];
  files: FileRow[];
  skills: { name: string; description: string }[];
  limits: { tasks: boolean; assistants: number; files: number; fileChars: number };
}
type Draft = Omit<AssistantRow, "id"> & { id?: string };

const L = {
  en: {
    tabs: ["Assistants", "File library"],
    mine: "Your assistants",
    ready: "Ready to use",
    make: "Make your own",
    idea: "Describe it: “a nutrition coach for athletes”…",
    build: "Create",
    building: "Creating…",
    blank: "Start from blank",
    chat: "Chat",
    edit: "Edit",
    del: "Delete",
    add: "Add",
    save: "Save",
    cancel: "Cancel",
    name: "Name",
    desc: "What it does",
    instr: "How it works",
    starters: "Suggested questions (one per line)",
    skills: "Its skills",
    files: "Its files",
    filesHint: "Nothing chosen = it can look in all your files.",
    noSkills: "You have no saved skills yet.",
    noFiles: "Your library is empty.",
    upload: "Add files",
    libHint: "Upload once, ask from any chat: “what does my lease say about renewal?”. Only the text is kept.",
    empty: "No files yet",
    reading: "Reading",
    pages: "{n} characters",
    used: "{a} of {b} files · {p}% of the space",
    paid: "Assistants and the file library are part of the paid passes.",
    plans: "See plans",
    limit: "Your plan is full. Delete something or get a bigger plan.",
    space: "Not enough space left for this file.",
    full: "The library is full right now. Please try later.",
    big: "This file is too large.",
    bad: "Couldn't read this file.",
    err: "Couldn't connect. Please try again.",
    icon: "Icon",
  },
  ar: {
    tabs: ["المساعدون", "مكتبة الملفات"],
    mine: "مساعدوك",
    ready: "جاهزون للاستخدام",
    make: "اعمل مساعدك",
    idea: "اوصفه: «مدرب تغذية للرياضيين»…",
    build: "إنشاء",
    building: "جارٍ الإنشاء…",
    blank: "ابدأ من الصفر",
    chat: "محادثة",
    edit: "تعديل",
    del: "حذف",
    add: "إضافة",
    save: "حفظ",
    cancel: "إلغاء",
    name: "الاسم",
    desc: "ماذا يفعل",
    instr: "كيف يعمل",
    starters: "أسئلة مقترحة (سؤال في كل سطر)",
    skills: "مهاراته",
    files: "ملفاته",
    filesHint: "إذا لم تختر شيئًا فسيبحث في كل ملفاتك.",
    noSkills: "لا توجد مهارات محفوظة بعد.",
    noFiles: "مكتبتك فارغة.",
    upload: "إضافة ملفات",
    libHint: "ارفع الملف مرة واسأل عنه من أي محادثة: «عقد الشقة بيقول ايه عن التجديد؟». نحفظ النص فقط.",
    empty: "لا توجد ملفات بعد",
    reading: "جارٍ قراءة",
    pages: "{n} حرف",
    used: "{a} من {b} ملفات · {p}% من المساحة",
    paid: "المساعدون ومكتبة الملفات متاحان في الباقات المدفوعة.",
    plans: "عرض الباقات",
    limit: "امتلأت حدود باقتك. احذف شيئًا أو اختر باقة أكبر.",
    space: "المساحة المتبقية لا تكفي هذا الملف.",
    full: "المكتبة ممتلئة الآن. حاول لاحقًا.",
    big: "هذا الملف كبير جدًا.",
    bad: "تعذّرت قراءة هذا الملف.",
    err: "تعذّر الاتصال. حاول مرة أخرى.",
    icon: "الأيقونة",
  },
} as const;

const card = "rounded-2xl border border-black/10 p-3.5 dark:border-white/15";
const small = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
const dark = "border-transparent bg-black text-white dark:bg-white dark:text-black";
const field = "mt-1 w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-sm font-normal outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/40";

async function api<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/studio", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d?.error ?? "failed");
  return d;
}

/** Specialised assistants, and the files the user keeps with Zamil. */
export function AssistantsView({ lang, onChat, onPlans, onDeleted }: { lang: UILang; onChat: (a: AssistantRow, starter?: string) => void; onPlans: () => void; onDeleted?: (id: string) => void }) {
  const s = L[lang];
  const [tab, setTab] = useState(0);
  const [data, setData] = useState<Studio | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [idea, setIdea] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const say = useCallback((code: string) => setError(code === "limit" ? s.limit : code === "space" ? s.space : code === "server_full" ? s.full : code === "paid_only" ? s.paid : s.err), [s]);
  const load = useCallback(async () => {
    try {
      setData(await api<Studio>({ action: "list" }));
    } catch {
      setError(s.err);
    }
  }, [s]);
  useEffect(() => {
    // First load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof Error ? e.message : "");
    } finally {
      setBusy("");
    }
  };
  const put = async (d: Draft): Promise<AssistantRow | null> => {
    const r = await api<{ ok: boolean; id: string; error?: string }>({ action: "put_assistant", ...d });
    if (!r.ok) {
      say(r.error ?? "");
      return null;
    }
    await load();
    return { ...d, id: r.id };
  };

  const upload = (files: FileList | null) =>
    act("upload", async () => {
      for (const f of [...(files ?? [])].slice(0, 10)) {
        setBusy(`${s.reading} ${f.name}`);
        try {
          const { text, info } = await readFileText(f, (p) => setBusy(`${s.reading} ${f.name} ${p}`));
          const r = await api<{ ok: boolean; error?: string }>({ action: "add_file", name: f.name, info: info ?? "", text });
          if (!r.ok) {
            say(r.error ?? "");
            break;
          }
        } catch (e) {
          setError(e instanceof ReadError ? `${f.name}: ${e.code === "too_large" ? s.big : s.bad}` : s.err);
        }
      }
      await load();
    });

  if (draft && data) {
    const toggle = (k: "skills" | "file_ids", v: string) => setDraft({ ...draft, [k]: draft[k].includes(v) ? draft[k].filter((x) => x !== v) : [...draft[k], v] });
    const checks = (k: "skills" | "file_ids", rows: { id: string; name: string }[], none: string) =>
      rows.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {rows.map((r) => (
            <button key={r.id} type="button" aria-pressed={draft[k].includes(r.id)} onClick={() => toggle(k, r.id)} className={`flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${draft[k].includes(r.id) ? dark : "border-black/15 dark:border-white/20"}`}>
              {draft[k].includes(r.id) && <Icon name="check" className="h-3.5 w-3.5 shrink-0" />}
              <span dir="auto" className="truncate">{r.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-xs text-neutral-500">{none}</p>
      );
    return (
      <form
        className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-10"
        onSubmit={(e) => {
          e.preventDefault();
          void act("save", async () => {
            if (await put({ ...draft, starters: draft.starters.map((x) => x.trim()).filter(Boolean) })) setDraft(null);
          });
        }}
      >
        <div role="radiogroup" aria-label={s.icon} className="flex flex-wrap gap-1.5">
          {ASSISTANT_ICONS.map((i) => (
            <button key={i} type="button" role="radio" aria-checked={draft.icon === i} aria-label={i} onClick={() => setDraft({ ...draft, icon: i })} className={`flex h-10 w-10 items-center justify-center rounded-full border ${draft.icon === i ? dark : "border-black/10 dark:border-white/15"}`}>
              <Icon name={i} className="h-4 w-4" />
            </button>
          ))}
        </div>
        <label className="block text-xs font-semibold">
          {s.name}
          <input required maxLength={60} dir="auto" className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="block text-xs font-semibold">
          {s.desc}
          <input maxLength={240} dir="auto" className={field} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <label className="block text-xs font-semibold">
          {s.instr}
          <textarea required rows={9} maxLength={6000} dir="auto" className={`${field} leading-6`} value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} />
        </label>
        <div>
          <p className="text-xs font-semibold">{s.files}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{s.filesHint}</p>
          {checks("file_ids", data.files, s.noFiles)}
        </div>
        <div>
          <p className="text-xs font-semibold">{s.skills}</p>
          {checks("skills", data.skills.map((x) => ({ id: x.name, name: x.name })), s.noSkills)}
        </div>
        <label className="block text-xs font-semibold">
          {s.starters}
          <textarea rows={3} dir="auto" className={`${field} leading-6`} value={draft.starters.join("\n")} onChange={(e) => setDraft({ ...draft, starters: e.target.value.split("\n").slice(0, 4) })} />
        </label>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy !== ""} className={`${small} min-h-10 px-6 ${dark}`}>{s.save}</button>
          <button type="button" className={`${small} min-h-10 px-6`} onClick={() => { setDraft(null); setError(""); }}>{s.cancel}</button>
        </div>
      </form>
    );
  }

  const badge = (icon: string) => (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
      <Icon name={((ASSISTANT_ICONS as readonly string[]).includes(icon) ? icon : "sparkle") as IconName} className="h-5 w-5" />
    </span>
  );
  const have = new Set(data?.assistants.map((a) => a.name));
  const paid = data?.limits.tasks ?? false;
  const chars = data?.files.reduce((n, f) => n + f.chars, 0) ?? 0;
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div role="tablist" className="flex gap-1 rounded-full bg-neutral-100 p-1 dark:bg-neutral-900">
        {s.tabs.map((name, i) => (
          <button key={name} type="button" role="tab" aria-selected={tab === i} onClick={() => setTab(i)} className={`min-h-9 flex-1 rounded-full text-sm font-semibold ${tab === i ? "bg-white shadow-sm dark:bg-black" : "text-neutral-500 dark:text-neutral-400"}`}>
            {name}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {data && !paid && (
        <div className={`${card} mt-4 flex items-center gap-3 text-sm`}>
          <span className="flex-1">{s.paid}</span>
          <button type="button" onClick={onPlans} className={small}>{s.plans}</button>
        </div>
      )}
      {!data && !error && <p className="py-14 text-center text-sm text-neutral-500">…</p>}

      {data && tab === 0 && (
        <>
          {paid && (
            <form
              className={`${card} mt-4`}
              onSubmit={(e) => {
                e.preventDefault();
                if (!idea.trim()) return;
                void act("draft", async () => {
                  const d = await api<Draft>({ action: "draft_assistant", idea });
                  setDraft({ ...d, skills: [], file_ids: [] });
                  setIdea("");
                });
              }}
            >
              <label className="text-sm font-bold">
                {s.make}
                <textarea rows={2} maxLength={1000} dir={idea ? "auto" : lang === "ar" ? "rtl" : "ltr"} placeholder={s.idea} className={`${field} leading-6`} value={idea} onChange={(e) => setIdea(e.target.value)} />
              </label>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button type="submit" disabled={busy !== "" || !idea.trim()} className={`${small} ${dark}`}>{busy === "draft" ? s.building : s.build}</button>
                <button type="button" className={small} onClick={() => setDraft({ name: "", icon: "sparkle", description: "", instructions: "", skills: [], file_ids: [], starters: [] })}>{s.blank}</button>
              </div>
            </form>
          )}
          {data.assistants.length > 0 && (
            <>
              <h2 className="mb-2 mt-5 text-sm font-bold">{s.mine}</h2>
              <ul className="space-y-2">
                {data.assistants.map((a) => (
                  <li key={a.id} className={card}>
                    <div className="flex items-center gap-3">
                      {badge(a.icon)}
                      <span className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate text-sm font-semibold">{a.name}</span>
                        <span dir="auto" className="block text-xs leading-5 text-neutral-500 dark:text-neutral-400">{a.description}</span>
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={`${small} ${dark}`} onClick={() => onChat(a)}>{s.chat}</button>
                      <button type="button" className={small} onClick={() => setDraft(a)}>{s.edit}</button>
                      <button type="button" disabled={busy === a.id} className={small} onClick={() => void act(a.id, async () => { await api({ action: "delete_assistant", id: a.id }); onDeleted?.(a.id); await load(); })}>{s.del}</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {paid && templates(lang).some((x) => !have.has(x.name)) && (
            <>
              <h2 className="mb-2 mt-5 text-sm font-bold">{s.ready}</h2>
              <ul className="space-y-2">
                {templates(lang).filter((x) => !have.has(x.name)).map((x) => (
                  <li key={x.name} className={`${card} flex items-center gap-3`}>
                    {badge(x.icon)}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{x.name}</span>
                      <span className="block text-xs leading-5 text-neutral-500 dark:text-neutral-400">{x.description}</span>
                    </span>
                    <button type="button" disabled={busy !== ""} className={small} onClick={() => void act(x.name, async () => void (await put({ ...x, skills: [], file_ids: [] })))}>{s.add}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {data && tab === 1 && (
        <>
          <p className="mt-4 text-sm leading-6 text-neutral-600 dark:text-neutral-400">{s.libHint}</p>
          {paid && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" disabled={busy !== ""} onClick={() => fileRef.current?.click()} className={`${small} ${dark} flex max-w-full items-center gap-1.5`}>
                <Icon name="plus" className="h-4 w-4 shrink-0" />
                <span dir="auto" className="truncate">{busy && busy.startsWith(s.reading) ? busy : s.upload}</span>
              </button>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {s.used.replace("{a}", String(data.files.length)).replace("{b}", String(data.limits.files)).replace("{p}", String(Math.round((chars / Math.max(1, data.limits.fileChars)) * 100)))}
              </span>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.json,.html"
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  void upload(files).finally(() => {
                    if (fileRef.current) fileRef.current.value = "";
                  });
                }}
              />
            </div>
          )}
          {data.files.length === 0 ? (
            <p className="py-14 text-center text-sm font-semibold">{s.empty}</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {data.files.map((f) => (
                <li key={f.id} className={`${card} flex items-center gap-3`}>
                  <Icon name="file" className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-semibold">{f.name}</span>
                    <span className="block text-xs text-neutral-500 dark:text-neutral-400">{f.info || s.pages.replace("{n}", f.chars.toLocaleString("en-US"))}</span>
                  </span>
                  <button type="button" disabled={busy === f.id} aria-label={`${s.del}: ${f.name}`} onClick={() => void act(f.id, async () => { await api({ action: "delete_file", id: f.id }); await load(); })} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900">
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
