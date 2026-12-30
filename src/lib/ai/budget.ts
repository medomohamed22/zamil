/**
 * The money guard: a pass can never cost more than it earned.
 *
 * Daily limits already keep normal use below the price; this catches the rest
 * (very long chats, huge files). Spending is measured over the pass length:
 *   ok   – everything on
 *   stop – past 90% of the price: no more replies until older days drop out of the window
 */
import { isBeta } from "@/lib/edition";
import { catalog, type Tier } from "@/lib/server/pi";
import type { SpendStatus } from "./spend";

export type BudgetState = "ok" | "stop";
const STOP = 0.9;
/** Replies paid from a message pack: a pack never costs more than it earned either. */
export const packSpent = (s: SpendStatus | null): boolean => (s?.pack30 ?? 0) > 0 && (s?.pack30 ?? 0) >= (s?.pack_usd ?? 0) * 1_000_000 * STOP;

/** A single reply may use at most this much, or this share of the pass (micro-dollars). */
const TURN_CAP = 100_000;
const PACK_TURN_CAP = 25_000;

export function budgetState(tier: Tier, s: SpendStatus | null): BudgetState {
  // Test edition: without a clear yes from the database nothing is spent.
  if (isBeta()) return s?.beta && s.beta.stop === null ? "ok" : "stop";
  const pass = catalog().find((c) => c.id === tier);
  if (!pass || !s) return "ok"; // free: a few short messages, limited for life
  const share = (pass.days <= 7 ? s.d7 : s.d30) / (pass.usd * 1_000_000);
  return share >= STOP ? "stop" : "ok";
}

export const turnCapMicros = (tier: Tier, fromPack = false) => (fromPack ? PACK_TURN_CAP : tier === "free" ? 8_000 : TURN_CAP);
