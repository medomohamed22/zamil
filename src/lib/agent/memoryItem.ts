/** Memories with dates: how they change over time and how they read in a prompt. No server or browser imports. */
import type { MemoryItem, MemoryKind } from "./types";

const DAY = 86_400_000;
/** A past event stays visible this long ("how did the exam go?"). */
const RECENT_MS = 14 * DAY;
const MAX_HISTORY = 3;

const month = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** "2027-01-10" → the end of that day, or undefined. */
export function untilOf(v: unknown): number | undefined {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const t = Date.parse(`${v}T23:59:59Z`);
  return Number.isFinite(t) ? t : undefined;
}

/**
 * A new version of a memory. "changed": life moved on, so the old value is
 * kept as history. "corrected": it was wrong, so it is simply replaced.
 */
export function revise(m: MemoryItem, next: { text: string; kind?: MemoryKind; until?: number }, how: "changed" | "corrected", now = Date.now()): MemoryItem {
  const { until: _ended, ...rest } = m;
  void _ended;
  return {
    ...rest,
    text: next.text,
    ...(next.kind ? { kind: next.kind } : {}),
    ...(next.until ? { until: next.until } : {}),
    updatedAt: now,
    ...(how === "changed" ? { at: now, was: [{ text: m.text, until: now, ...(m.at ? { from: m.at } : {}) }, ...(m.was ?? [])].slice(0, MAX_HISTORY) } : {}),
  };
}

export const isOver = (m: MemoryItem, now = Date.now()) => m.until !== undefined && m.until < now;
/** Over and no longer worth mentioning. */
export const isStale = (m: MemoryItem, now = Date.now()) => m.until !== undefined && m.until < now - RECENT_MS;

/** One memory as the model reads it. */
export function memoryLine(m: MemoryItem, now = Date.now()): string {
  const facts = [m.kind, m.at ? `since ${month(m.at)}` : "", m.until ? `${isOver(m, now) ? "ended" : "until"} ${day(m.until)}` : ""].filter(Boolean).join(", ");
  const before = m.was?.length ? ` (before: ${m.was.map((w) => `"${w.text}" until ${month(w.until)}`).join("; ")})` : "";
  return `- [${m.id}]${facts ? ` (${facts})` : ""} ${m.text}${before}`;
}

/** The newest version of each memory from two devices. */
export function mergeMemories(local: MemoryItem[], remote: MemoryItem[]): MemoryItem[] {
  const theirs = new Map(remote.map((m) => [m.id, m]));
  const mine = new Set(local.map((m) => m.id));
  return [
    ...local.map((m) => {
      const r = theirs.get(m.id);
      return r && (r.updatedAt ?? 0) > (m.updatedAt ?? 0) ? r : m;
    }),
    ...remote.filter((m) => !mine.has(m.id)),
  ];
}
