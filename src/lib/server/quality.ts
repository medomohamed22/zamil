/** Mistakes worth learning from: disliked replies (what the person chose to send) and failed ones (no content). */
import { randomBytes } from "node:crypto";
import { redact } from "@/lib/redact";
import { agentDb } from "./pi";

export const REASONS = ["wrong", "not_done", "style", "file", "slow", "other"] as const;
export type Reason = (typeof REASONS)[number];

const toolNames = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^\w{2,40}$/.test(x)))].sort().slice(0, 12) : []);

export interface Dislike {
  reason: Reason;
  comment?: string;
  /** Only when the person ticked "attach my message and this reply". */
  question?: string;
  answer?: string;
  tools?: unknown;
  client: string;
}

export function dislikeRow(uid: string, d: Dislike) {
  const text = (s: string | undefined, max: number) => (s?.trim() ? redact(s.slice(0, max * 2)).slice(0, max) : undefined);
  return { id: `q_${randomBytes(8).toString("hex")}`, uid, kind: "dislike", reason: d.reason, comment: text(d.comment, 600), question: text(d.question, 2_000), answer: text(d.answer, 4_000), tools: toolNames(d.tools), client: d.client };
}

/** Kept without personal details; the same cleaned words go to the report. */
export async function saveDislike(uid: string, d: Dislike): Promise<{ ok: boolean; id: string; cleaned: Dislike }> {
  const row = dislikeRow(uid, d);
  const r = await agentDb<{ ok: boolean }>("quality_add", row);
  return { ok: r.ok, id: row.id, cleaned: { reason: d.reason, comment: row.comment, question: row.question, answer: row.answer, tools: row.tools, client: d.client } };
}

/** A reply that failed: the kind of failure and the tools it used, nothing that was said. Never throws. */
export async function noteFailure(uid: string, reason: string, tools: string[], client: string): Promise<void> {
  try {
    await agentDb("quality_add", { id: `q_${randomBytes(8).toString("hex")}`, uid, kind: "fail", reason, tools: toolNames(tools), client }, AbortSignal.timeout(3_000));
  } catch {
    // Never worth an error for the user.
  }
}
