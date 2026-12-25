import { useState } from "react";
import { Linking, Share, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import type { ChatMessage } from "@/lib/agents";
import { alignFor, textDir, useLang, useT } from "~/lib/i18n";
import { Icon, type IconName } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

/** An email or message Zamil wrote: copy it, open it in the mail app, or share it (WhatsApp, SMS…). */
export function DraftCard({ draft }: { draft: NonNullable<ChatMessage["draft"]> }) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const [copied, setCopied] = useState(false);
  const ar = lang === "ar";
  const dir = (s: string) => ({ writingDirection: textDir(s, lang), textAlign: alignFor(textDir(s, lang)) });
  const act = (icon: IconName, label: string, run: () => void, main?: boolean) => (
    <Press key={label} onPress={run} accessibilityRole="button" accessibilityLabel={label} style={{ flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, paddingHorizontal: 15, borderRadius: radius.full, borderWidth: 1, borderColor: main ? c.invBg : c.borderStrong, backgroundColor: main ? c.invBg : "transparent" }}>
      <Icon name={icon} size={15} color={main ? c.invText : c.text} />
      <Txt size={13.5} weight={600} color={main ? c.invText : c.text}>
        {label}
      </Txt>
    </Press>
  );
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, marginTop: 10, overflow: "hidden" }}>
      {draft.subject ? (
        <View style={{ backgroundColor: c.surface2, paddingHorizontal: 16, paddingVertical: 10 }}>
          <Txt size={15} weight={700} selectable style={dir(draft.subject)}>
            {draft.subject}
          </Txt>
        </View>
      ) : null}
      <Txt size={15} selectable style={{ padding: 16, ...dir(draft.body) }}>
        {draft.body}
      </Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingBottom: 14 }}>
        {act(copied ? "check" : "copy", copied ? t("copied") : t("copy"), async () => {
          await Clipboard.setStringAsync(draft.body);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }, true)}
        {draft.subject ? act("mail", ar ? "افتح في البريد" : "Open in mail", () => void Linking.openURL(`mailto:?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`).catch(() => Share.share({ message: draft.body }))) : null}
        {act("share", t("share"), () => void Share.share({ message: draft.body }))}
      </View>
    </View>
  );
}
