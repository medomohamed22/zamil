/** One entry point for a model call: the model's name decides who answers. */
import { streamClaude } from "@/lib/claude/client";
import { streamChat, type ChatStreamRequest, type ChatStreamResult, type MetaAuth, type Usage } from "@/lib/meta/client";
import { isClaude } from "./models";
import type { BilledTokens } from "@/lib/agent/types";
import { costMicros, costSplit, type TokenUse } from "./pricing";

export function aiChat(auth: MetaAuth, req: ChatStreamRequest): Promise<ChatStreamResult> {
  return isClaude(req.model) ? streamClaude(auth, req) : streamChat(auth, req);
}

const tokens = (u?: Usage): TokenUse => ({
  prompt: u?.prompt_tokens ?? 0,
  completion: u?.completion_tokens ?? 0,
  cached: u?.prompt_tokens_details?.cached_tokens ?? 0,
  cacheWrite: u?.prompt_tokens_details?.cache_write_tokens ?? 0,
  cacheWrite1h: u?.prompt_tokens_details?.cache_write_1h_tokens ?? 0,
});

export function usageMicros(model: string, u?: Usage): number {
  return costMicros(model, tokens(u));
}

/** What a call used, for the owner's per-reply bill. */
export function billed(model: string, u?: Usage): BilledTokens {
  const t = tokens(u);
  const c = costSplit(model, t);
  return { input: t.prompt, cached: t.cached, output: t.completion, inMicros: c.input, outMicros: c.output };
}
