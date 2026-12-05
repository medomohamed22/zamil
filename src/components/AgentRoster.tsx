"use client";

import { AGENTS, type AgentId } from "@/lib/agents";
import { Icon } from "./icons";

interface AgentRosterProps {
  activeId: AgentId;
  onSelect: (id: AgentId) => void;
}

export function AgentRoster({ activeId, onSelect }: AgentRosterProps) {
  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl bg-neutral-200/70 p-3">
      <h2 className="px-2 pb-3 pt-1 text-sm font-semibold uppercase tracking-wide text-neutral-500">
        Agents
      </h2>
      <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
        {AGENTS.map((agent) => {
          const active = agent.id === activeId;
          return (
            <li key={agent.id}>
              <button
                type="button"
                onClick={() => onSelect(agent.id)}
                aria-current={active ? "true" : undefined}
                className={`flex w-full items-start justify-between gap-2 rounded-xl border bg-white px-4 py-3.5 text-left transition ${
                  active
                    ? "border-black shadow-[0_1px_3px_rgba(0,0,0,0.12)] ring-1 ring-black"
                    : "border-black/10 hover:border-black/30"
                }`}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <Icon name="bot" className="h-4.5 w-4.5 shrink-0" />
                    <span className="text-[15px] font-bold leading-tight">{agent.name}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500">
                    <span className="h-2 w-2 rounded-full bg-black" aria-hidden="true" />
                    Working
                  </span>
                  <span className="mt-1 block text-xs leading-snug text-neutral-500">{agent.role}</span>
                </span>
                <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold">
                  {agent.tasks} tasks
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="px-2 pb-1 pt-3 text-xs text-neutral-500">All agents active · 24/7</p>
    </div>
  );
}
