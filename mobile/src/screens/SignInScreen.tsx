import { View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useT } from "~/lib/i18n";
import { API_BASE } from "~/lib/config";
import { useAuth } from "~/store/auth";
import { Button } from "~/ui/Button";
import { Logo } from "~/ui/Logo";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

/** Sign in with Pi (opens Pi's page in a Custom Tab and comes back to the app). */
export function SignInScreen() {
  const c = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { busy, error, signIn } = useAuth();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16, paddingHorizontal: 28, justifyContent: "center" }}>
      <Animated.View entering={FadeInDown.duration(500)} style={{ alignItems: "center", gap: 18, maxWidth: 440, width: "100%", alignSelf: "center" }}>
        <Logo size={84} />
        <Txt display size={40}>
          Zamil
        </Txt>
        <Txt size={22} weight={700} style={{ textAlign: "center" }}>
          {t("signInTitle")}
        </Txt>
        <Txt size={15.5} muted style={{ textAlign: "center" }}>
          {t("signInBody")}
        </Txt>
        <View style={{ height: 8 }} />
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
      </Animated.View>
    </View>
  );
}
