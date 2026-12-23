"use client";

import { piAuthHeader } from "@/lib/client/pi";
import { useRef, useState } from "react";
import type { ChatConversation } from "@/lib/agents";
import type { MemoryItem } from "@/lib/agent/types";
import type { Project } from "@/lib/client/projects";
import { sizeText } from "@/lib/client/chatUtils";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Text kept per file and per project. Long files work: each question sends their relevant parts. */
const MAX_FILE_CHARS = 200_000;
const MAX_PROJECT_CHARS = 400_000;
const newId = (prefix = "") => `${prefix}${Math.random().toString(36).slice(2, 10)}`;

/** Projects: shared instructions + reference files for a group of chats. */
export function ProjectsView({
  lang,
  projects,
  chats,
  onChange,
  onDelete,
  onNewChat,
  onOpenChat,
  memories = [],
  onDeleteMemory,
}: {
  lang: UILang;
  projects: Project[];
  chats: ChatConversation[];
  onChange: (p: Project) => void;
  onDelete: (id: string) => void;
  onNewChat: (projectId: string) => void;
  onOpenChat: (id: string) => void;
  /** All memories; this view shows the open project's. */
  memories?: MemoryItem[];
  onDeleteMemory?: (id: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(projects[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const open = projects.find((p) => p.id === openId) ?? null;

  function create() {
    const p: Project = {
      id: newId("prj_"),
      name: t(lang, "newProjectName"),
      instructions: "",
      files: [],
      createdAt: Date.now(),
    };
    onChange(p);
    setOpenId(p.id);
  }

  async function addFiles(list: FileList | null) {
    if (!list || !open) return;
    setBusy(true);
    setError("");
    const added: Project["files"] = [];
    for (const f of [...list].slice(0, 10)) {
      if (f.size > MAX_FILE_BYTES) {
        setError(t(lang, "projectFileTooBig"));
        continue;
      }
      try {
        let text = "";
        if (f.type.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(f.name)) text = await f.text();
        else {
          const form = new FormData();
          form.append("file", f);
          const res = await fetch("/api/files/extract", { method: "POST", body: form, headers: piAuthHeader() });
          const data = (await res.json()) as { text?: string };
          text = data.text ?? "";
        }
        if (text.trim()) added.push({ id: newId(), name: f.name, size: f.size, text: text.slice(0, MAX_FILE_CHARS) });
        else setError(t(lang, "fileNotRead"));
      } catch {
        setError(t(lang, "fileNotRead"));
      }
    }
    // Keep the project under its total size (oldest files stay; new ones that don't fit are skipped).
    let room = MAX_PROJECT_CHARS - open.files.reduce((n, f) => n + f.text.length, 0);
    const fitting = added.filter((f) => (room -= f.text.length) >= 0);
    if (fitting.length < added.length) setError(t(lang, "projectFull"));
    if (fitting.length) onChange({ ...open, files: [...open.files, ...fitting] });
    setBusy(false);
  }

  const projectMemories = open ? memories.filter((m) => m.projectId === open.id) : [];
  const used = open ? open.instructions.length + open.files.reduce((n, f) => n + f.text.length, 0) : 0;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10 md:flex-row">
      <aside className="md:w-64 md:shrink-0">
        <div className="flex items-center justify-between">
          <h1 className="text-sm font-semibold text-neutral-500 max-md:sr-only dark:text-neutral-400">{t(lang, "projects")}</h1>
          <button
            type="button"
            onClick={create}
            className="flex min-h-9 items-center gap-1.5 rounded-full bg-black px-3.5 text-xs font-semibold text-white dark:bg-white dark:text-black"
          >
            <Icon name="plus" className="h-4 w-4" />
            {t(lang, "newProject")}
          </button>
        </div>
        {projects.length === 0 ? (
          <p className="mt-6 text-sm text-neutral-500">{t(lang, "projectsEmpty")}</p>
        ) : (
          <ul className="mt-4 space-y-1">
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(p.id)}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-medium transition ${
                    p.id === openId ? "bg-neutral-100 dark:bg-neutral-900" : "hover:bg-neutral-50 dark:hover:bg-neutral-950"
                  }`}
                >
                  <Icon name="folder" className="h-4 w-4 shrink-0" />
                  <span dir="auto" className="truncate">{p.name}</span>
                  <span className="ms-auto text-[11px] text-neutral-400">{chats.filter((c) => c.projectId === p.id).length}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      {open && (
        <section className="min-w-0 flex-1 space-y-5">
          <input
            value={open.name}
            onChange={(e) => onChange({ ...open, name: e.target.value.slice(0, 80) })}
            aria-label={t(lang, "projectName")}
            dir="auto"
            className="w-full rounded-xl border border-black/10 bg-transparent px-3 py-2.5 text-lg font-bold outline-none focus:border-black/30 dark:border-white/15"
          />
          <div>
            <label htmlFor="prj-instr" className="text-sm font-semibold">{t(lang, "projectInstructions")}</label>
            <p className="text-xs text-neutral-500">{t(lang, "projectInstructionsHint")}</p>
            <textarea
              id="prj-instr"
              value={open.instructions}
              onChange={(e) => onChange({ ...open, instructions: e.target.value.slice(0, 8000) })}
              rows={5}
              dir="auto"
              className="mt-2 w-full resize-y rounded-xl border border-black/10 bg-transparent px-3 py-2.5 text-sm outline-none focus:border-black/30 dark:border-white/15"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{t(lang, "projectFiles")}</p>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="flex min-h-9 items-center gap-1.5 rounded-full border border-black/15 px-3 text-xs font-semibold disabled:opacity-40 dark:border-white/20"
              >
                <Icon name="paperclip" className="h-4 w-4" />
                {busy ? t(lang, "fileReading") : t(lang, "addFiles")}
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.json,.html"
                className="hidden"
                onChange={(e) => {
                  void addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            <p className="text-xs text-neutral-500">
              {t(lang, "projectFilesHint")} · {Math.round((used / MAX_PROJECT_CHARS) * 100)}%
            </p>
            {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
            <ul className="mt-2 space-y-1.5">
              {open.files.map((f) => (
                <li key={f.id} className="flex items-center gap-2 rounded-xl border border-black/10 px-3 py-2 dark:border-white/10">
                  <Icon name="file" className="h-4 w-4 shrink-0" />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-sm">{f.name}</span>
                  <span className="text-[11px] text-neutral-500">{sizeText(f.size)}</span>
                  <button
                    type="button"
                    onClick={() => onChange({ ...open, files: open.files.filter((x) => x.id !== f.id) })}
                    aria-label={t(lang, "removeAttachment")}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Icon name="brain" className="h-4 w-4" />
              {t(lang, "projectMemory")}
            </p>
            <p className="text-xs text-neutral-500">{t(lang, "projectMemoryNote")}</p>
            {projectMemories.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-400">{t(lang, "projectMemoryEmpty")}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {projectMemories.map((m) => (
                  <li key={m.id} className="flex items-start gap-2 rounded-xl border border-black/10 px-3 py-2 dark:border-white/10">
                    <span dir="auto" className="min-w-0 flex-1 text-sm leading-relaxed">
                      {m.text}
                    </span>
                    {onDeleteMemory && (
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label={t(lang, "memoryDelete")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900"
                      >
                        <Icon name="trash" className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{t(lang, "projectChats")}</p>
              <button
                type="button"
                onClick={() => onNewChat(open.id)}
                className="flex min-h-9 items-center gap-1.5 rounded-full bg-black px-3.5 text-xs font-semibold text-white dark:bg-white dark:text-black"
              >
                <Icon name="plus" className="h-4 w-4" />
                {t(lang, "newChatInProject")}
              </button>
            </div>
            <ul className="mt-2 space-y-1">
              {chats
                .filter((c) => c.projectId === open.id && c.messages.length > 0)
                .map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onOpenChat(c.id)}
                      dir="auto"
                      className="w-full truncate rounded-xl px-3 py-2.5 text-start text-sm hover:bg-neutral-50 dark:hover:bg-neutral-950"
                    >
                      {c.title}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t(lang, "deleteProjectConfirm"))) {
                onDelete(open.id);
                setOpenId(null);
              }
            }}
            className="text-xs font-semibold text-red-600"
          >
            {t(lang, "deleteProject")}
          </button>
        </section>
      )}
    </div>
  );
}
