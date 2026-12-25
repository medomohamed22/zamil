/**
 * Which provider answers whom, changed live from the admin page (no deploy):
 *   meta    – everyone on Meta (the default)
 *   admin   – only the owner's account on Claude
 *   percent – that share of users on Claude (a user always gets the same side)
 *   all     – everyone on Claude
 * Claude is used only when ANTHROPIC_API_KEY is set, and Zamil falls back to
 * Meta by itself when Claude fails or the day's spending cap is reached.
 */
import { createHash } from "node:crypto";
import { piDb } from "@/lib/server/pi";
import { isAdminUsername } from "@/lib/admin";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/meta/models";
import { DRIVER_MODEL } from "./models";

export type AiMode = "meta" | "admin" | "percent" | "all";

export interface AiConfig {
  mode: AiMode;
  percent: number;
  /** How hard the driver thinks. Fixed per deployment: changing it per message would reset the cache. */
  effort: "low" | "medium";
  /** Whole-site spending per day (USD); past it, everyone uses the cheapest model. */
  dailyUsd: number;
  /** Meta's search is four times cheaper; Claude's is the backup. */
  search: "meta" | "claude";
}

export const DEFAULT_AI_CONFIG: AiConfig = { mode: "meta", percent: 10, effort: "low", dailyUsd: 10, search: "meta" };
const KEY = "ai:config";

export function parseAiConfig(raw: unknown): AiConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const d = DEFAULT_AI_CONFIG;
  return {
    mode: (["meta", "admin", "percent", "all"] as const).find((m) => m === r.mode) ?? d.mode,
    percent: Math.round(n(r.percent, d.percent, 0, 100)),
    effort: r.effort === "medium" ? "medium" : "low",
    dailyUsd: n(r.dailyUsd, d.dailyUsd, 0.1, 1000),
    search: r.search === "claude" ? "claude" : "meta",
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

export const claudeReady = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

export function usesClaude(cfg: AiConfig, user: { uid: string; username?: string | null }): boolean {
  if (!claudeReady()) return false;
  if (user.uid === "zz_qa_haiku") return true; // Temporary test account (api/qa/login).
  if (cfg.mode === "all") return true;
  if (cfg.mode === "meta") return false;
  if (isAdminUsername(user.username)) return true;
  if (cfg.mode === "admin") return false;
  return parseInt(createHash("sha256").update(`ai:${user.uid}`).digest("hex").slice(0, 8), 16) % 100 < cfg.percent;
}

/** The cheap model for background work (memory, summaries) and the chat driver. */
export function driverModel(claude: boolean): string {
  return claude ? DRIVER_MODEL : resolveChatModel(process.env.META_MODEL, DEFAULT_CHAT_MODEL);
}
