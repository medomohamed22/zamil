/** Collects what one request cost, then writes it to the user's ledger in one database call. */
import { piDb } from "@/lib/server/pi";

export class SpendMeter {
  private items = new Map<string, { micros: number; calls: number }>();

  add = (kind: string, micros: number, calls = 1) => {
    if (!(micros > 0)) return;
    const x = this.items.get(kind) ?? { micros: 0, calls: 0 };
    this.items.set(kind, { micros: x.micros + Math.round(micros), calls: x.calls + calls });
  };

  total(): number {
    return [...this.items.values()].reduce((n, x) => n + x.micros, 0);
  }

  /** uid null = not charged to a user (admin tests, prepaid image packs). Never throws. */
  async flush(uid: string | null): Promise<void> {
    if (!this.items.size) return;
    const items = [...this.items].map(([kind, x]) => ({ kind, ...x }));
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
}

export function spendStatus(uid: string, signal?: AbortSignal): Promise<SpendStatus | null> {
  // If the ledger can't be read, the daily quotas still protect us.
  return piDb<SpendStatus>("spend_status", { uid }, signal).catch(() => null);
}
