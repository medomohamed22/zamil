import { memo, useEffect, useState } from "react";
import { Share, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import type { ChatMessage } from "@/lib/agents";
import { engineLabel } from "@/lib/ai/models";
import { displayed } from "@/lib/client/chatState";
import { alignFor, textDir, useLang, useT } from "~/lib/i18n";
import { track } from "~/lib/track";
import { haptic } from "~/native/haptics";
import { useLive } from "~/store/live";
import { regenerate } from "~/store/send";
import { useChats } from "~/store/chats";
import { Icon, type IconName } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { toast } from "~/ui/Toast";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";
import { DraftCard } from "./DraftCard";
import { FeedbackSheet } from "./FeedbackSheet";
import { Markdown } from "./Markdown";
import { kindOf, StudioWeb } from "./StudioWeb";
import { FileCard, ImageGrid } from "./Media";
import { PendingImage } from "./PendingImage";
import { SpaceCards } from "./SpaceCards";
import { TodoList, ToolSteps } from "./ToolSteps";

/** Three dots while Zamil is thinking. */
export function TypingDots() {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 5, paddingVertical: 10 }}>
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 160} color={c.muted} />
      ))}
    </View>
  );
}
function Dot({ delay, color }: { delay: number; color: string }) {
  const v = useSharedValue(0.3);
  useEffect(() => {
    v.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 380 }), withTiming(0.3, { duration: 380 })), -1));
  }, [v, delay]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 2 }] }));
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }, style]} />;
}

/** No entering or layout animations inside: the list reuses its rows, and they could stay invisible. */
export const MessageRow = memo(function MessageRow({
  message,
  isLast,
  onEdit,
  onSuggestion,
}: {
  message: ChatMessage;
  isLast: boolean;
  onEdit: (m: ChatMessage) => void;
  onSuggestion: (text: string) => void;
}) {
  return message.role === "user" ? <UserBubble message={message} onEdit={onEdit} /> : <AgentMessage message={displayed(message)} isLast={isLast} onSuggestion={onSuggestion} />;
});

function UserBubble({ message, onEdit }: { message: ChatMessage; onEdit: (m: ChatMessage) => void }) {
  const c = useColors();
  const lang = useLang();
  const t = useT();
  const text = message.text ?? "";
  const photos = (message.attachments ?? []).filter((a) => a.mime.startsWith("image/") && a.dataUrl);
  const docs = (message.attachments ?? []).filter((a) => !a.mime.startsWith("image/") || !a.dataUrl);
  return (
    <View style={{ alignItems: "flex-end", marginVertical: 8, direction: "ltr" }}>
      {photos.length > 0 && (
        <View style={{ flexDirection: "row", gap: 6, marginBottom: 6, flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "85%" }}>
          {photos.map((p) => (
            <Image key={p.id} source={{ uri: p.dataUrl }} style={{ width: 120, height: 120, borderRadius: radius.lg }} contentFit="cover" />
          ))}
        </View>
      )}
      {docs.map((d) => (
        <View key={d.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: 8, marginBottom: 6, maxWidth: "85%" }}>
          <Icon name="file" size={16} color={c.text} />
          <Txt size={13} weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>
            {d.name}
          </Txt>
        </View>
      ))}
      {text ? (
        <Press
          scaleTo={0.99}
          haptics={false}
          onLongPress={async () => {
            haptic.select();
            await Clipboard.setStringAsync(text);
            toast(t("copied"), { label: t("edit"), run: () => onEdit(message) });
          }}
          style={{ maxWidth: "85%", backgroundColor: c.invBg, borderRadius: radius.xl, borderBottomRightRadius: 6, paddingHorizontal: 16, paddingVertical: 11 }}
        >
          <Txt size={15} color={c.invText} style={{ writingDirection: textDir(text, lang), textAlign: alignFor(textDir(text, lang), false) }} selectable>
            {text}
          </Txt>
        </Press>
      ) : null}
    </View>
  );
}

/** The words of a reply. While it is written this is the only part of the app that listens to every word. */
function ReplyText({ message: m }: { message: ChatMessage }) {
  const now = useLive((s) => (s.id === m.id ? s.text : ""));
  return <Markdown text={m.streaming && now ? now : (m.text ?? now)} sources={m.sources} live={!!m.streaming} />;
}

