/**
 * A reply the server finished after the Android app disconnected (the phone
 * left the app): saved into the cloud copy of the chat, then a notification.
 * The app picks it up on its next sync (the newer chat wins).
 */
import { randomBytes } from "node:crypto";
import type { ChatConversation, ChatMessage } from "@/lib/agents";
import type { AgentReply, ChatTurn } from "@/lib/agent/types";
import { replyPatch, titleFrom } from "@/lib/client/chatState";
import { chatCaps, piDb } from "./pi";
import { pushToUsers } from "./push";

function turnText(t: ChatTurn | undefined): string {
  if (!t) return "";
  const raw = typeof t.content === "string" ? t.content : t.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
  return raw.replace(/<document[\s\S]*?<\/document>/g, "").trim();
}

export async function saveDetachedReply(uid: string, body: Record<string, unknown>, turns: ChatTurn[], reply: AgentReply): Promise<void> {
  const chatId = typeof body.chatId === "string" ? body.chatId.slice(0, 80) : null;
  if (!chatId) return;
  try {
    const now = Date.now();
    const lastUser = [...turns].reverse().find((t) => t.role === "user");
    const userText = turnText(lastUser);
    const { streaming: _s, activeTool: _a, ...patch } = replyPatch(reply);
    void _s;
    void _a;
    const agent: ChatMessage = {
      id: `srv_${randomBytes(8).toString("hex")}`,
      role: "agent",
      ...patch,
      // Stored files keep their link; inline bytes are too big for the chat copy.
      files: patch.files?.filter((f) => f.url).map((f) => ({ ...f, base64: "" })),
      images: patch.images?.filter((i) => i.url.startsWith("https://")),
      createdAt: now,
    };
    const existing = await piDb<ChatConversation | null>("chat_get", { uid, id: chatId }).catch(() => null);
    const userMsg: ChatMessage | null =
      lastUser?.id && !existing?.messages.some((m) => m.id === lastUser.id) ? { id: lastUser.id, role: "user", text: userText, createdAt: now - 1 } : null;
    const chat: ChatConversation = existing
      ? {
          ...existing,
          // Drop a half-finished copy of this reply if the phone saved one.
          messages: [...existing.messages.filter((m) => !(m.role === "agent" && m.error && m.createdAt > now - 600_000)), ...(userMsg ? [userMsg] : []), agent],
          ...(reply.summary ? { summary: reply.summary } : {}),
          updatedAt: now,
        }
      : { id: chatId, title: titleFrom(userText) || "Zamil", messages: [...(userMsg ? [userMsg] : []), agent], createdAt: now, updatedAt: now };
    await piDb("chats_push", { uid, chats: [chat], caps: chatCaps() });
    const preview = (reply.text || "").replace(/[#*_`>[\]]/g, "").slice(0, 160);
    await pushToUsers([uid], {
      title: { en: chat.title || "Zamil", ar: chat.title || "زميل" },
      body: { en: preview || "Your reply is ready.", ar: preview || "الرد جاهز." },
      channel: "replies",
      data: { chatId },
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "detached_save_failed", error: err instanceof Error ? err.message.slice(0, 200) : String(err) }));
  }
}
