/**
 * Which provider answers whom, changed live from the admin page (no deploy):
 *   meta    – everyone on Meta (the default)
 *   admin   – only the owner's account on Claude
 *   percent – that share of users on Claude (a user always gets the same side)
 *   all     – everyone on Claude
 * Claude stops by itself at CLAUDE_UNTIL (env ZAMIL_CLAUDE_UNTIL: another date, or "never").
 * Claude is used only when ANTHROPIC_API_KEY is set, and Zamil falls back to
 * Meta by itself when Claude fails or the day's spending cap is reached.
 */
import { createHash } from "node:crypto";
import { piDb } from "@/lib/server/pi";
import { isAdmin } from "@/lib/admin";
import { isBeta } from "@/lib/edition";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/meta/models";
import { CLAUDE_UNTIL, DRIVER_MODEL } from "./models";

export type AiMode = "meta" | "admin" | "percent" | "all";

export const SWITCHES = ["chat", "images", "search", "payments"] as const;
export type SwitchName = (typeof SWITCHES)[number];

export interface AiConfig {
  mode: AiMode;
  percent: number;
  /** Whole-site spending per day (USD); past it, everyone uses the cheapest model. */
  dailyUsd: number;
  /** Meta's search is four times cheaper; Claude's is the backup. */
  search: "meta" | "claude";
  /** Emergency switches: what is paused for everyone right now. */
  off: Record<SwitchName, boolean>;
  /** The owner's morning report. */
  report: boolean;
}

export const DEFAULT_AI_CONFIG: AiConfig = { mode: "meta", percent: 10, dailyUsd: 10, search: "meta", off: { chat: false, images: false, search: false, payments: false }, report: true };
const KEY = "ai:config";

export function parseAiConfig(raw: unknown): AiConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const d = DEFAULT_AI_CONFIG;
  return {
    mode: (["meta", "admin", "percent", "all"] as const).find((m) => m === r.mode) ?? d.mode,
    percent: Math.round(n(r.percent, d.percent, 0, 100)),
    dailyUsd: n(r.dailyUsd, d.dailyUsd, 0.1, 1000),
    search: r.search === "claude" ? "claude" : "meta",
    off: Object.fromEntries(SWITCHES.map((k) => [k, (r.off as Record<string, unknown> | undefined)?.[k] === true])) as AiConfig["off"],
    report: r.report !== false,
  };
}

let cached: { at: number; cfg: AiConfig } | null = null;

export async function aiConfig(fresh = false): Promise<AiConfig> {
  if (!fresh && cached && Date.now() - cached.at < 30_000) return cached.cfg;
  try {
    const r = await piDb<{ value?: unknown } | null>("kv_get", { key: KEY });
    cached = { at: Date.now(), cfg: parseAiConfig(r?.value) };
  } catch {
    cached = { at: Date.now(), cfg: cached?.cfg ?? DEFAULT_AI_CONFIG };
  }
  return cached.cfg;
}

export async function saveAiConfig(patch: Record<string, unknown>): Promise<AiConfig> {
  const cfg = parseAiConfig({ ...(await aiConfig(true)), ...patch });
  await piDb("kv_put", { key: KEY, value: cfg });
  cached = { at: Date.now(), cfg };
  return cfg;
}

/** When Claude stops being used; null = no end. A date that can't be read counts as the default. */
export function claudeEnds(env = process.env.ZAMIL_CLAUDE_UNTIL): number | null {
  const v = env?.trim();
  if (v?.toLowerCase() === "never") return null;
  const t = v ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? Date.parse(CLAUDE_UNTIL) : t;
}
export const claudeEnded = (now = Date.now()): boolean => {
  const end = claudeEnds();
  return end !== null && now >= end;
};
export const claudeReady = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim()) && !claudeEnded();

export function usesClaude(cfg: AiConfig, user: { uid: string; username?: string | null }): boolean {
  if (!claudeReady()) return false;
  // Test edition: only the work around the chat asks here (memory, file notes); the chat has the person's own model.
  if (isBeta()) return true;
  if (cfg.mode === "all") return true;
  if (cfg.mode === "meta") return false;
  if (isAdmin(user)) return true;
  if (cfg.mode === "admin") return false;
  return parseInt(createHash("sha256").update(`ai:${user.uid}`).digest("hex").slice(0, 8), 16) % 100 < cfg.percent;
}

/** The cheap model for background work (memory, summaries) and the chat driver. */
export function driverModel(claude: boolean): string {
  return claude ? DRIVER_MODEL : resolveChatModel(process.env.META_MODEL, DEFAULT_CHAT_MODEL);
}
