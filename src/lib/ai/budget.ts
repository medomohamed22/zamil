/**
 * The money guard: a pass can never cost more than it earned.
 *
 * Daily limits already keep normal use below the price; this catches the rest
 * (very long chats, huge files). Spending is measured over the pass length:
 *   ok    – everything on
 *   saver – past 75% of the price: the cheapest model, no expert
 *   stop  – past 90%: no more replies until older days drop out of the window
 */
import { catalog, type Tier } from "@/lib/server/pi";
import type { SpendStatus } from "./spend";

export type BudgetState = "ok" | "saver" | "stop";
const SAVER = 0.75;
const STOP = 0.9;
/** A single reply may use at most this much, or this share of the pass (micro-dollars). */
const TURN_CAP = 100_000;

export function budgetState(tier: Tier, s: SpendStatus | null): BudgetState {
  const pass = catalog().find((c) => c.id === tier);
  if (!pass || !s) return "ok"; // free: a few short messages, limited for life
  const share = (pass.days <= 7 ? s.d7 : s.d30) / (pass.usd * 1_000_000);
  return share >= STOP ? "stop" : share >= SAVER ? "saver" : "ok";
}

export const turnCapMicros = (tier: Tier) => (tier === "free" ? 8_000 : TURN_CAP);
