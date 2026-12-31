"use client";

import { useCallback, useEffect, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import { toolLabel } from "@/lib/client/toolLabels";
import type { UILang } from "@/lib/i18n";

interface Task {
  id?: string;
  prompt: string;
  tool?: string[];
  noTool?: boolean;
  include?: string[];
  exclude?: string[];
}
interface Dislike { id: string; reason: string; comment: string | null; question: string | null; answer: string | null; tools: string[]; created_at: string }
interface Fail { reason: string; tools: string[]; n: number; users: number; last: string }
interface Lesson { id: string; quality_id: string | null; report: { asked?: string; wrong?: string; cause?: string; fix?: string; needs_code?: boolean }; lesson: string; status: "proposed" | "active" | "off"; created_at: string }
interface Data { lessons?: Lesson[];  dislikes: Dislike[]; fails: Fail[]; reasons: Record<string, number>; cases: Task[]; tools: string[] }

const L = {
  en: {
    title: "Learn from mistakes", none: "No disliked or failed replies yet.", toCase: "Make a test", done: "Handled", noText: "The person didn't attach the message.",
    message: "Message", reply: "Reply", fails: "Failed replies (14 days, no content)", cases: "Tests made from mistakes", users: "people", drafting: "Preparing…",
    prompt: "Request (remove anything personal)", tool: "Must use one of", noTool: "Must answer without tools", include: "Must contain one of (comma between)", exclude: "Must not contain", save: "Save the test", cancel: "Cancel", remove: "Delete",
    error: "That didn't work. Try again.", bad: "Add a request and at least one check.", note: "Saved tests run with “Measure the models”.",
    reasons: { wrong: "Wrong information", not_done: "Didn't do it", style: "Style", file: "File or picture", slow: "Slow", other: "Other", empty_reply: "Empty reply", tool_errors: "Tools kept failing", rate_limited: "Provider was busy", upstream_error: "Provider error", bad_request: "Request refused", too_large: "Too long", invalid_key: "Key refused", model_not_found: "Model not found" } as Record<string, string>,
  },
  ar: {
    title: "التعلم من الأخطاء", none: "لسه مفيش ردود معجبتش حد أو فشلت.", toCase: "حوّلها لاختبار", done: "تم التعامل", noText: "المستخدم ما أرفقش الرسالة.",
    message: "الرسالة", reply: "الرد", fails: "ردود فشلت (14 يوم، بدون محتوى)", cases: "اختبارات من أخطاء حقيقية", users: "أشخاص", drafting: "بيتجهّز…",
    prompt: "الطلب (امسح أي حاجة شخصية)", tool: "لازم يستخدم واحدة من", noTool: "لازم يرد بدون أدوات", include: "لازم يحتوي على واحدة من (فاصلة بينهم)", exclude: "ممنوع يحتوي على", save: "احفظ الاختبار", cancel: "إلغاء", remove: "حذف",
    error: "محصلش. جرّب تاني.", bad: "اكتب الطلب وشرط واحد على الأقل.", note: "الاختبارات المحفوظة بتشتغل مع «قياس النماذج».",
    reasons: { wrong: "معلومة غلط", not_done: "ما نفّذش الطلب", style: "الأسلوب", file: "ملف أو صورة", slow: "بطيء", other: "حاجة تانية", empty_reply: "رد فاضي", tool_errors: "أدوات فشلت كذا مرة", rate_limited: "المزود مشغول", upstream_error: "خطأ من المزود", bad_request: "الطلب اترفض", too_large: "طويل جدًا", invalid_key: "المفتاح مرفوض", model_not_found: "النموذج غير موجود" } as Record<string, string>,
  },
} as const;

const split = (s: string) => s.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);

const R = {
  en: { title: "What Zamil can learn", hint: "Every dislike is looked into by itself. A lesson becomes part of Zamil's instructions for everyone only after you approve it.", asked: "Wanted", wrong: "Got", cause: "Why", fix: "What to change", code: "Needs a change in the tools: send this report to your developer.", rule: "The lesson (you can edit it)", on: "Approve", off: "Stop using it", again: "Use it again", del: "Delete", active: "In use", proposed: "Waiting for you", stopped: "Stopped" },
  ar: { title: "ما يمكن أن يتعلمه زميل", hint: "كل تقييم سلبي يُحلَّل وحده. لا يصبح الدرس جزءًا من تعليمات زميل لكل المستخدمين إلا بعد موافقتك.", asked: "المطلوب", wrong: "ما حصل عليه", cause: "السبب", fix: "ما يجب تغييره", code: "يحتاج تعديلًا في الأدوات نفسها: أرسل هذا التقرير للمطوّر.", rule: "الدرس (يمكنك تعديله)", on: "اعتمد", off: "أوقفه", again: "أعد استخدامه", del: "حذف", active: "مستخدم الآن", proposed: "ينتظر موافقتك", stopped: "موقوف" },
} as const;

