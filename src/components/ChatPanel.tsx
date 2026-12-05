"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentDef, AgentTask, ChatMessage, ChecklistStep } from "@/lib/agents";
import { Icon } from "./icons";

export function StepIcon({ status }: { status: ChecklistStep["status"] }) {
  if (status === "completed") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-black text-white">
        <Icon name="check" className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "in-progress") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        <svg viewBox="0 0 24 24" className="animate-zamil-spin h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" strokeDasharray="4 5" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return <span className="h-5 w-5 shrink-0 rounded-[4px] border-2 border-black/25 bg-white" />;
}

/** Progress checklist, shown only while its task is actually running. Collapsed by default. */
function ProgressToggle({
  steps,
  progress,
  taskTitle,
}: {
  steps: ChecklistStep[];
  progress: number;
  taskTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const done = steps.filter((s) => s.status === "completed").length;
  return (
    <div className="mt-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-black/15 bg-white px-3 py-1.5 text-xs font-semibold transition hover:bg-neutral-100"
      >
        <Icon
          name="chevron-right"
          className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`}
        />
        Progress — {progress}%
        <span className="font-normal text-neutral-500">
          · {done} of {steps.length} steps
        </span>
      </button>
      {open && (
        <div className="mt-2 rounded-xl border border-black/10 bg-white p-3">
          {taskTitle && <p className="mb-2 text-xs font-semibold text-neutral-500">{taskTitle}</p>}
          <ul className="space-y-2.5">
            {steps.map((step) => (
              <li key={step.id} className="flex items-start gap-3">
                <StepIcon status={step.status} />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-snug">{step.label}</p>
                  {step.detail && <p className="mt-0.5 text-xs text-neutral-500">{step.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function DraftInline({
  message,
  onApprove,
  onSave,
}: {
  message: ChatMessage;
  onApprove: () => void;
  onSave: (body: string) => void;
}) {
  const draft = message.draft;
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(draft?.body ?? "");
  if (!draft) return null;
  const approved = draft.status === "approved";

  return (
    <div className="mt-2.5 border-t border-black/10 pt-2.5">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Draft</p>
        {approved && (
          <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold text-white">
            Approved
          </span>
        )}
      </div>
      <p className="mt-1.5 text-sm font-bold">Subject: {draft.subject}</p>
      {editing ? (
        <div className="mt-2">
          <label htmlFor={`draft-${message.id}`} className="sr-only">
            Edit draft
          </label>
          <textarea
            id={`draft-${message.id}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={7}
            className="w-full rounded-lg border border-black/20 bg-white p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-black"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onSave(body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              Save draft
            </button>
            <button
              type="button"
              onClick={() => {
                setBody(draft.body);
                setEditing(false);
              }}
              className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{draft.body}</p>
      )}
      {!editing && !approved && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onApprove}
            className="min-h-10 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
          >
            Approve
          </button>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-10 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
          >
            Edit
          </button>
        </div>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <span className="flex items-end gap-1" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="animate-zamil-typing-dot h-1.5 w-1.5 rounded-full bg-black"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}

interface ChatPanelProps {
  agent: AgentDef;
  messages: ChatMessage[];
  tasks: AgentTask[];
  sending: boolean;
  activityOpen: boolean;
  aiKey: string;
  aiModel: string;
  onToggleActivity: () => void;
  onSend: (text: string, ai?: { apiKey?: string; model?: string }) => void;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
  onNewTask: () => void;
}

export function ChatPanel({
  agent,
  messages,
  tasks,
  sending,
  activityOpen,
  aiKey,
  aiModel,
  onToggleActivity,
  onSend,
  onApproveDraft,
  onSaveDraft,
  onNewTask,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);

  // A new agent starts at the bottom of its history.
  useEffect(() => {
    nearBottomRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [agent.id]);

  // Auto-scroll only when the user is already near the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  const taskById = new Map(tasks.map((t) => [t.id, t]));

  function submit() {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined });
  }

  function sendChip(text: string) {
    if (sending) return;
    onSend(text, { apiKey: aiKey || undefined, model: aiModel || undefined });
  }

  return (
    <section
      aria-label={`Chat with ${agent.name}`}
      className="flex h-full min-h-0 flex-col rounded-2xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
    >
      <header className="flex items-start justify-between gap-3 border-b border-black/10 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold leading-tight sm:text-xl">Chat with {agent.name}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-neutral-500 sm:text-sm">
            <span className="h-2 w-2 shrink-0 rounded-full bg-black" aria-hidden="true" />
            Online · {agent.role}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleActivity}
            aria-pressed={activityOpen}
            aria-label={activityOpen ? "Hide live activity" : "Show live activity"}
            className="hidden min-h-10 items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 text-sm font-semibold transition hover:bg-neutral-100 lg:flex"
          >
            <Icon
              name="chevron-right"
              className={`h-4 w-4 transition-transform ${activityOpen ? "" : "rotate-180"}`}
            />
            <span className="hidden xl:inline">Activity</span>
          </button>
          <button
            type="button"
            onClick={onNewTask}
            className="flex min-h-10 items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 text-sm font-semibold transition hover:bg-neutral-100"
          >
            <Icon name="plus" className="h-4 w-4" />
            <span className="hidden sm:inline">New Task</span>
            <span className="sm:hidden">New</span>
          </button>
        </div>
      </header>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-100">
              <Icon name="bot" className="h-7 w-7" />
            </span>
            <p className="mt-4 text-base font-bold">Hi, I&apos;m {agent.name}.</p>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-neutral-500">
              {agent.description} Tell me what to work on and I&apos;ll get started.
            </p>
          </div>
        ) : (
          <ul className="mx-auto w-full max-w-3xl space-y-4">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <li key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-black px-4 py-3 text-sm leading-relaxed text-white sm:max-w-[75%]">
                      {msg.text}
                    </div>
                  </li>
                );
              }
              const task = msg.taskId ? taskById.get(msg.taskId) : undefined;
              const steps = task?.steps ?? msg.checklist;
              const running =
                task !== undefined
                  ? task.status === "in-progress"
                  : (steps ?? []).some((s) => s.status === "in-progress");
              const progress =
                task?.progress ??
                (steps && steps.length > 0
                  ? Math.round(
                      (steps.filter((s) => s.status === "completed").length / steps.length) * 100,
                    )
                  : 0);
              return (
                <li key={msg.id} className="animate-zamil-rise flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/15 bg-white">
                    <Icon name="bot" className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3 sm:max-w-[80%] sm:px-4">
                    <p className="text-xs font-semibold text-neutral-500">
                      {agent.name} · {agent.role}
                    </p>
                    {msg.text && <p className="mt-1 text-sm leading-relaxed">{msg.text}</p>}
                    {running && steps && steps.length > 0 && (
                      <ProgressToggle steps={steps} progress={progress} taskTitle={task?.title} />
                    )}
                    {msg.draft && (
                      <DraftInline
                        message={msg}
                        onApprove={() => onApproveDraft(msg.id)}
                        onSave={(body) => onSaveDraft(msg.id, body)}
                      />
                    )}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 border-t border-black/10 pt-2.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                          Sources
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {msg.sources.map((source) => (
                            <li key={source.url}>
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noreferrer"
                                className="break-all text-sm font-medium underline decoration-black/30 underline-offset-2 transition hover:decoration-black"
                              >
                                {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {task && task.status === "completed" && (
                      <p className="mt-2.5 text-xs italic text-neutral-500">
                        Task complete — ready for your review.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
            {sending && (
              <li className="animate-zamil-rise flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/15 bg-white">
                  <Icon name="bot" className="h-4.5 w-4.5" />
                </span>
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-black/10 bg-neutral-100 px-4 py-3">
                  <p className="text-sm text-neutral-500">{agent.name} is typing</p>
                  <TypingDots />
                </div>
              </li>
            )}
          </ul>
        )}
      </div>

      <footer className="shrink-0 border-t border-black/10 px-4 pb-3 pt-2.5 sm:px-5">
        {agent.suggestions.length > 0 && (
          <div className="mb-2.5 flex gap-2 overflow-x-auto pb-0.5" aria-label="Quick suggestions">
            {agent.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => sendChip(suggestion)}
                disabled={sending}
                className="shrink-0 rounded-full border border-black/15 bg-white px-3 py-1.5 text-xs font-medium transition hover:bg-neutral-100 disabled:cursor-default disabled:opacity-50"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Message {agent.name}
          </label>
          <input
            id="chat-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            placeholder={`Message ${agent.name}…`}
            autoComplete="off"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-transparent bg-neutral-100 px-4 text-sm outline-none transition placeholder:text-neutral-500 focus:border-black/20 focus:bg-white focus:ring-2 focus:ring-black"
          />
          <button
            type="button"
            onClick={submit}
            disabled={sending || input.trim() === ""}
            aria-label="Send message"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black text-white transition hover:bg-neutral-800 disabled:cursor-default disabled:opacity-40"
          >
            <Icon name="send" className="h-5 w-5" />
          </button>
        </div>
      </footer>
    </section>
  );
}
