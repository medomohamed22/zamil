import type { TodoItem } from "@/lib/agent/types";

/**
 * The plan as it stands once the answer is written. Models often forget the last update, which left a finished job
 * at "0/4" with a spinner. Steps are ticked only when the work really came to its end: nothing waits for the
 * person, and the last tool worked. Otherwise nothing is "in progress" any more, just not done.
 */
export function settlePlan(todos: TodoItem[] | undefined, end: { finished: boolean; waiting: boolean; lastToolOk: boolean }): TodoItem[] | undefined {
  if (!todos?.some((t) => t.status !== "completed")) return todos;
  const done = end.finished && !end.waiting && end.lastToolOk;
  return todos.map((t) => (t.status === "completed" ? t : { ...t, status: done ? "completed" : "pending" }));
}
