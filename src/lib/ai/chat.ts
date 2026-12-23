/** One entry point for a model call: the model's name decides who answers. */
import { streamClaude } from "@/lib/claude/client";
import { streamChat, type ChatStreamRequest, type ChatStreamResult, type MetaAuth, type Usage } from "@/lib/meta/client";
import { isClaude } from "./models";
import { costMicros } from "./pricing";

export function aiChat(auth: MetaAuth, req: ChatStreamRequest): Promise<ChatStreamResult> {
  return isClaude(req.model) ? streamClaude(auth, req) : streamChat(auth, req);
}

export function usageMicros(model: string, u?: Usage): number {
  return costMicros(model, {
    prompt: u?.prompt_tokens ?? 0,
    completion: u?.completion_tokens ?? 0,
    cached: u?.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWrite: u?.prompt_tokens_details?.cache_write_tokens ?? 0,
  });
}
