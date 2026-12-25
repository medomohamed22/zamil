import { memo, useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import type { PendingApproval } from "@/lib/agent/types";
import { useShallow } from "zustand/react/shallow";
import { api } from "~/lib/api";
import { alignFor, textDir, useLang } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { useChats } from "~/store/chats";
import { Button } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Sheet, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

const L = {
  en: { title: "Approve this action?", approve: "Approve", reject: "Reject", note: "Nothing is sent or changed unless you approve." },
  ar: { title: "توافق على هذه العملية؟", approve: "موافقة", reject: "رفض", note: "لن يُرسل أو يتغير أي شيء إلا إذا وافقت." },
};
const AR_LABELS: Record<string, string> = { To: "إلى", Cc: "نسخة", Bcc: "نسخة مخفية", Subject: "الموضوع", Message: "الرسالة", Text: "النص", Title: "العنوان", Details: "التفاصيل", Starts: "يبدأ", Ends: "ينتهي", Attendees: "الحضور", File: "الملف", Name: "الاسم", Channel: "القناة" };

/** A connected-app action (send an email, add an event…) waiting for yes/no: runs on the server only after Approve. */
export const ApprovalSheet = memo(function ApprovalSheet() {
  const c = useColors();
  const lang = useLang();
  const s = L[lang];
  const sheet = useRef<SheetRef>(null);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const pending = useChats(useShallow((st) => {
    const chat = st.chats.find((x) => x.id === st.activeId);
    if (!chat) return null;
    for (const m of chat.messages) {
      const card = m.approvals?.find((a) => a.status === "pending" && (!a.at || Date.now() - a.at < 30 * 60_000));
      if (card) return { chatId: chat.id, msgId: m.id, card };
    }
    return null;
  }));
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    if (pending && shownId.current !== pending.card.id) {
      shownId.current = pending.card.id;
      sheet.current?.open();
    }
    if (!pending) sheet.current?.close();
  }, [pending]);

  const decide = async (approve: boolean) => {
    if (!pending) return;
    setBusy(approve ? "approve" : "reject");
    const set = (patch: Partial<PendingApproval>) =>
      useChats.getState().updateMessage(pending.chatId, pending.msgId, (m) => ({ approvals: (m.approvals ?? []).map((a) => (a.id === pending.card.id ? { ...a, ...patch } : a)) }));
    try {
      const d = await api<{ status?: PendingApproval["status"]; result?: string }>("/api/connectors", { op: "approval", id: pending.card.id, decision: approve ? "approve" : "deny" }, { timeoutMs: 90_000 });
      set({ status: d.status ?? "failed", ...(d.result ? { result: d.result } : {}) });
      if (d.status === "approved") haptic.success();
    } catch {
      set({ status: "failed" });
      haptic.warn();
    } finally {
      setBusy(null);
      sheet.current?.close();
    }
  };
  const card = pending?.card;
  return (
    <Sheet ref={sheet}>
      {card ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
              <Icon name="check" size={18} color={c.invText} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight={700} size={16}>
                {s.title}
              </Txt>
              {card.actions.length > 0 && (
                <Txt size={12.5} muted numberOfLines={2}>
                  {card.actions.join(" · ")}
                </Txt>
              )}
            </View>
          </View>
          {card.details.length > 0 && (
            <ScrollView style={{ maxHeight: 260, backgroundColor: c.surface2, borderRadius: radius.xl }} contentContainerStyle={{ padding: 12, gap: 10 }}>
              {card.details.map((d, i) => (
                <View key={i}>
                  <Txt size={11} weight={700} muted style={{ textTransform: "uppercase", letterSpacing: 0.5 }}>
                    {lang === "ar" ? (AR_LABELS[d.label] ?? d.label) : d.label}
                  </Txt>
                  <Txt size={14} style={{ writingDirection: textDir(d.value, lang), textAlign: alignFor(textDir(d.value, lang)) }} selectable>
                    {d.value}
                  </Txt>
                </View>
              ))}
            </ScrollView>
          )}
          <Txt size={12.5} muted>
            {s.note}
          </Txt>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button label={s.reject} variant="outline" onPress={() => void decide(false)} busy={busy === "reject"} disabled={busy !== null} full />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={s.approve} onPress={() => void decide(true)} busy={busy === "approve"} disabled={busy !== null} full />
            </View>
          </View>
        </View>
      ) : (
        <View />
      )}
    </Sheet>
  );
});
