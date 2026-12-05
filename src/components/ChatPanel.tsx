"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentDef, AgentTask, ChatMessage, ChecklistStep } from "@/lib/agents";
import { Icon } from "./icons";

function StepIcon({ status }: { status: ChecklistStep["status"] }) {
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

function Checklist({ steps }: { steps: ChecklistStep[] }) {
  return (
    <div className="mt-3 rounded-xl border border-black/10 bg-white p-3 sm:p-4">
      <p className="mb-3 text-sm font-semibold">Progress Checklist</p>
      <ul className="space-y-3">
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
  );
}

function DraftCard({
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
    <div className="mt-3 rounded-xl border border-black/10 bg-white p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Drafted reply</p>
        {approved && (
          <span className="rounded-full bg-black px-2.5 py-1 text-[11px] font-semibold text-white">Approved</span>
        )}
      </div>
      <p className="mt-2 text-sm font-bold">Subject: {draft.subject}</p>
      {editing ? (
        <div className="mt-2">
          <label htmlFor={`draft-${message.id}`} className="sr-only">
            Edit draft
          </label>
          <textarea
            id={`draft-${message.id}`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={9}
            className="w-full rounded-lg border border-black/20 bg-white p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-black"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => {
                onSave(body);
                setEditing(false);
              }}
              className="min-h-11 rounded-lg bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              Save draft
            </button>
            <button
              type="button"
              onClick={() => {
                setBody(draft.body);
                setEditing(false);
              }}
              className="min-h-11 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-neutral-800">{draft.body}</p>
      )}
      {!editing && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onApprove}
            disabled={approved}
            className="min-h-12 flex-1 rounded-xl bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-default disabled:opacity-60"
          >
            {approved ? "Approved" : "Approve"}
          </button>
          <button
            type="button"
            onClick={() => setEditing(true)}
            disabled={approved}
            className="min-h-12 flex-1 rounded-xl border-2 border-black bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100 disabled:cursor-default disabled:opacity-50"
          >
            Edit Draft
          </button>
        </div>
      )}
    </div>
  );
}

interface ChatPanelProps {
  agent: AgentDef;
  messages: ChatMessage[];
  tasks: AgentTask[];
  sending: boolean;
  onSend: (text: string) => void;
  onApproveDraft: (messageId: string) => void;
  onSaveDraft: (messageId: string, body: string) => void;
  onNewTask: () => void;
}

export function ChatPanel({
  agent,
  messages,
  tasks,
  sending,
  onSend,
  onApproveDraft,
  onSaveDraft,
  onNewTask,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const taskById = new Map(tasks.map((t) => [t.id, t]));

  function submit() {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    onSend(text);
  }

  return (
    <section
      aria-label={`Chat with ${agent.name}`}
      className="flex h-full min-h-0 flex-col rounded-2xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
    >
      <header className="flex items-start justify-between gap-3 border-b border-black/10 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold leading-tight sm:text-xl">Chat with {agent.name}</h2>
          <p className="mt-0.5 text-xs text-neutral-500 sm:text-sm">
            Online · Working on tasks · {agent.role}
          </p>
        </div>
        <button
          type="button"
          onClick={onNewTask}
          className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 text-sm font-semibold transition hover:bg-neutral-100"
        >
          <Icon name="plus" className="h-4 w-4" />
          <span className="hidden sm:inline">New Task</span>
          <span className="sm:hidden">New</span>
        </button>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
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
          <ul className="space-y-4">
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
              return (
                <li key={msg.id} className="animate-zamil-rise">
                  <div className="rounded-2xl rounded-tl-md bg-neutral-100 px-4 py-3 sm:px-5 sm:py-4">
                    <p className="text-xs font-semibold text-neutral-500">
                      {agent.name} · {agent.role}
                    </p>
                    {msg.text && <p className="mt-1.5 text-sm leading-relaxed">{msg.text}</p>}
                    {steps && steps.length > 0 && <Checklist steps={steps} />}
                    {msg.draft && (
                      <DraftCard
                        message={msg}
                        onApprove={() => onApproveDraft(msg.id)}
                        onSave={(body) => onSaveDraft(msg.id, body)}
                      />
                    )}
                    {task && (
                      <p className="mt-3 text-xs italic text-neutral-500">
                        {task.status === "completed"
                          ? "Task complete — ready for your review."
                          : `Working on it — ${task.progress}% done. I'll notify you once it's ready for review.`}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
            {sending && (
              <li className="animate-zamil-rise">
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-md bg-neutral-100 px-4 py-3">
                  <span className="flex h-5 w-5 items-center justify-center">
                    <svg viewBox="0 0 24 24" className="animate-zamil-spin h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="9" strokeDasharray="4 5" strokeLinecap="round" />
                    </svg>
                  </span>
                  <p className="text-sm text-neutral-500">{agent.name} is working…</p>
                </div>
              </li>
            )}
          </ul>
        )}
      </div>

      <footer className="border-t border-black/10 px-4 py-3 sm:px-5">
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
