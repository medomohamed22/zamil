/** Accounts, passwords and models of the test edition (see lib/edition). */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { claudeReady } from "@/lib/ai/config";
import { baseUrlFromEnv, listChatModels } from "@/lib/meta/client";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/meta/models";
import { BETA_MODELS, isBetaEffort, isBetaModel, type BetaEffort, type BetaMe, type BetaModel, type BetaState } from "@/lib/beta";
import { isBeta } from "@/lib/edition";
import { betaDb, piDb } from "./pi";

/* ------------------------------ Passwords ------------------------------ */

const derive = promisify(scrypt) as (password: string, salt: Buffer, size: number, o: { N: number; r: number; p: number }) => Promise<Buffer>;
const COST = { N: 16_384, r: 8, p: 5 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `s1$${salt.toString("base64url")}$${(await derive(password.normalize("NFKC"), salt, 32, COST)).toString("base64url")}`;
}

/** hash null = no such account: the same work is done, so the answer takes as long. */
export async function checkPassword(password: string, hash: string | null): Promise<boolean> {
  const [kind, salt, key] = (hash ?? "s1$AAAAAAAAAAAAAAAAAAAAAA$").split("$");
  const got = await derive(password.normalize("NFKC"), Buffer.from(salt ?? "", "base64url"), 32, COST);
  const want = Buffer.from(key ?? "", "base64url");
  return hash !== null && kind === "s1" && want.length === got.length && timingSafeEqual(got, want);
}

/** A first password that is easy to read out: no 0/o, 1/l/i. */
export function firstPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
}

/* ------------------------------ Models ------------------------------ */

let spark: { id: string; at: number } | null = null;
/** Meta's newest Muse Spark by its exact id, asked for once an hour. */
async function sparkId(): Promise<string | null> {
  if (spark && Date.now() - spark.at < 3_600_000) return spark.id;
  try {
    const ids = await listChatModels({ apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() });
    const id = ids.filter((x) => /^muse-spark-\d+(\.\d+)*$/.test(x)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
    if (id) spark = { id, at: Date.now() };
  } catch {
    // Keep the last one we knew.
  }
  return spark?.id ?? null;
}

async function modelId(key: BetaModel): Promise<string | null> {
  if (key === "ember") return resolveChatModel(process.env.META_MODEL, DEFAULT_CHAT_MODEL);
  if (key === "spark") return sparkId();
  return claudeReady() ? { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-6", opus: "claude-opus-5-6" }[key] : null;
}

/** The person's models in an order of their own, so "Model A" isn't the same model for everyone. */
function ordered(uid: string, s: Pick<BetaState, "models" | "hide">): BetaModel[] {
  const mine = s.models.filter(isBetaModel);
  const mark = (k: string) => createHash("sha256").update(`${uid}:${k}`).digest("hex");
  return s.hide ? mine.sort((a, b) => (mark(a) < mark(b) ? -1 : 1)) : mine;
}
const publicKey = (s: Pick<BetaState, "hide">, k: BetaModel, i: number) => (s.hide ? `m${i + 1}` : k);

/** What the model picker shows: real names, or letters when the owner hides them. */
export function modelChoices(uid: string, s: Pick<BetaState, "models" | "hide">): BetaMe["models"] {
  return ordered(uid, s).map((k, i) => ({ key: publicKey(s, k, i), name: s.hide ? String.fromCharCode(65 + i) : BETA_MODELS[k].name }));
}

/** The model to answer with: the one asked for if allowed, else the first that is available. Null = none is. */
export async function pickModel(uid: string, s: Pick<BetaState, "models" | "hide" | "efforts">, asked: unknown): Promise<{ key: string; id: string; effort?: BetaEffort } | null> {
  const all = ordered(uid, s).map((k, i) => ({ k, key: publicKey(s, k, i) }));
  const first = all.find((x) => x.key === asked);
  // Someone who chose a model gets that one or an error, never another one unannounced.
  for (const x of first ? [first] : all) {
    const id = await modelId(x.k);
    const effort = s.efforts?.[x.k];
    if (id) return { key: x.key, id, ...(isBetaEffort(effort) ? { effort } : {}) };
  }
  return null;
}

const CHOICE = (uid: string) => `beta:model:${uid}`;
/** Background work has no picker: it uses the model of the last chat message. */
export const rememberModel = (uid: string, key: string) => piDb("kv_put", { key: CHOICE(uid), value: { key } }).catch(() => undefined);
export async function lastModel(uid: string): Promise<string | undefined> {
  return (await piDb<{ value?: { key?: string } } | null>("kv_get", { key: CHOICE(uid) }).catch(() => null))?.value?.key;
}

/* ------------------------------ Money ------------------------------ */

/** One reply may cost this much at most, one background job twice that; never more than what is left. */
export const betaCap = (s: BetaState | undefined, job = false): number => Math.max(1, Math.min(job ? 1_000_000 : 500_000, s?.room ?? 0));

/** For the small helpers around the chat (memory, drafts): has this person's money run out? Always false in the Pi edition. */
export async function spentOut(uid: string): Promise<boolean> {
  if (!isBeta()) return false;
  const s = await betaDb<BetaState>("state", { uid }).catch(() => null);
  return !s || s.stop !== null;
}
