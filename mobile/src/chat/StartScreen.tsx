import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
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

/** The empty chat: greeting and six starter cards (same as the website). */
export function StartScreen({ name, onPick }: { name?: string; onPick: (text: string, hint?: ToolHint) => void }) {
  const c = useColors();
  const lang = useLang();
  const t = useT();
  const { width } = useWindowDimensions();
  // Two cards per row (three on wide screens), sized exactly so they never wrap one per row.
  const cols = width >= 700 ? 3 : 2;
  const GAP = 10;
  const inner = Math.min(width, 640) - 40;
  const cardW = Math.floor((inner - GAP * (cols - 1)) / cols);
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
