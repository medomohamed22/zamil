"use client";

import { AGENTS, type AgentId } from "@/lib/agents";
import { Icon, type IconName } from "./icons";

export type MainView = "chat" | "tasks" | "settings";

const TABS: { id: MainView | "agents"; label: string; icon: IconName }[] = [
  { id: "agents", label: "Agents", icon: "agents" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "tasks", label: "Tasks", icon: "tasks" },
  { id: "settings", label: "Settings", icon: "settings" },
];

interface BottomNavProps {
  view: MainView;
  onNavigate: (view: MainView) => void;
  onOpenAgents: () => void;
}

export function BottomNav({ view, onNavigate, onOpenAgents }: BottomNavProps) {
  return (
    <nav
      aria-label="Main navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="grid grid-cols-4">
        {TABS.map((tab) => {
          const active = tab.id === view;
          return (
            <li key={tab.id}>
              <button
                type="button"
                onClick={() => (tab.id === "agents" ? onOpenAgents() : onNavigate(tab.id))}
                aria-current={active ? "page" : undefined}
                className="flex min-h-[60px] w-full flex-col items-center justify-center gap-1 py-2 text-black transition hover:bg-neutral-100"
              >
                <Icon name={tab.icon} className="h-6 w-6" />
                <span
                  className={`text-xs font-medium ${active ? "font-bold underline underline-offset-4" : ""}`}
                >
                  {tab.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

interface AgentsSheetProps {
  open: boolean;
  activeId: AgentId;
  onSelect: (id: AgentId) => void;
  onClose: () => void;
}

export function AgentsSheet({ open, activeId, onSelect, onClose }: AgentsSheetProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Switch agent">
      <button
        type="button"
        aria-label="Close agent list"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40"
      />
      <div className="animate-zamil-sheet-up absolute inset-x-0 bottom-0 rounded-t-3xl bg-white px-4 pb-8 pt-3 shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-neutral-300" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Switch agent</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>
        <ul className="mt-2 space-y-2">
          {AGENTS.map((agent) => {
            const active = agent.id === activeId;
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  onClick={() => onSelect(agent.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition ${
                    active ? "border-black ring-1 ring-black" : "border-black/10 hover:border-black/30"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100">
                      <Icon name="bot" className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-bold">{agent.name}</span>
                      <span className="block truncate text-xs text-neutral-500">{agent.role}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-neutral-500">
                    <span className="h-2 w-2 rounded-full bg-black" aria-hidden="true" />
                    Working
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
