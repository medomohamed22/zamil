/**
 * What each plan may run on its own. Background work is paid with the plan's
 * daily messages (a task costs us about as much as that many replies), so it
 * never adds cost on top of the pass.
 */
export type PlanTier = "free" | "weekly" | "plus" | "pro";

export const AGENT_LIMITS: Record<PlanTier, { tasks: boolean; schedules: number; reminders: number; research: boolean; assistants: number; files: number; fileChars: number }> = {
  free: { tasks: false, schedules: 0, reminders: 0, research: false, assistants: 0, files: 0, fileChars: 0 },
  weekly: { tasks: true, schedules: 1, reminders: 5, research: false, assistants: 2, files: 5, fileChars: 500_000 },
  plus: { tasks: true, schedules: 2, reminders: 15, research: false, assistants: 5, files: 20, fileChars: 2_000_000 },
  pro: { tasks: true, schedules: 5, reminders: 30, research: true, assistants: 15, files: 50, fileChars: 5_000_000 },
};

/** Messages used by one run. */
export const TASK_UNITS = 6;
export const SCHEDULED_UNITS = 4;
export const RESEARCH_UNITS = 12;
/** Most a run may cost us (micro-dollars). */
export const TASK_CAP_MICROS = 12_000;
export const SCHEDULED_CAP_MICROS = 8_000;
