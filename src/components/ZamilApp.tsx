"use client";

import { useEffect, useRef, useState } from "react";
import {
  getAgent,
  seedActivity,
  seedMessages,
  seedTasks,
  type ActivityItem,
  type AgentId,
  type AgentTask,
  type ChatMessage,
  type ChecklistStep,
} from "@/lib/agents";
import { AgentRoster } from "@/components/AgentRoster";
import { ActivityPanel } from "@/components/ActivityPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { TasksView } from "@/components/TasksView";
import { SettingsView } from "@/components/SettingsView";
import { AgentsSheet, BottomNav, type MainView } from "@/components/BottomNav";
import { Icon } from "@/components/icons";

const STORAGE_KEY = "zamil-v1";
const AI_KEY_STORAGE = "zamil-ai-key";
const AI_MODEL_STORAGE = "zamil-ai-model";
const AI_WEBSEARCH_STORAGE = "zamil-ai-websearch";
const DEFAULT_AI_MODEL = "muse-ember";
const MODEL = process.env.NEXT_PUBLIC_META_MODEL ?? "muse-ember";

function readAiSettings(): { key: string; model: string } {
  if (typeof window === "undefined") return { key: "", model: MODEL };
  try {
    return {
      key: localStorage.getItem(AI_KEY_STORAGE) ?? "",
      model: localStorage.getItem(AI_MODEL_STORAGE) ?? MODEL,
    };
  } catch {
    return { key: "", model: MODEL };
  }
}

/** Web search is ON unless the user explicitly turned it off. */
function readWebSearch(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(AI_WEBSEARCH_STORAGE) !== "0";
  } catch {
    return true;
  }
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const short = clean.length > 48 ? `${clean.slice(0, 45)}…` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

interface ApiReply {
  text: string;
  checklist?: { label: string; status: "completed" | "in-progress" | "pending" }[];
  draft?: { subject: string; body: string };
  sources?: { title: string; url: string }[];
}

interface PersistedState {
  histories?: Record<AgentId, ChatMessage[]>;
  tasks?: AgentTask[];
  activity?: ActivityItem[];
}

function readStored(): PersistedState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedState) : null;
  } catch {
    return null; // Corrupt storage: fall back to the seeded state.
  }
}

