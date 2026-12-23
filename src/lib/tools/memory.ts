/**
 * memory_save / memory_forget — long-term memory about the user (like
 * ChatGPT's memory). For now the list lives in the user's browser and is
 * sent with each request; it moves to Supabase with accounts later.
 */

import { randomUUID } from "node:crypto";
import { revise, untilOf } from "@/lib/agent/memoryItem";
import { MEMORY_KINDS, type MemoryKind, type Tool } from "@/lib/agent/types";

export const MAX_MEMORIES = 50;
/** Memories one project can hold. */
export const MAX_PROJECT_MEMORIES = 30;
export const MAX_MEMORY_CHARS = 300;

export const memorySaveTool: Tool = {
  name: "memory_save",
  description:
    "Remember a lasting fact or preference about the user for future chats (name, job, city, language or dialect, " +
    "projects, tone they like, recurring needs). Call it when the user asks you to remember something, or shares a " +
    "stable personal detail that will clearly help later. Do NOT save passwords, card numbers, health details or " +
    "one-off task details. Write one short sentence in the user's language. Briefly tell the user you will remember it. " +
    'In a project chat, facts about the project itself (goal, audience, decisions, terms) use scope "project". ' +
    "When a saved memory changed (new job, moved, different plan), pass its id in replaces instead of saving a second one; the old value is kept as history.",
  parameters: {
    type: "object",
    properties: {
      fact: { type: "string", description: "One short sentence." },
      kind: { type: "string", enum: [...MEMORY_KINDS], description: "profile (name, job, city), preference, style (tone/format), work, project, other." },
      replaces: { type: "string", description: "Id of the memory this one updates." },
      until: { type: "string", description: "Only for something with an end date (exam, trip, deadline): YYYY-MM-DD." },
      scope: { type: "string", enum: ["user", "project"], description: "user (default): about the user everywhere. project: only this project." },
    },
    required: ["fact"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.fact === "string" ? args.fact : undefined),
  async run(args, ctx) {
    const fact = typeof args.fact === "string" ? args.fact.replace(/\s+/g, " ").trim() : "";
    if (!fact) throw new Error("fact is required.");
    if (fact.length > MAX_MEMORY_CHARS) throw new Error(`Keep it under ${MAX_MEMORY_CHARS} characters.`);
    if (/(?:\d[ -]?){12,18}\d/.test(fact)) throw new Error("That looks like a card number; it was not saved.");
    const old = typeof args.replaces === "string" ? ctx.memories.findIndex((m) => m.id === args.replaces) : -1;
    const until = untilOf(args.until);
    const projectId = args.scope === "project" && ctx.projectId ? ctx.projectId : undefined;
    const kind = typeof args.kind === "string" && (MEMORY_KINDS as readonly string[]).includes(args.kind) ? (args.kind as MemoryKind) : undefined;
    if (old >= 0) {
      const next = { ...revise(ctx.memories[old], { text: fact, kind, until }, "changed"), source: "user" as const };
      ctx.memories[old] = next;
      return { text: `Updated ${next.id}; the earlier value is kept as history.`, memory: { action: "saved", item: next } };
    }
    const sameScope = ctx.memories.filter((m) => (projectId ? m.projectId === projectId : !m.projectId));
    const cap = projectId ? MAX_PROJECT_MEMORIES : MAX_MEMORIES;
    if (sameScope.length >= cap) {
      throw new Error(`Memory is full (${cap}). Ask the user which memory to forget first.`);
    }
    const now = Date.now();
    const item = {
      id: `m_${randomUUID().replace(/-/g, "").slice(0, 10)}`,
      text: fact,
      ...(kind ? { kind } : {}),
      ...(projectId ? { projectId } : {}),
      source: "user" as const,
      updatedAt: now,
      at: now,
      ...(until ? { until } : {}),
    };
    ctx.memories.push(item);
    return { text: `Saved to memory as ${item.id}.`, memory: { action: "saved", item } };
  },
};

export const memoryForgetTool: Tool = {
  name: "memory_forget",
  description:
    "Delete one saved memory by its id (shown in brackets in your memory list). Call it when the user asks you to forget something or a memory is wrong or outdated.",
  parameters: {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
  },
  preview: (args) => {
    const id = typeof args.id === "string" ? args.id : "";
    return id || undefined;
  },
  async run(args, ctx) {
    const id = typeof args.id === "string" ? args.id.trim() : "";
    const i = ctx.memories.findIndex((m) => m.id === id);
    if (i === -1) throw new Error(`No memory with id "${id}".`);
    ctx.memories.splice(i, 1);
    return { text: `Forgot ${id}.`, memory: { action: "forgot", id } };
  },
};
