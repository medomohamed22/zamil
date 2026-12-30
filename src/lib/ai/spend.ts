/** Collects what one request cost, then writes it to the user's ledger in one database call. */
import type { BilledTokens, ReplyCost } from "@/lib/agent/types";
import type { BetaState } from "@/lib/beta";
import { piDb, type Tier } from "@/lib/server/pi";

export class SpendMeter {
  private items = new Map<string, { micros: number; calls: number; tokens?: BilledTokens }>();

  add = (kind: string, micros: number, calls = 1, t?: BilledTokens) => {
    if (!(micros > 0)) return;
    const x = this.items.get(kind) ?? { micros: 0, calls: 0 };
    const p = x.tokens ?? { input: 0, cached: 0, output: 0, inMicros: 0, outMicros: 0 };
    const tokens = t
      ? { input: p.input + t.input, cached: p.cached + t.cached, output: p.output + t.output, inMicros: p.inMicros + t.inMicros, outMicros: p.outMicros + t.outMicros }
      : x.tokens;
    this.items.set(kind, { micros: x.micros + Math.round(micros), calls: x.calls + calls, ...(tokens ? { tokens } : {}) });
  };

  /** Everything recorded so far, for the owner's per-reply line. */
  bill(): ReplyCost {
    const lines = [...this.items].map(([kind, x]) => ({ kind, calls: x.calls, micros: x.micros, ...x.tokens }));
    return { micros: lines.reduce((n, x) => n + x.micros, 0), lines };
  }

  /** uid null = not charged to a user (admin tests, prepaid image packs). Never throws. */
  async flush(uid: string | null): Promise<void> {
    if (!this.items.size) return;
    const items = [...this.items].map(([kind, x]) => ({ kind, micros: x.micros, calls: x.calls }));
    this.items.clear();
    await piDb("spend_add", { ...(uid ? { uid } : {}), items }).catch((e) =>
      console.error(JSON.stringify({ event: "spend_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" })),
    );
  }
}

export interface SpendStatus {
  d7: number;
  d30: number;
  today_all: number;
  tier?: Tier;
  /** Message packs of the last month: what they cost us (micro-dollars) and what they were sold for. */
  pack30?: number;
  pack_usd?: number;
  /** Test edition: this person's own limit (then the numbers above are not used). */
  beta?: BetaState;
}

export function spendStatus(uid: string, signal?: AbortSignal): Promise<SpendStatus | null> {
  // If the ledger can't be read, the daily quotas still protect us.
  return piDb<SpendStatus>("spend_status", { uid }, signal).catch(() => null);
}
