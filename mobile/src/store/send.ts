import { fetch as expoFetch } from "expo/fetch";
import type { Attachment, ChatMessage, ReplyVersion } from "@/lib/agents";
import type { AgentErrorCode, AgentEvent, AgentReply } from "@/lib/agent/types";
import {
  afterSummary,
  errorKey,
  fileRefsForApi,
  imageRefsForApi,
  messagesForApi,
  replyPatch,
  titleFrom,
  uid,
  upsertStep,
  visibleText,
  type ApiOutMessage,
} from "@/lib/client/chatState";
import { applyMemoryOps, memoriesFor, type MemoryOps } from "@/lib/client/memory";
import { projectForApi } from "@/lib/client/projects";
import { answerTool, studioCaps } from "~/native/studio";
import { api } from "~/lib/api";
import { API_BASE } from "~/lib/config";
import { tr, useLangStore } from "~/lib/i18n";
import { fileToDataUrl } from "~/lib/media";
import { authHeader } from "~/lib/session";
import { haptic } from "~/native/haptics";
import { replyFinished } from "~/native/notify";
import { track } from "~/lib/track";
import { endLive, setLive } from "./live";
import { useChats } from "./chats";

export type ToolHint = "image" | "search" | "file" | "study" | "video" | "code" | "deep";
type Rewrite = "shorter" | "longer" | "simpler" | "smarter";

let controller: AbortController | null = null;
let currentRun: string | null = null;
let running: { chatId: string; agentId: string } | null = null;

const s = () => useChats.getState();
const lang = () => useLangStore.getState().lang;

/** Send a message in the open chat (a new chat if none is open). */
export async function sendMessage(text: string, attachments?: Attachment[], toolHint?: ToolHint, intoChat?: string) {
  if (s().sendingId) return;
  let chatId = intoChat ?? s().activeId;
  if (!chatId) chatId = s().newChat();
  const chat = s().chats.find((c) => c.id === chatId)!;
  const userMsg: ChatMessage = {
    id: uid(),
    role: "user",
    text,
    createdAt: Date.now(),
    ...(attachments?.length ? { attachments } : {}),
  };
  const history = messagesForApi(withInlinePhotos([...chat.messages, userMsg]));
  const title = titleFrom(text || attachments?.[0]?.name || "");
  s().updateChat(chatId, (c) => ({ ...c, title: c.title || title, messages: [...c.messages, userMsg], updatedAt: Date.now() }));
  haptic.send();
  await executeTurn(chatId, history, { toolHint });
}

/** Ask again for the last reply (keeps the earlier answer as a version). */
export async function regenerate(agentMsgId: string, rewrite?: Rewrite) {
  const chatId = s().activeId;
  if (!chatId || s().sendingId) return;
  const chat = s().chats.find((c) => c.id === chatId)!;
  const idx = chat.messages.findIndex((m) => m.id === agentMsgId);
  if (idx < 0) return;
  const old = chat.messages[idx];
  const before = chat.messages.slice(0, idx);
  const versions: ReplyVersion[] = [...(old.versions ?? []), { text: old.text ?? "", images: old.images, files: old.files, sources: old.sources, createdAt: old.createdAt } as ReplyVersion];
  s().updateChat(chatId, (c) => ({ ...c, messages: before, updatedAt: Date.now() }));
  await executeTurn(chatId, messagesForApi(withInlinePhotos(before)), { regenerate: !rewrite, rewrite, previous: old.text, versions });
}

/** Edit a sent message: the conversation continues from the edited text. */
export async function editAndResend(userMsgId: string, text: string) {
  const chatId = s().activeId;
  if (!chatId || s().sendingId) return;
  const chat = s().chats.find((c) => c.id === chatId)!;
  const idx = chat.messages.findIndex((m) => m.id === userMsgId);
  if (idx < 0) return;
  const edited: ChatMessage = { ...chat.messages[idx], text, createdAt: Date.now() };
  const msgs = [...chat.messages.slice(0, idx), edited];
  s().updateChat(chatId, (c) => ({ ...c, messages: msgs, updatedAt: Date.now() }));
  await executeTurn(chatId, messagesForApi(withInlinePhotos(msgs)), {});
}

