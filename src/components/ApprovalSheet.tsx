"use client";

import { useState } from "react";
import type { PendingApproval } from "@/lib/agent/types";
import { textDir, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const L = {
  en: {
    title: "Approve this action?",
    approve: "Approve",
    reject: "Reject",
    working: "Working…",
    always: "Approve, and don't ask for this one again",
    siteNote: "These details are sent only if you approve, to",
    note: "Nothing is sent or changed unless you approve.",
  },
  ar: {
    title: "توافق على العملية دي؟",
    approve: "موافقة",
    reject: "رفض",
    working: "جاري التنفيذ…",
    always: "موافقة، ولا تسألني عن هذه مرة أخرى",
    siteNote: "لا تُرسل هذه التفاصيل إلا بموافقتك، إلى",
    note: "مفيش حاجة بتتبعت أو بتتغير إلا لو وافقت.",
  },
} as const;

const AR_LABELS: Record<string, string> = {
  To: "إلى",
  Cc: "نسخة",
  Bcc: "نسخة مخفية",
  Subject: "الموضوع",
  Message: "الرسالة",
  Text: "النص",
  Title: "العنوان",
  Details: "التفاصيل",
  Starts: "يبدأ",
  Ends: "ينتهي",
  Attendees: "الحضور",
  File: "الملف",
  Name: "الاسم",
  Channel: "القناة",
};

/**
 * Bottom sheet for a connected-app action (send an email, add an event,
 * delete a file…). The action runs on the server only after Approve.
 */
export function ApprovalSheet({
  lang,
  approval,
  onDecide,
}: {
  lang: UILang;
  approval: PendingApproval;
  /** always: from now on this action needs no question (connected sites only). */
  onDecide: (approve: boolean, always?: boolean) => Promise<void>;
}) {
  const s = L[lang];
  const [busy, setBusy] = useState<"approve" | "always" | "reject" | null>(null);
  const decide = async (approve: boolean, always = false) => {
    setBusy(!approve ? "reject" : always ? "always" : "approve");
    try {
      await onDecide(approve, always);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div
        role="dialog"
        aria-modal="false"
        aria-label={s.title}
        className="animate-zamil-sheet pointer-events-auto w-full max-w-md rounded-3xl border border-black/10 bg-white p-4 shadow-2xl dark:border-white/15 dark:bg-neutral-950"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-black/10 dark:bg-white/15" aria-hidden="true" />
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
            <Icon name="check" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">{s.title}</p>
            {approval.actions.length > 0 && (
              <p dir="ltr" className="mt-0.5 truncate text-start text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                {approval.actions.join(" · ")}
              </p>
            )}
          </div>
        </div>
        {approval.details.length > 0 && (
          <dl className="mt-3 max-h-56 space-y-2 overflow-y-auto rounded-2xl bg-neutral-50 p-3 text-sm dark:bg-neutral-900">
            {approval.details.map((d, i) => (
              <div key={i}>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{lang === "ar" ? (AR_LABELS[d.label] ?? d.label) : d.label}</dt>
                <dd dir={textDir(d.value, lang)} className="whitespace-pre-wrap break-words leading-relaxed">
                  {d.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400">{approval.site ? s.siteNote : s.note} {approval.site && <bdi dir="ltr">{approval.site.host}</bdi>}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void decide(false)}
            className="min-h-11 rounded-full border border-black/15 text-sm font-semibold transition hover:bg-neutral-100 disabled:opacity-40 dark:border-white/20 dark:hover:bg-neutral-900"
          >
            {busy === "reject" ? "…" : s.reject}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void decide(true)}
            className="min-h-11 rounded-full bg-black text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-40 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {busy === "approve" ? s.working : s.approve}
          </button>
          {approval.site && (
            <button type="button" disabled={busy !== null} onClick={() => void decide(true, true)} className="col-span-2 min-h-11 rounded-full border border-black/15 text-sm font-semibold disabled:opacity-40 dark:border-white/20">
              {busy === "always" ? s.working : s.always}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