/** Reports made from dislikes, and the owner's word on each lesson. */
function Lessons({ lang, list, busy, onSet, onDelete }: { lang: UILang; list: Lesson[]; busy: boolean; onSet: (id: string, status: Lesson["status"], lesson: string) => void; onDelete: (id: string) => void }) {
  const r = R[lang === "ar" ? "ar" : "en"];
  const [text, setText] = useState<Record<string, string>>({});
  if (!list.length) return null;
  const btn = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
  return (
    <div className="mt-4">
      <h3 className="text-xs font-bold">{r.title}</h3>
      <p className="mt-1 text-xs leading-5 text-neutral-500">{r.hint}</p>
      <ul className="mt-2 space-y-3">
        {[...list].sort((a, b) => Number(b.status === "proposed") - Number(a.status === "proposed")).map((l) => (
          <li key={l.id} className="rounded-xl border border-black/10 p-3 text-sm dark:border-white/10">
            <p className="text-xs font-bold">{l.status === "active" ? `✓ ${r.active}` : l.status === "off" ? r.stopped : r.proposed} <span className="font-normal text-neutral-500">{new Date(l.created_at).toLocaleDateString("en-GB")}</span></p>
            {(["asked", "wrong", "cause", "fix"] as const).map((k) => l.report[k] && <p key={k} dir="auto" className="mt-1 text-start leading-6"><b>{r[k]}:</b> {l.report[k]}</p>)}
            {l.report.needs_code && <p className="mt-2 rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{r.code}</p>}
            {l.lesson && (
              <label className="mt-2 block text-xs font-semibold">{r.rule}
                <textarea dir="auto" rows={2} maxLength={400} value={text[l.id] ?? l.lesson} onChange={(e) => setText({ ...text, [l.id]: e.target.value })} className="mt-1 w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-sm font-normal dark:border-white/20" />
              </label>
            )}
            <div className="mt-2 flex gap-2">
              {l.lesson && (l.status !== "active" || (text[l.id] ?? l.lesson) !== l.lesson) && <button type="button" disabled={busy} onClick={() => onSet(l.id, "active", text[l.id] ?? l.lesson)} className={`${btn} !border-transparent bg-black text-white dark:bg-white dark:text-black`}>{l.status === "off" ? r.again : r.on}</button>}
              {l.status === "active" && <button type="button" disabled={busy} onClick={() => onSet(l.id, "off", l.lesson)} className={btn}>{r.off}</button>}
              <button type="button" disabled={busy} onClick={() => onDelete(l.id)} className={btn}>{r.del}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Disliked and failed replies, and turning them into tests that every later change must pass. */
export function AdminQuality({ lang }: { lang: UILang }) {
  const s = L[lang === "ar" ? "ar" : "en"];
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ from: string; prompt: string; tool: string[]; noTool: boolean; include: string; exclude: string } | null>(null);

  const call = useCallback(async <T,>(body: Record<string, unknown>): Promise<T> => {
    const res = await fetch("/api/admin/quality", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(d.error ?? "failed");
    return d;
  }, []);
  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error && e.message === "bad_case" ? s.bad : s.error);
    } finally {
      setBusy("");
    }
  };
  useEffect(() => {
    let alive = true;
    call<Data>({ action: "list" }).then((d) => alive && setData(d), () => undefined);
    return () => {
      alive = false;
    };
  }, [call]);
  if (!data) return null;

  const names = (list: string[]) => list.map((x) => toolLabel(x, lang).label).join("، ");
  const reason = (r: string) => s.reasons[r] ?? r;
  const draft = (d: Dislike) =>
    act(d.id, async () => {
      const { task } = await call<{ task: Task }>({ action: "draft", reason: reason(d.reason), comment: d.comment ?? "", question: d.question, answer: d.answer });
      setForm({ from: d.id, prompt: task.prompt, tool: task.tool ?? [], noTool: Boolean(task.noTool), include: (task.include ?? []).join("، "), exclude: (task.exclude ?? []).join("، ") });
    });
  const btn = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
  const field = "mt-1 w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-base dark:border-white/20";
  const nothing = !data.lessons?.length && !data.dislikes.length && !data.fails.length && !data.cases.length;
  return (
    <section className="mt-3 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
      <h2 className="text-sm font-bold">{s.title}</h2>
      {nothing && <p className="mt-2 text-sm text-neutral-500">{s.none}</p>}
      {Object.keys(data.reasons).length > 0 && (
        <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">{Object.entries(data.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${reason(k)}: ${n}`).join(" · ")}</p>
      )}
      <Lessons
        lang={lang}
        list={data.lessons ?? []}
        busy={Boolean(busy)}
        onSet={(id, status, lesson) => void act("lesson", async () => setData(await call<Data>({ action: "lesson", id, status, lesson })))}
        onDelete={(id) => void act("lesson", async () => setData(await call<Data>({ action: "lesson_delete", id })))}
      />
      <ul className="mt-3 space-y-3">
        {data.dislikes.map((d) => (
          <li key={d.id} className="rounded-xl border border-black/10 p-3 text-sm dark:border-white/10">
            <p className="font-semibold">{reason(d.reason)} <span className="text-xs font-normal text-neutral-500">{new Date(d.created_at).toLocaleDateString("en-GB")}{d.tools.length ? ` · ${names(d.tools)}` : ""}</span></p>
            {d.comment && <p dir="auto" className="mt-1 text-start">{d.comment}</p>}
            {d.question ? (
              <details className="mt-1.5">
                <summary dir="auto" className="cursor-pointer text-start text-neutral-700 dark:text-neutral-300"><b>{s.message}:</b> {d.question.slice(0, 160)}</summary>
                {d.question.length > 160 && <p dir="auto" className="mt-2 whitespace-pre-wrap text-start">{d.question}</p>}
                <p dir="auto" className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-neutral-100 p-2 text-start text-xs leading-5 dark:bg-neutral-900"><b>{s.reply}:</b> {d.answer}</p>
              </details>
            ) : (
              <p className="mt-1 text-xs text-neutral-500">{s.noText}</p>
            )}
            <div className="mt-2 flex gap-2">
              {d.question && <button type="button" disabled={Boolean(busy)} className={`${btn} !border-transparent bg-black text-white dark:bg-white dark:text-black`} onClick={() => void draft(d)}>{busy === d.id ? s.drafting : s.toCase}</button>}
              <button type="button" disabled={Boolean(busy)} className={btn} onClick={() => void act("done", async () => setData(await call<Data>({ action: "done", id: d.id })))}>{s.done}</button>
            </div>
            {form?.from === d.id && (
              <form
                className="mt-3 space-y-3 border-t border-black/10 pt-3 dark:border-white/10"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act("save", async () => {
                    setData(await call<Data>({ action: "save_case", id: d.id, task: { prompt: form.prompt, tool: form.tool, noTool: form.noTool, include: split(form.include), exclude: split(form.exclude) } }));
                    setForm(null);
                  });
                }}
              >
                <label className="block text-xs font-semibold">{s.prompt}<textarea dir="auto" rows={3} className={field} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} /></label>
                <fieldset>
                  <legend className="text-xs font-semibold">{s.tool}</legend>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {data.tools.map((x) => {
                      const on = form.tool.includes(x);
                      return (
                        <button key={x} type="button" aria-pressed={on} dir="ltr" onClick={() => setForm({ ...form, noTool: false, tool: on ? form.tool.filter((y) => y !== x) : [...form.tool, x] })} className={`min-h-8 rounded-full border px-2.5 text-xs ${on ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-black/15 dark:border-white/20"}`}>
                          {x}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" className="h-4 w-4 accent-black dark:accent-white" checked={form.noTool} onChange={(e) => setForm({ ...form, noTool: e.target.checked, tool: e.target.checked ? [] : form.tool })} />{s.noTool}</label>
                <label className="block text-xs font-semibold">{s.include}<input dir="auto" className={field} value={form.include} onChange={(e) => setForm({ ...form, include: e.target.value })} /></label>
                <label className="block text-xs font-semibold">{s.exclude}<input dir="auto" className={field} value={form.exclude} onChange={(e) => setForm({ ...form, exclude: e.target.value })} /></label>
                <div className="flex gap-2">
                  <button type="submit" disabled={Boolean(busy)} className={`${btn} !border-transparent bg-black text-white dark:bg-white dark:text-black`}>{s.save}</button>
                  <button type="button" className={btn} onClick={() => setForm(null)}>{s.cancel}</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {data.fails.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-bold text-neutral-500">{s.fails}</h3>
          <ul className="mt-1.5 divide-y divide-black/5 text-sm dark:divide-white/10">
            {data.fails.map((f) => (
              <li key={`${f.reason}${f.tools.join()}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">{reason(f.reason)}{f.tools.length > 0 && <span className="text-xs text-neutral-500"> · {names(f.tools)}</span>}<span className="block text-xs text-neutral-500"><bdi>×{f.n}</bdi> · {f.users} {s.users}</span></span>
                <button type="button" disabled={Boolean(busy)} className={btn} onClick={() => void act("fail", async () => setData(await call<Data>({ action: "done_fail", reason: f.reason, tools: f.tools })))}>{s.done}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.cases.length > 0 && (
        <>
          <h3 className="mt-4 text-xs font-bold text-neutral-500">{s.cases} ({data.cases.length})</h3>
          <p className="text-xs text-neutral-500">{s.note}</p>
          <ul className="mt-1.5 divide-y divide-black/5 text-sm dark:divide-white/10">
            {data.cases.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0"><span dir="auto" className="block text-start">{c.prompt}</span><span dir="auto" className="block text-start text-xs text-neutral-500">{[c.tool?.length ? `→ ${c.tool.join(", ")}` : "", c.noTool ? s.noTool : "", c.include?.length ? `✓ ${c.include.join("، ")}` : "", c.exclude?.length ? `✕ ${c.exclude.join("، ")}` : ""].filter(Boolean).join(" · ")}</span></span>
                <button type="button" disabled={Boolean(busy)} className={btn} onClick={() => void act("del", async () => setData(await call<Data>({ action: "delete_case", id: c.id })))}>{s.remove}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