export default function ZamilApp() {
  const [activeAgentId, setActiveAgentId] = useState<AgentId>("sales");
  const [histories, setHistories] = useState<Record<AgentId, ChatMessage[]>>(
    () => readStored()?.histories ?? seedMessages(),
  );
  const [tasks, setTasks] = useState<AgentTask[]>(() => readStored()?.tasks ?? seedTasks());
  const [activity, setActivity] = useState<ActivityItem[]>(() => readStored()?.activity ?? seedActivity());
  const [view, setView] = useState<MainView>("chat");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(true);
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  // The user's own Meta API key + model, stored only in this browser.
  const [ai, setAi] = useState<{ key: string; model: string }>(() => readAiSettings());
  const [webSearch, setWebSearch] = useState<boolean>(() => readWebSearch());

  function toggleWebSearch() {
    setWebSearch((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AI_WEBSEARCH_STORAGE, next ? "1" : "0");
      } catch {
        // Storage unavailable — the setting still applies in memory.
      }
      return next;
    });
  }

  function saveAi(key: string, model: string) {
    const next = { key, model: model || DEFAULT_AI_MODEL };
    setAi(next);
    try {
      if (next.key) localStorage.setItem(AI_KEY_STORAGE, next.key);
      else localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.setItem(AI_MODEL_STORAGE, next.model);
    } catch {
      // Storage unavailable — the app keeps working in memory.
    }
  }

  function clearAi() {
    setAi({ key: "", model: DEFAULT_AI_MODEL });
    try {
      localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.removeItem(AI_MODEL_STORAGE);
    } catch {
      // Ignore storage errors.
    }
  }

  const tasksRef = useRef(tasks);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  // Persist state (client only — this component never renders on the server).
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ histories, tasks, activity }));
    } catch {
      // Storage full or unavailable — the app keeps working in memory.
    }
  }, [histories, tasks, activity]);

  function pushActivity(agentId: AgentId, text: string) {
    setActivity((prev) => [{ id: uid(), agentId, text, createdAt: Date.now() }, ...prev].slice(0, 30));
  }

  // Simulated work: every few seconds the oldest in-progress task advances one step.
  useEffect(() => {
    const timer = setInterval(() => {
      const current = tasksRef.current;
      const idx = current.findIndex((t) => t.status === "in-progress" && !t.hold);
      if (idx === -1) return;
      const task = current[idx];
      const steps: ChecklistStep[] = task.steps.map((s) => ({ ...s }));
      const cur = steps.findIndex((s) => s.status === "in-progress");
      if (cur === -1) return;
      const time = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      steps[cur] = { ...steps[cur], status: "completed", detail: `Completed · ${time}` };
      const finishedLabel = steps[cur].label;
      const next = steps.findIndex((s) => s.status === "pending");
      if (next !== -1) steps[next] = { ...steps[next], status: "in-progress", detail: "In progress" };
      const done = steps.filter((s) => s.status === "completed").length;
      const progress = Math.round((done / steps.length) * 100);
      const status = done === steps.length ? "completed" : "in-progress";
      const updated: AgentTask = { ...task, steps, stepsDone: done, progress, status };
      setTasks((prev) => {
        const nextTasks = [...prev];
        nextTasks[idx] = updated;
        return nextTasks;
      });
      pushActivity(task.agentId, `completed "${finishedLabel.toLowerCase()}"`);
      if (status === "completed") {
        pushActivity(task.agentId, `completed ${task.title.toLowerCase()}`);
      }
    }, 3500);
    return () => clearInterval(timer);
  }, []);

  const agent = getAgent(activeAgentId);
  const messages = histories[activeAgentId] ?? [];

  async function sendMessage(text: string, aiOverride?: { apiKey?: string; model?: string }) {
    const agentId = activeAgentId;
    const userMsg: ChatMessage = { id: uid(), role: "user", agentId, text, createdAt: Date.now() };
    const historyForApi = [...messages, userMsg]
      .slice(-12)
      .map((m) => ({
        role: m.role === "agent" ? ("assistant" as const) : ("user" as const),
        content: m.text ?? (m.draft ? `${m.draft.subject}\n${m.draft.body}` : ""),
      }))
      .filter((m) => m.content.trim() !== "");

    setHistories((prev) => ({ ...prev, [agentId]: [...(prev[agentId] ?? []), userMsg] }));
    setSending(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId,
          messages: historyForApi,
          ...(aiOverride?.apiKey ? { apiKey: aiOverride.apiKey } : {}),
          ...(aiOverride?.model ? { model: aiOverride.model } : {}),
          webSearch,
        }),
      });
      const data = (await res.json()) as { mode?: string; reply?: ApiReply };
      setMode(data.mode === "live" ? "live" : "demo");
      const reply = data.reply ?? { text: "I couldn't produce a reply. Please try again." };

      const agentMsg: ChatMessage = {
        id: uid(),
        role: "agent",
        agentId,
        text: reply.text,
        createdAt: Date.now(),
      };

      if (reply.checklist && reply.checklist.length > 0) {
        const taskId = `task-${uid()}`;
        const steps: ChecklistStep[] = reply.checklist.map((s, i) => ({
          id: `${taskId}-s${i}`,
          label: s.label,
          status: s.status,
          detail:
            s.status === "completed"
              ? `Completed · ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
              : s.status === "in-progress"
                ? "In progress"
                : "Pending",
        }));
        const done = steps.filter((s) => s.status === "completed").length;
        const task: AgentTask = {
          id: taskId,
          agentId,
          title: titleFrom(text),
          status: done === steps.length ? "completed" : "in-progress",
          progress: Math.round((done / steps.length) * 100),
          stepsDone: done,
          stepsTotal: steps.length,
          steps,
          estimate: "~5 minutes",
          createdAt: Date.now(),
        };
        agentMsg.checklist = steps;
        agentMsg.taskId = taskId;
        setTasks((prev) => [task, ...prev]);
        pushActivity(agentId, `started ${task.title.toLowerCase()}`);
      }

      if (reply.draft) {
        agentMsg.draft = { ...reply.draft, status: "pending" };
      }

      if (reply.sources && reply.sources.length > 0) {
        agentMsg.sources = reply.sources;
      }

      setHistories((prev) => ({ ...prev, [agentId]: [...(prev[agentId] ?? []), agentMsg] }));
    } catch {
      setHistories((prev) => ({
        ...prev,
        [agentId]: [
          ...(prev[agentId] ?? []),
          {
            id: uid(),
            role: "agent",
            agentId,
            text: "I couldn't reach the agent service. Please check your connection and try again.",
            createdAt: Date.now(),
          },
        ],
      }));
    } finally {
      setSending(false);
    }
  }

  function approveDraft(messageId: string) {
    setHistories((prev) => ({
      ...prev,
      [activeAgentId]: (prev[activeAgentId] ?? []).map((m) =>
        m.id === messageId && m.draft ? { ...m, draft: { ...m.draft, status: "approved" } } : m,
      ),
    }));
    pushActivity(activeAgentId, "approved a draft reply");
  }

  function saveDraft(messageId: string, body: string) {
    setHistories((prev) => ({
      ...prev,
      [activeAgentId]: (prev[activeAgentId] ?? []).map((m) =>
        m.id === messageId && m.draft ? { ...m, draft: { ...m.draft, body } } : m,
      ),
    }));
  }

  function newTask() {
    const greeting: ChatMessage = {
      id: uid(),
      role: "agent",
      agentId: activeAgentId,
      text: `Hi, I'm ${agent.name}. What should I work on?`,
      createdAt: Date.now(),
    };
    setHistories((prev) => ({ ...prev, [activeAgentId]: [greeting] }));
    setView("chat");
  }

  function selectAgent(id: AgentId) {
    setActiveAgentId(id);
    setView("chat");
    setSheetOpen(false);
  }

  function clearHistory() {
    setHistories(seedMessages());
    setTasks(seedTasks());
    setActivity(seedActivity());
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <div className="flex h-dvh flex-col bg-white">
      <header className="shrink-0 border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-[1600px] items-center justify-center px-4 py-3 sm:px-6 lg:justify-between lg:py-4">
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-[38px] font-semibold leading-none tracking-tight lg:text-[44px]">
              Zamil
            </h1>
            <p className="hidden text-[15px] text-neutral-600 md:block">
              Your AI teammates, always working.
            </p>
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={() => setView("tasks")}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-black/15 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
            >
              <Icon name="tasks" className="h-4 w-4" />
              Tasks
            </button>
            <button
              type="button"
              onClick={() => setView("settings")}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-black/15 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
            >
              <Icon name="settings" className="h-4 w-4" />
              Settings
            </button>
            <button
              type="button"
              onClick={newTask}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-black px-5 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              <Icon name="plus" className="h-4 w-4" />
              New Task
            </button>
          </div>
        </div>
      </header>

      {mode === "demo" && (
        <div className="flex shrink-0 items-start gap-2 border-b border-black/10 bg-neutral-100 px-4 py-2.5 text-[13px] leading-snug sm:px-6">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <span className="font-bold">Demo mode</span> — replies are generated locally. Add your
            key in Settings → AI Connection to connect the live model.
          </p>
        </div>
      )}

      <main className="min-h-0 flex-1 bg-neutral-100 lg:bg-white">
        {view === "chat" ? (
          <div className="mx-auto flex h-full max-w-[1600px] gap-4 px-3 pb-20 pt-3 sm:px-4 lg:gap-5 lg:px-6 lg:pb-5 lg:pt-4">
            <aside className="hidden w-[220px] shrink-0 lg:block xl:w-[240px]">
              <AgentRoster activeId={activeAgentId} onSelect={selectAgent} />
            </aside>
            <div className="min-w-0 flex-1">
              <ChatPanel
                agent={agent}
                messages={messages}
                tasks={tasks}
                sending={sending}
                activityOpen={activityOpen}
                aiKey={ai.key}
                aiModel={ai.model}
                onToggleActivity={() => setActivityOpen((v) => !v)}
                onSend={sendMessage}
                onApproveDraft={approveDraft}
                onSaveDraft={saveDraft}
                onNewTask={newTask}
              />
            </div>
            {activityOpen && (
              <aside className="hidden w-[250px] shrink-0 lg:block xl:w-[270px]">
                <ActivityPanel activity={activity} />
              </aside>
            )}
          </div>
        ) : view === "tasks" ? (
          <div className="h-full overflow-y-auto bg-white pt-4">
            <TasksView tasks={tasks} />
          </div>
        ) : (
          <div className="h-full overflow-y-auto bg-white pt-4">
            <SettingsView
              mode={mode}
              model={ai.model}
              aiKey={ai.key}
              aiModel={ai.model}
              webSearch={webSearch}
              onToggleWebSearch={toggleWebSearch}
              onSaveAi={saveAi}
              onClearAi={clearAi}
              onClearHistory={clearHistory}
            />
          </div>
        )}
      </main>

      <BottomNav view={view} onNavigate={setView} onOpenAgents={() => setSheetOpen(true)} />
      <AgentsSheet
        open={sheetOpen}
        activeId={activeAgentId}
        onSelect={selectAgent}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  );
}