/** Add to, or correct, the reply that is running now. If it arrives too late it goes out as the next message. */
export function steerReply(text: string) {
  if (!currentRun || !running) return;
  s().updateMessage(running.chatId, running.agentId, (m) => ({ added: [...(m.added ?? []), { text, ok: false }] }));
  haptic.send();
  void api("/api/ai/steer", { runId: currentRun, text }).catch(() => {});
}

/** Stop: tell the server first (it keeps app replies going if the phone disconnects), then hang up. */
export function stopReply() {
  if (currentRun) track("stopped");
  if (currentRun) void api("/api/ai/stop", { runId: currentRun }).catch(() => {});
  controller?.abort();
}

function deviceTz(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** Photos kept as files on the phone go to the server as data URLs again. */
function withInlinePhotos(msgs: ChatMessage[]): ChatMessage[] {
  return msgs.map((m) =>
    m.attachments?.some((a) => a.dataUrl?.startsWith("file:"))
      ? { ...m, attachments: m.attachments.map((a) => (a.dataUrl?.startsWith("file:") ? { ...a, dataUrl: fileToDataUrl(a.dataUrl, "image/jpeg") ?? undefined } : a)) }
      : m,
  );
}

function imageRefs(msgs: ChatMessage[]) {
  return imageRefsForApi(msgs)
    .map((r) => (r.url.startsWith("file:") ? { ...r, url: fileToDataUrl(r.url) ?? "" } : r))
    .filter((r) => r.url);
}

async function executeTurn(
  chatId: string,
  history: ApiOutMessage[],
  opts: { regenerate?: boolean; toolHint?: ToolHint; rewrite?: Rewrite; previous?: string; versions?: ReplyVersion[] },
) {
  const agentId = uid();
  s().updateChat(chatId, (c) => ({
    ...c,
    updatedAt: Date.now(),
    messages: [
      ...c.messages,
      { id: agentId, role: "agent", text: "", streaming: true, createdAt: Date.now(), ...(opts.versions?.length ? { versions: opts.versions.slice(-9) } : {}) },
    ],
  }));
  const ctrl = new AbortController();
  controller = ctrl;
  const runId = uid().replace(/[^\w-]/g, "").padEnd(12, "0").slice(0, 40);
  currentRun = runId;
  running = { chatId, agentId };
  s().setSending(chatId);
  const st = s();
  const chat = st.chats.find((c) => c.id === chatId)!;
  const isTemp = chat.temporary === true;
  const memoryOn = st.memoryOn && !isTemp;
  const last = history[history.length - 1];
  const question = typeof last?.content === "string" ? last.content : (last?.content ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ");
  const project = projectForApi(st.projects.find((p) => p.id === chat.projectId), question.replace(/<document[\s\S]*?<\/document>/g, " ").slice(0, 2000));
  const update = (patch: Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>)) => s().updateMessage(chatId, agentId, patch);
  const fail = (code?: AgentErrorCode) =>
    update((m) => ({
      text: m.text && m.text.trim() !== "" ? `${m.text}\n\n⚠️ ${tr(lang(), errorKey(code))}` : tr(lang(), errorKey(code)),
      error: true,
    }));
  let finished = false;
  try {
    const res = await expoFetch(`${API_BASE}/api/ai/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...authHeader() },
      body: JSON.stringify({
        messages: afterSummary(history, chat.summary),
        ...(chat.summary ? { summary: chat.summary.text } : {}),
        chatId,
        ...(chat.toolGroups?.length ? { toolGroups: chat.toolGroups } : {}),
        ...(opts.regenerate ? { regenerate: true } : {}),
        ...(opts.toolHint ? { toolHint: opts.toolHint } : {}),
        ...(project ? { project } : {}),
        ...(opts.rewrite ? { rewrite: opts.rewrite, previous: opts.previous } : {}),
        imageRefs: imageRefs(chat.messages),
        fileRefs: fileRefsForApi(chat.messages),
        ...(chat.compactNext ? { compact: true } : {}),
        memory: memoryOn,
        ...(chat.messages.slice(-6).some((m) => m.approvals?.length || m.steps?.some((x) => x.name.startsWith("COMPOSIO_"))) ? { appsContext: true } : {}),
        ...(memoryOn ? { memories: memoriesFor(st.memories, chat.projectId) } : {}),
        stream: true,
        client: "android",
        runId,
        steer: true,
        caps: [...studioCaps(), "draft"],
        ...(chat.assistant ? { assistantId: chat.assistant.id } : {}),
        tz: deviceTz(),
      }),
      signal: ctrl.signal,
    });
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.includes("text/event-stream") && res.body) {
      finished = await consume(res.body, chatId, agentId);
      if (finished && memoryOn) setTimeout(() => void autoMemory(chatId, agentId), 300);
    } else {
      const data = (await res.json().catch(() => ({}))) as { error?: string; tier?: string; limit?: number };
      if (data.error === "auth_required") {
        update({ text: tr(lang(), "authExpired"), error: true, quota: "guest" });
      } else if (data.error === "trial_over" || data.error === "trial_too_long") {
        update({ text: tr(lang(), data.error === "trial_over" ? "trialOver" : "trialTooLong").replace("{n}", String(data.limit ?? "")), error: true, quota: "user" });
      } else if (data.error === "budget_reached") {
        update({ text: tr(lang(), "budgetReached"), error: true, quota: data.tier === "pro" ? "pro" : "user" });
      } else if (data.error === "quota_exceeded") {
        update({ text: tr(lang(), data.tier === "pro" ? "quotaPro" : "quotaUser").replace("{n}", String(data.limit ?? "")), error: true, quota: data.tier === "pro" ? "pro" : "user" });
      } else {
        fail(res.status === 429 ? "rate_limited" : res.status === 413 ? "too_large" : (data.error as AgentErrorCode | undefined));
      }
    }
  } catch (err) {
    if (!ctrl.signal.aborted) fail((err as { code?: AgentErrorCode }).code);
  } finally {
    if (controller === ctrl) controller = null;
    if (currentRun === runId) {
      currentRun = null;
      running = null;
    }
    s().setSending(null);
    const late = (s().chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === agentId)?.added ?? []).filter((a) => !a.ok).map((a) => a.text);
    update((m) => ({
      ...(late.length ? { added: m.added?.filter((a) => a.ok) } : {}),
      streaming: false,
      activeTool: undefined,
      pendingImages: undefined,
      steps: m.steps?.map((x) => (x.status === "running" ? { ...x, status: "error" as const } : x)),
    }));
    // Only now: the finished text is already in the chat, so nothing blinks.
    endLive();
    if (finished) {
      haptic.success();
      const m = s().chats.find((c) => c.id === chatId)?.messages.find((x) => x.id === agentId);
      replyFinished(chatId, chat.title || titleFrom(question), visibleText(m?.text ?? ""));
    } else if (!ctrl.signal.aborted) haptic.warn();
    // Into its own chat, even if another one is open by now.
    if (late.length) setTimeout(() => s().chats.some((c) => c.id === chatId) && void sendMessage(late.join("\n"), undefined, undefined, chatId), 200);
  }
}

/** Read the server's event stream into the reply; text is revealed smoothly (~12 times a second: smooth to read, and light on the phone). */
async function consume(body: ReadableStream<Uint8Array>, chatId: string, agentId: string): Promise<boolean> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const update = (patch: Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>)) => s().updateMessage(chatId, agentId, patch);
  let buf = "";
  let text = "";
  let shown = 0;
  let done = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const pump = () => {
    const target = visibleText(text);
    if (shown >= target.length) return;
    let next = Math.min(target.length, shown + Math.max(4, Math.ceil((target.length - shown) / 4)));
    const code = target.charCodeAt(next - 1);
    if (code >= 0xd800 && code <= 0xdbff && next < target.length) next += 1;
    shown = next;
    setLive(agentId, target.slice(0, shown));
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const handle = (event: AgentEvent) => {
    switch (event.type) {
      case "delta":
        text += event.text;
        if (!timer) timer = setInterval(pump, 80);
        break;
      case "tool":
        update((m) => {
          const steps = upsertStep(m.steps, event.step);
          const running = steps.filter((x) => x.status === "running");
          return { steps, activeTool: running.length ? running[running.length - 1].name : undefined };
        });
        break;
      case "approval": {
        const card = { ...event.approval, at: Date.now() };
        update((m) => ({ approvals: [...(m.approvals ?? []).filter((a) => a.id !== card.id), card] }));
        haptic.warn();
        break;
      }
      case "memory": {
        const change = event.change;
        const forgotten = change.action === "forgot" ? s().memories.find((x) => x.id === change.id)?.text : undefined;
        update((m) => ({
          memoryNotes: [
            ...(m.memoryNotes ?? []),
            change.action === "saved" ? { action: "saved" as const, text: change.item.text } : { action: "forgot" as const, text: forgotten ?? "" },
          ],
        }));
        s().setMemories((prev) => (change.action === "saved" ? [...prev.filter((x) => x.id !== change.item.id), change.item] : prev.filter((x) => x.id !== change.id)));
        break;
      }
      case "steered": {
        const left = [...event.texts];
        update((m) => ({
          added: m.added?.map((a) => {
            const i = a.ok ? -1 : left.indexOf(a.text);
            if (i < 0) return a;
            left.splice(i, 1);
            return { ...a, ok: true };
          }),
        }));
        break;
      }
      case "client_tool":
        void answerTool(event, chatId);
        break;
      case "todos":
        update({ todos: event.todos });
        break;
      case "image_pending":
        update((m) => ({ pendingImages: [...(m.pendingImages ?? []), { id: event.id, width: event.width, height: event.height }] }));
        break;
      case "image":
        update((m) => ({
          images: [...(m.images ?? []).filter((i) => i.id !== event.image.id), event.image],
          pendingImages: (m.pendingImages ?? []).filter((p) => p.id !== event.image.id),
        }));
        break;
      case "done":
        stop();
        applyDone(chatId, agentId, event.reply);
        done = true;
        break;
      case "error":
        throw Object.assign(new Error(event.message), { code: event.code });
      default:
        break; // video events: video is off in Zamil for now.
    }
  };
  try {
    for (;;) {
      let idle: ReturnType<typeof setTimeout> | undefined;
      const { done: end, value } = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          idle = setTimeout(() => reject(Object.assign(new Error("stalled"), { code: "upstream_error" })), 120_000);
        }),
      ]).finally(() => clearTimeout(idle));
      if (end) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of raw.split("\n")) {
          const tline = line.trim();
          if (!tline.startsWith("data:")) continue;
          let event: AgentEvent;
          try {
            event = JSON.parse(tline.slice(5).trim()) as AgentEvent;
          } catch {
            continue;
          }
          handle(event);
        }
      }
    }
  } catch (err) {
    void reader.cancel().catch(() => {});
    throw err;
  } finally {
    if (!done) {
      stop();
      if (text) update({ text: visibleText(text) });
    }
  }
  return done;
}

function applyDone(chatId: string, agentId: string, reply: AgentReply) {
  s().updateMessage(chatId, agentId, (m) => ({ ...replyPatch(reply), videos: m.videos }));
  const summary = reply.summary;
  const groups = reply.toolGroups;
  const context = reply.context;
  if (summary || groups?.length || context) {
    s().updateChat(chatId, (c) => ({
      ...c,
      ...(summary ? { summary, compactNext: undefined } : {}),
      ...(context ? { context } : {}),
      ...(groups?.length ? { toolGroups: [...(c.toolGroups ?? []).filter((g) => !groups.includes(g)), ...groups].slice(-4) } : {}),
    }));
  }
}

/** After a reply, let Zamil note lasting facts about the user (silent). */
async function autoMemory(chatId: string, agentId: string) {
  const chat = s().chats.find((c) => c.id === chatId);
  if (!chat) return;
  const i = chat.messages.findIndex((m) => m.id === agentId);
  const reply = chat.messages[i];
  const user = chat.messages.slice(0, i).reverse().find((m) => m.role === "user");
  if (!reply?.text || reply.error || !user?.text) return;
  const project = s().projects.find((p) => p.id === chat.projectId);
  const userTurns = chat.messages.filter((m) => m.role === "user").length;
  const ops = await api<MemoryOps>("/api/ai/memory", {
    user: user.text,
    assistant: reply.text,
    memories: memoriesFor(s().memories, chat.projectId),
    ...(project ? { project: { name: project.name } } : {}),
    force: userTurns % 6 === 0,
  }).catch(() => null);
  if (!ops || ops.add.length + ops.update.length + ops.remove.length === 0) return;
  const { memories, notes } = applyMemoryOps(s().memories, ops, chat.projectId);
  s().setMemories(() => memories);
  if (notes.length) s().updateMessage(chatId, agentId, (m) => ({ memoryNotes: [...(m.memoryNotes ?? []), ...notes] }));
}
