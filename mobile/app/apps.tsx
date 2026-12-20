import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { api } from "~/lib/api";
import { useLang } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { Press } from "~/ui/Press";
import { Screen, Section } from "~/ui/Screen";
import { toast } from "~/ui/Toast";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

interface App {
  slug: string;
  name: string;
  logo?: string;
  connected: boolean;
}

/** Connected apps (Gmail, Calendar, Drive…): connect opens the app's sign-in page, then comes back. */
export default function Apps() {
  const c = useColors();
  const lang = useLang();
  const [apps, setApps] = useState<App[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const d = await api<{ enabled?: boolean; locked?: boolean; apps?: App[] }>("/api/connectors", { op: "list" });
      setLocked(!!d.locked);
      setApps(d.apps ?? []);
    } catch {
      setApps([]);
    }
  }, []);
  useEffect(() => {
    void load();
    const sub = AppState.addEventListener("change", (s) => s === "active" && void load());
    return () => sub.remove();
  }, [load]);

  const toggle = async (a: App) => {
    setBusy(a.slug);
    try {
      if (a.connected) {
        await api("/api/connectors", { op: "disconnect", toolkit: a.slug });
        haptic.success();
        await load();
      } else {
        const d = await api<{ url?: string }>("/api/connectors", { op: "connect", toolkit: a.slug });
        if (d.url) await WebBrowser.openBrowserAsync(d.url, { showTitle: true });
        await load();
      }
    } catch {
      toast(lang === "ar" ? "تعذّر الاتصال الآن" : "Couldn't connect right now");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title={lang === "ar" ? "التطبيقات المتصلة" : "Connected apps"}>
      <Txt size={14} muted>
        {locked
          ? lang === "ar"
            ? "التطبيقات المتصلة متاحة في الباقات المدفوعة (Weekly وPlus وPro)."
            : "Connected apps are part of the paid passes (Weekly, Plus, Pro)."
          : lang === "ar"
            ? "اربط تطبيقاتك ليقرأ زميل بريدك ومواعيدك وملفاتك. أي إرسال أو تعديل يحتاج موافقتك."
            : "Connect your apps so Zamil can read your mail, calendar and files. Anything it sends or changes needs your approval."}
      </Txt>
      <Section>
        {apps === null ? (
          <View style={{ padding: 24 }}>
            <ActivityIndicator color={c.text} />
          </View>
        ) : (
          apps.map((a, i) => (
            <View key={a.slug} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 60, borderBottomWidth: i === apps.length - 1 ? 0 : 1, borderColor: c.border }}>
              {a.logo ? <Image source={{ uri: a.logo }} style={{ width: 28, height: 28, borderRadius: 6 }} contentFit="contain" /> : <View style={{ width: 28 }} />}
              <View style={{ flex: 1 }}>
                <Txt size={15} weight={600}>
                  {a.name}
                </Txt>
                {a.connected && (
                  <Txt size={12.5} color={c.success}>
                    {lang === "ar" ? "متصل" : "Connected"}
                  </Txt>
                )}
              </View>
              {!locked && (
                <Press
                  onPress={() => void toggle(a)}
                  disabled={busy !== null}
                  style={{ minHeight: 36, paddingHorizontal: 16, borderRadius: 999, justifyContent: "center", backgroundColor: a.connected ? "transparent" : c.invBg, borderWidth: a.connected ? 1 : 0, borderColor: c.borderStrong }}
                >
                  {busy === a.slug ? (
                    <ActivityIndicator color={a.connected ? c.text : c.invText} />
                  ) : (
                    <Txt size={13} weight={600} color={a.connected ? c.text : c.invText}>
                      {a.connected ? (lang === "ar" ? "فصل" : "Disconnect") : lang === "ar" ? "ربط" : "Connect"}
                    </Txt>
                  )}
                </Press>
              )}
            </View>
          ))
        )}
      </Section>
    </Screen>
  );
}
