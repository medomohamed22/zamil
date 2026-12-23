import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { ASSISTANT_ICONS, type ChatAssistant } from "@/lib/assistants";
import { greeting } from "@/lib/i18n";
import { useLang, useT } from "~/lib/i18n";
import type { ToolHint } from "~/store/send";
import { Icon, type IconName } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

const CARDS: { icon: IconName; title: { en: string; ar: string }; prompt: { en: string; ar: string }; hint?: ToolHint }[] = [
  { icon: "pen", title: { en: "Write a message", ar: "اكتب رسالة" }, prompt: { en: "Write a polite message to ", ar: "اكتب رسالة مهذبة إلى " } },
  { icon: "sparkle", title: { en: "Design an image", ar: "صمّم صورة" }, prompt: { en: "Design a poster for ", ar: "صمّم بوستر لـ " }, hint: "image" },
  { icon: "graduation", title: { en: "Study with me", ar: "ذاكر معايا" }, prompt: { en: "Explain step by step: ", ar: "اشرح لي خطوة بخطوة: " }, hint: "study" },
  { icon: "heart", title: { en: "Health question", ar: "سؤال صحي" }, prompt: { en: "I have a health question: ", ar: "عندي سؤال صحي: " } },
  { icon: "file", title: { en: "Make a file", ar: "اعمل ملف" }, prompt: { en: "Make a PDF report about ", ar: "اعمل تقرير PDF عن " }, hint: "file" },
  { icon: "camera", title: { en: "Translate a photo", ar: "ترجم صورة" }, prompt: { en: "Translate the text in this photo: ", ar: "ترجم الكلام اللي في الصورة دي: " } },
];

/** An assistant's icon, or a safe default if a newer website version added one. */
export const assistantIcon = (icon: string): IconName => ((ASSISTANT_ICONS as readonly string[]).includes(icon) ? icon : "sparkle") as IconName;

/** The empty chat: greeting and six starter cards (same as the website). */
export function StartScreen({ name, assistant, onPick }: { name?: string; assistant?: ChatAssistant; onPick: (text: string, hint?: ToolHint) => void }) {
  const c = useColors();
  const lang = useLang();
  const t = useT();
  const { width } = useWindowDimensions();
  // Two cards per row (three on wide screens), sized exactly so they never wrap one per row.
  const cols = width >= 700 ? 3 : 2;
  const GAP = 10;
  const inner = Math.min(width, 640) - 40;
  const cardW = Math.floor((inner - GAP * (cols - 1)) / cols);
  if (assistant) {
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 20, paddingVertical: 24, gap: 8 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
          <Icon name={assistantIcon(assistant.icon)} size={30} color={c.invText} />
        </View>
        <Txt size={24} weight={700} style={{ textAlign: "center", marginTop: 8 }}>
          {assistant.name}
        </Txt>
        <Txt size={15.5} muted style={{ textAlign: "center" }}>
          {assistant.description}
        </Txt>
        <View style={{ width: inner, gap: 8, marginTop: 14 }}>
          {assistant.starters.map((q) => (
            <Press key={q} onPress={() => onPick(`${q} `)} scaleTo={0.98} style={{ minHeight: 50, justifyContent: "center", borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, paddingHorizontal: 16, paddingVertical: 8 }}>
              <Txt size={14.5} weight={600}>
                {q}
              </Txt>
            </Press>
          ))}
        </View>
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 24, gap: 24 }} keyboardShouldPersistTaps="handled">
      <Animated.View entering={FadeInDown.duration(400)} style={{ alignItems: "center", gap: 6 }}>
        <Txt size={26} weight={700} style={{ textAlign: "center" }}>
          {greeting(lang)}
          {name ? `${lang === "ar" ? "، " : ", "}${name}` : ""}
        </Txt>
        <Txt size={16} muted style={{ textAlign: "center" }}>
          {t("greetingSub")}
        </Txt>
      </Animated.View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP, justifyContent: "center", width: inner, alignSelf: "center" }}>
        {CARDS.map((card, i) => (
          <Animated.View key={card.icon} entering={FadeInDown.delay(80 + i * 50).duration(380)} style={{ width: cardW }}>
            <Press
              onPress={() => onPick(lang === "ar" ? card.prompt.ar : card.prompt.en, card.hint)}
              scaleTo={0.97}
              style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 14, gap: 10, minHeight: 88, backgroundColor: c.bg }}
            >
              <Icon name={card.icon} size={20} color={c.text} />
              <Txt size={14.5} weight={600}>
                {lang === "ar" ? card.title.ar : card.title.en}
              </Txt>
            </Press>
          </Animated.View>
        ))}
      </View>
    </ScrollView>
  );
}
