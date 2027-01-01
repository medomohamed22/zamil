import { memo, useRef } from "react";
import { ScrollView, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { ChatConversation } from "@/lib/agents";
import { alignFor, textDir, useLang } from "~/lib/i18n";
import { useChats } from "~/store/chats";
import { Button } from "~/ui/Button";
import { Press } from "~/ui/Press";
import { Sheet, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

const S = {
  en: {
    label: "Memory of this chat",
    text: "Zamil reads this much of the chat word for word. When it is full, the older part is tidied into notes by itself: what we work on, your decisions, corrections, and every file.",
    notes: "What it noted",
    none: "Nothing had to be tidied yet.",
    tidy: "Tidy with my next message",
    on: "✓ It will tidy with your next message",
  },
  ar: {
    label: "ذاكرة هذه المحادثة",
    text: "يقرأ زميل هذا القدر من المحادثة كلمة بكلمة. عندما تمتلئ يرتّب الجزء الأقدم وحده في ملاحظات: ما نعمل عليه، وقراراتك، وما صححته له، وكل الملفات.",
    notes: "ما دوّنه",
    none: "لم يحتج إلى ترتيب شيء بعد.",
    tidy: "رتّبها مع رسالتي القادمة",
    on: "✓ سيرتّبها مع رسالتك القادمة",
  },
} as const;

/** A small ring in the header: how full the chat's window is, and what was noted down from before it. */
export const ChatMemory = memo(function ChatMemory({ chat }: { chat: ChatConversation }) {
  const c = useColors();
  const lang = useLang();
  const s = S[lang];
  const sheet = useRef<SheetRef>(null);
  const win = chat.context;
  if (!win) return null;
  const share = Math.min(1, win.used / win.limit);
  const pct = Math.round(share * 100);
  const R = 8;
  const round = 2 * Math.PI * R;
  const color = share > 0.85 ? "#d97706" : c.text;
  const notes = chat.summary?.text.replace(/^## /gm, "• ") ?? s.none;
  return (
    <>
      <Press onPress={() => sheet.current?.open()} accessibilityRole="button" accessibilityLabel={`${s.label}: ${pct}%`} style={{ width: 34, height: 40, alignItems: "center", justifyContent: "center" }}>
        <Svg width={20} height={20} style={{ transform: [{ rotate: "-90deg" }] }}>
          <Circle cx={10} cy={10} r={R} stroke={c.border} strokeWidth={2.5} fill="none" />
          <Circle cx={10} cy={10} r={R} stroke={color} strokeWidth={2.5} fill="none" strokeDasharray={[Math.max(0.5, share * round), round]} strokeLinecap="round" />
        </Svg>
      </Press>
      <Sheet ref={sheet}>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Txt weight={700} size={16}>{s.label}</Txt>
            <Txt weight={700} size={16}>{`${pct}%`}</Txt>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: color, width: `${Math.max(2, pct)}%` }} />
          </View>
          <Txt size={13.5} muted>{s.text}</Txt>
          <Button
            label={chat.compactNext ? s.on : s.tidy}
            variant="outline"
            full
            disabled={share < 0.2}
            onPress={() => useChats.getState().updateChat(chat.id, (x) => ({ ...x, compactNext: x.compactNext ? undefined : true }))}
          />
          <Txt weight={700} size={13.5}>{s.notes}</Txt>
          <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled>
            <Txt size={13} muted style={{ textAlign: alignFor(textDir(notes, lang)) }}>{notes}</Txt>
          </ScrollView>
        </View>
      </Sheet>
    </>
  );
});
