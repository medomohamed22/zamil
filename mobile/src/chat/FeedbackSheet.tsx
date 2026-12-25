import { useEffect, useRef, useState } from "react";
import { Switch, View } from "react-native";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import type { ChatMessage } from "@/lib/agents";
import { FEEDBACK, replyText } from "@/lib/feedback";
import { api } from "~/lib/api";
import { isArabicText, useLang } from "~/lib/i18n";
import { useChats } from "~/store/chats";
import { Button } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Sheet, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { fonts, radius, useColors } from "~/ui/theme";

/** Why a reply was disliked. The message and reply are attached only if the person turns the switch on. */
export function FeedbackSheet({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const c = useColors();
  const lang = useLang();
  const s = FEEDBACK[lang];
  const sheet = useRef<SheetRef>(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [share, setShare] = useState(false);
  const [state, setState] = useState<"" | "sending" | "done" | "error">("");
  useEffect(() => sheet.current?.open(), []);
  const send = async () => {
    setState("sending");
    const { chats, activeId } = useChats.getState();
    const list = chats.find((x) => x.id === activeId)?.messages ?? [];
    const question = list.slice(0, list.findIndex((m) => m.id === message.id)).filter((m) => m.role === "user").at(-1)?.text;
    try {
      await api("/api/feedback", { reason, comment, share, tools: (message.steps ?? []).map((x) => x.name), client: "android", ...(share ? { question, answer: replyText(message) } : {}) });
      setState("done");
    } catch {
      setState("error");
    }
  };
  return (
    <Sheet ref={sheet} onClose={onClose}>
      <Txt size={18} weight={700} style={{ marginBottom: 12 }}>
        {s.title}
      </Txt>
      {state === "done" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 20 }}>
          <Icon name="check" size={20} color={c.text} />
          <Txt size={15} weight={600} style={{ flexShrink: 1 }}>
            {s.thanks}
          </Txt>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {s.reasons.map(([id, label]) => (
              <Press
                key={id}
                onPress={() => setReason(id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === id }}
                accessibilityLabel={label}
                style={{ minHeight: 42, justifyContent: "center", paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1, borderColor: reason === id ? c.invBg : c.borderStrong, backgroundColor: reason === id ? c.invBg : "transparent" }}
              >
                <Txt size={14} weight={600} color={reason === id ? c.invText : c.text}>
                  {label}
                </Txt>
              </Press>
            ))}
          </View>
          <BottomSheetTextInput
            value={comment}
            onChangeText={setComment}
            placeholder={s.comment}
            placeholderTextColor={c.muted}
            accessibilityLabel={s.comment}
            multiline
            maxLength={600}
            style={{ minHeight: 64, maxHeight: 120, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10, color: c.text, fontSize: 15, textAlignVertical: "top", textAlign: (comment ? isArabicText(comment) : lang === "ar") ? "right" : "left", fontFamily: (comment ? isArabicText(comment) : lang === "ar") ? fonts.arabic[400] : fonts.latin[400] }}
          />
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, backgroundColor: c.surface2, borderRadius: radius.lg, padding: 14 }}>
            <View style={{ flex: 1 }}>
              <Txt size={14.5} weight={600}>
                {s.share}
              </Txt>
              <Txt size={12} muted>
                {s.shareNote}
              </Txt>
            </View>
            <Switch value={share} onValueChange={setShare} accessibilityLabel={s.share} trackColor={{ false: c.borderStrong, true: c.text }} thumbColor={c.dark ? (share ? "#000000" : "#ffffff") : "#ffffff"} />
          </View>
          {state === "error" ? (
            <Txt size={13.5} color={c.danger}>
              {s.error}
            </Txt>
          ) : null}
          <Button label={state === "sending" ? s.sending : s.send} busy={state === "sending"} disabled={!reason} onPress={() => void send()} full />
        </View>
      )}
    </Sheet>
  );
}
