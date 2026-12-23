/**
 * todo_write — a visible plan for multi-step work (like Claude's to-do list).
 * The model sends the WHOLE list each time; the UI shows it as a checklist.
 */

import type { TodoItem, Tool } from "@/lib/agent/types";

const STATUSES = new Set(["pending", "in_progress", "completed"]);

export const todoTool: Tool = {
  name: "todo_write",
  description: "A short visible plan for requests with 3+ distinct steps. Send the full list each time; exactly one item in_progress; mark items completed as soon as they are done.",
  parameters: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        minItems: 1,
        maxItems: 12,
        items: {
          type: "object",
          properties: {
            content: { type: "string", description: "Short imperative step, in the user's language." },
            status: { type: "string", enum: ["pending", "in_progress", "completed"] },
          },
          required: ["content", "status"],
          additionalProperties: false,
        },
      },
    },
    required: ["todos"],
    additionalProperties: false,
  },
  preview: (args) => {
    const list = Array.isArray(args.todos) ? (args.todos as { status?: string }[]) : [];
    const done = list.filter((t) => t?.status === "completed").length;
    return `${done}/${list.length}`;
  },
  async run(args) {
    const raw = Array.isArray(args.todos) ? args.todos : [];
    const todos: TodoItem[] = raw
      .slice(0, 12)
      .map((t) => t as { content?: unknown; status?: unknown })
      .filter((t) => typeof t.content === "string" && t.content.trim() !== "")
      .map((t) => ({
        content: (t.content as string).trim().slice(0, 200),
        status: (typeof t.status === "string" && STATUSES.has(t.status) ? t.status : "pending") as TodoItem["status"],
      }));
    if (todos.length === 0) throw new Error("todos must have at least one item with content.");
    const done = todos.filter((t) => t.status === "completed").length;
    return { text: `Plan updated (${done}/${todos.length} done). Continue with the next step.`, todos };
  },
};
