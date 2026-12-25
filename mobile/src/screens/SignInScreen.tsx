import { View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang, useT } from "~/lib/i18n";
import { API_BASE } from "~/lib/config";
import { useAuth } from "~/store/auth";
import { Button } from "~/ui/Button";
import { Icon, type IconName } from "~/ui/Icon";
import { Logo } from "~/ui/Logo";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

/** The same words as the website's first page. */
const POINTS: Record<"en" | "ar", { title: string; trial: string; list: [IconName, string][] }> = {
  en: {
    title: "Your smart personal assistant",
    trial: "10 free messages with your Pi account",
    list: [["chat", "Answers, writes and translates"], ["file", "Makes PDF, Word, Excel and slides"], ["image", "Designs pictures, logos and videos"], ["search", "Searches the web and shows its sources"], ["clock", "Remembers, reminds and gets tasks done"]],
  },
  ar: {
    title: "مساعدك الشخصي الذكي",
    trial: "10 رسائل مجانية بحسابك في Pi",
    list: [["chat", "يرد ويكتب ويترجم بلهجتك"], ["file", "يعمل ملفات PDF وWord وExcel وعروض"], ["image", "يصمّم صور ولوجوهات وفيديوهات"], ["search", "يبحث في الإنترنت ويعرض مصادره"], ["clock", "يفتكرك، ويذكّرك، وينجز المهام لوحده"]],
  },
};

/** Sign in with Pi (opens Pi's page in a Custom Tab and comes back to the app). */
export function SignInScreen() {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const { busy, error, signIn } = useAuth();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16, paddingHorizontal: 28, justifyContent: "center" }}>
      <View style={{ alignItems: "center", gap: 18, maxWidth: 440, width: "100%", alignSelf: "center" }}>
        <Logo size={84} />
        <Txt display size={40}>
          Zamil
        </Txt>
        <Txt size={22} weight={700} style={{ textAlign: "center" }}>
          {POINTS[lang].title}
        </Txt>
        <View style={{ gap: 10, alignSelf: "center" }}>
          {POINTS[lang].list.map(([icon, text]) => (
            <View key={text} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }}>
                <Icon name={icon} size={18} color={c.text} />
              </View>
              <Txt size={15} weight={500} style={{ flexShrink: 1 }}>
                {text}
              </Txt>
            </View>
          ))}
        </View>
        <Txt size={14} muted style={{ textAlign: "center" }}>
          {POINTS[lang].trial}
        </Txt>
        <Button label={busy ? t("signingIn") : t("signInPi")} onPress={() => void signIn()} busy={busy} full />
        {error ? (
          <Txt size={13.5} color={c.danger} style={{ textAlign: "center" }}>
            {t("signInFailed")}
          </Txt>
        ) : null}
        <Txt size={12.5} muted style={{ textAlign: "center", marginTop: 8 }}>
          {t("termsPrefix")}{" "}
          <Txt size={12.5} muted style={{ textDecorationLine: "underline" }} onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/terms`)}>
            {t("terms")}
          </Txt>
          {" · "}
          <Txt size={12.5} muted style={{ textDecorationLine: "underline" }} onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/privacy`)}>
            {t("privacy")}
          </Txt>
        </Txt>
      </View>
    </View>
  );
}
