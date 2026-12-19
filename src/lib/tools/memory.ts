/**
 * memory_save / memory_forget — long-term memory about the user (like
 * ChatGPT's memory). For now the list lives in the user's browser and is
 * sent with each request; it moves to Supabase with accounts later.
 */

import { randomUUID } from "node:crypto";
import type { Tool } from "@/lib/agent/types";

export const MAX_MEMORIES = 50;
export const MAX_MEMORY_CHARS = 300;

export const memorySaveTool: Tool = {
  name: "memory_save",
  description:
    "Remember a lasting fact or preference about the user for future chats (name, job, city, language or dialect, " +
    "projects, tone they like, recurring needs). Call it when the user asks you to remember something, or shares a " +
    "stable personal detail that will clearly help later. Do NOT save passwords, card numbers, health details or " +
    "one-off task details. Write one short sentence in the user's language. Briefly tell the user you will remember it.",
  parameters: {
    type: "object",
    properties: { fact: { type: "string", description: "One short sentence." } },
    required: ["fact"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.fact === "string" ? args.fact : undefined),
  async run(args, ctx) {
    const fact = typeof args.fact === "string" ? args.fact.replace(/\s+/g, " ").trim() : "";
    if (!fact) throw new Error("fact is required.");
    if (fact.length > MAX_MEMORY_CHARS) throw new Error(`Keep it under ${MAX_MEMORY_CHARS} characters.`);
    if (/(?:\d[ -]?){12,18}\d/.test(fact)) throw new Error("That looks like a card number; it was not saved.");
    if (ctx.memories.length >= MAX_MEMORIES) {
      throw new Error(`Memory is full (${MAX_MEMORIES}). Ask the user which memory to forget first.`);
    }
    const item = { id: `m_${randomUUID().replace(/-/g, "").slice(0, 10)}`, text: fact };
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
