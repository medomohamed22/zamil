/** The test edition's models and rules, for both the server and the pages. */
export const BETA_MODELS = {
  ember: { name: "Muse Ember", perMessage: 0.0012 },
  haiku: { name: "Claude Haiku 5.5", perMessage: 0.0026 },
  spark: { name: "Muse Spark", perMessage: 0.02 },
  sonnet: { name: "Claude Sonnet 5.6", perMessage: 0.04 },
  opus: { name: "Claude Opus 5.6", perMessage: 0.08 },
} as const;
export type BetaModel = keyof typeof BETA_MODELS;
export const BETA_MODEL_KEYS = Object.keys(BETA_MODELS) as BetaModel[];
export const isBetaModel = (v: unknown): v is BetaModel => typeof v === "string" && Object.hasOwn(BETA_MODELS, v);

export const LOGIN_RULE = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
export const PASSWORD_MIN = 10;

/** Why work stopped for this person; null = go on. */
export type BetaStop = "none" | "disabled" | "expired" | "limit" | "daily" | "total";

/** What one person may still do (money in micro-dollars). */
export interface BetaState {
  limit: number;
  spent: number;
  models: string[];
  hide: boolean;
  stop: BetaStop | null;
  /** The most the next piece of work may cost. */
  room: number;
}

/** What the person's own pages get. */
export interface BetaMe {
  limit: number;
  spent: number;
  stop: BetaStop | null;
  models: { key: string; name: string }[];
}

export interface BetaAccount {
  uid: string;
  login: string;
  owner: boolean;
  must_change: boolean;
  disabled: boolean;
  expires_at: string | null;
  limit: number;
  spent: number;
  models: string[];
  hide: boolean;
  note: string;
  last_login: string | null;
  created_at: string;
}