function AgentMessage({ message: m, isLast, onSuggestion }: { message: ChatMessage; isLast: boolean; onSuggestion: (text: string) => void }) {
  const c = useColors();
  const t = useT();
  const live = !!m.streaming;
  // Whether words have started: changes once, not with every word.
  const started = useLive((s) => s.id === m.id && s.text !== "");
  const empty = live && !started && !m.text && !m.pendingImages?.length && !m.images?.length;
  return (
    <View style={{ marginVertical: 10 }}>
      {m.added?.map((a, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surface2, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 6 }}>
          <Icon name={a.ok ? "check" : "clock"} size={14} color={c.text} />
          <Txt size={13.5} style={{ flexShrink: 1 }}>
            {`${t(a.ok ? "steerAdded" : "steerWaiting")}: ${a.text}`}
          </Txt>
        </View>
      ))}
      {m.task ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: 10, marginBottom: 6 }}>
          <Icon name={m.task.status === "done" ? "check" : m.task.status === "failed" ? "alert" : "clock"} size={16} color={c.text} />
          <Txt size={14} weight={600} style={{ flexShrink: 1 }}>
            {m.task.title}
          </Txt>
        </View>
      ) : null}
      {m.steps?.length ? <ToolSteps steps={m.steps} live={live} /> : null}
      {m.todos?.length ? <TodoList todos={m.todos} /> : null}
      {empty && !m.steps?.length ? <TypingDots /> : null}
      {started || m.text ? <ReplyText message={m} /> : null}
      {m.draft ? <DraftCard draft={m.draft} /> : null}
      {m.pendingImages?.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
          {m.pendingImages.map((p, _i, all) => (
            <PendingImage key={p.id} half={all.length > 1} />
          ))}
        </View>
      ) : null}
      {m.images?.length ? <ImageGrid images={m.images.filter((i) => i.url)} /> : null}
      {m.files?.map((f) => {
        const kind = kindOf(f);
        // The newest message opens its studio cards by itself.
        return (
          <View key={f.name + f.size + (f.spec ?? "")}>
            {kind ? <StudioWeb card={{ what: kind, file: f }} open={isLast && kind !== "app"} /> : null}
            {!kind || kind === "app" ? <FileCard file={f} /> : null}
          </View>
        );
      })}
      {!live && m.space?.length ? <SpaceCards cards={m.space} /> : null}
      {m.approvals?.map((a) => (
        <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
          <Icon
            name={a.status === "approved" ? "check" : a.status === "pending" ? "clock" : a.status === "denied" ? "close" : "alert"}
            size={15}
            color={a.status === "approved" ? c.success : a.status === "pending" ? c.muted : c.danger}
          />
          <Txt size={13} muted>
            {a.status === "pending" ? t("approvalWaiting") : a.status === "approved" ? t("approved") : a.status === "denied" ? t("denied") : a.status === "expired" ? t("approvalExpired") : t("approvalFailed")}
            {a.actions.length ? ` · ${a.actions.join(", ")}` : ""}
          </Txt>
        </View>
      ))}
      {m.memoryNotes?.map((n, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}>
          <Icon name="brain" size={14} color={c.muted} />
          <Txt size={12.5} muted numberOfLines={1} style={{ flexShrink: 1 }}>
            {n.action === "saved" ? t("memorySaved") : t("memoryForgot")}
            {n.text ? `: ${n.text}` : ""}
          </Txt>
        </View>
      ))}
      {!live && m.text ? <ReplyActions message={m} canRegenerate={isLast} /> : null}
      {!live && m.usage?.cost ? (
        // Owner only: the server sends the cost to no one else.
        <Txt size={11.5} muted style={{ writingDirection: "ltr", marginTop: 2 }}>
          {`In ${m.usage.cost.lines.reduce((n, l) => n + (l.input ?? 0), 0)} · Out ${m.usage.cost.lines.reduce((n, l) => n + (l.output ?? 0), 0)} · $${(m.usage.cost.micros / 1_000_000).toFixed(5)}`}
        </Txt>
      ) : null}
      {!live && isLast && m.suggestions?.length ? (
        <View style={{ gap: 8, marginTop: 10 }}>
          {m.suggestions.slice(0, 3).map((sg) => (
            <Press key={sg} onPress={() => onSuggestion(sg)} style={{ alignSelf: "flex-start", borderWidth: 1, borderColor: c.borderStrong, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
              <Txt size={14} weight={500}>
                {sg}
              </Txt>
            </Press>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ReplyActions({ message: m, canRegenerate }: { message: ChatMessage; canRegenerate: boolean }) {
  const c = useColors();
  const t = useT();
  const chatId = useChats((s) => s.activeId);
  const updateMessage = useChats((s) => s.updateMessage);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);
  const act = (icon: IconName, label: string, run: () => void, active?: boolean) => (
    <Press key={label} onPress={run} accessibilityLabel={label} hitSlop={6} style={{ width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17 }}>
      <Icon name={icon} size={17} color={active ? c.text : c.muted} strokeWidth={active ? 2.2 : 1.8} />
    </Press>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2, marginTop: 6, marginStart: -8 }}>
      {asking ? <FeedbackSheet message={m} onClose={() => setAsking(false)} /> : null}
      {act(copied ? "check" : "copy", t("copy"), async () => {
        await Clipboard.setStringAsync(m.text ?? "");
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })}
      {act("thumb-up", t("like"), () => {
        if (!chatId) return;
        if (m.feedback !== "like") track("liked");
        updateMessage(chatId, m.id, { feedback: m.feedback === "like" ? undefined : "like" });
      }, m.feedback === "like")}
      {act("thumb-down", t("dislike"), () => {
        if (!chatId) return;
        if (m.feedback !== "dislike") {
          track("disliked");
          setAsking(true);
        }
        updateMessage(chatId, m.id, { feedback: m.feedback === "dislike" ? undefined : "dislike" });
      }, m.feedback === "dislike")}
      {act("share", t("share"), () => void Share.share({ message: m.text ?? "" }))}
      {canRegenerate && act("refresh", t("regenerate"), () => void regenerate(m.id))}
      {m.usage?.cost && engineLabel(m.usage.expert ?? m.usage.model) ? (
        <Txt size={11.5} muted style={{ marginStart: 6 }}>
          {engineLabel(m.usage.expert ?? m.usage.model)}
        </Txt>
      ) : null}
    </View>
  );
}
