import { useEffect, useState } from "react";
import { Alert, Linking, View } from "react-native";
import { useLang, useT } from "~/lib/i18n";
import { useMe } from "~/store/me";
import { Passes } from "~/screens/Passes";
import { Row, Screen, Section } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";
import { track } from "~/lib/track";

/** Your plan and today's usage. Passes are bought with Pi in the Pi Browser. */
export default function Plans() {
  useEffect(() => track("view_plans"), []);
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const me = useMe((s) => s.me);
  const [loading, setLoading] = useState(!me);
  useEffect(() => {
    void useMe.getState().refresh(true).finally(() => setLoading(false));
  }, []);
  const tier = me?.user.tier ?? "free";
  const kinds: { key: string; en: string; ar: string }[] = [
    { key: "message", en: "Messages", ar: "الرسائل" },
    { key: "image", en: "Images", ar: "الصور" },
    { key: "search", en: "Web searches", ar: "بحث في الويب" },
    { key: "smart", en: "Expert answers", ar: "ردود الخبير" },
    { key: "deep", en: "Deep answers", ar: "ردود عميقة" },
    { key: "code", en: "Code runs", ar: "تشغيل الكود" },
    { key: "app", en: "App actions", ar: "إجراءات التطبيقات" },
  ];
  const until = me?.user.plan_until ? new Date(me.user.plan_until).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-US", { day: "numeric", month: "short", year: "numeric" }) : null;
  const buy = () =>
    Alert.alert(t("plansTitle"), t("buyInPiBrowser"), [
      { text: t("cancel"), style: "cancel" },
      { text: t("continue"), onPress: () => void Linking.openURL("https://zamil5585.pinet.com/chat") },
    ]);
  return (
    <Screen title={t("plansTitle")}>
      <View style={{ borderRadius: radius.xxl, backgroundColor: c.invBg, padding: 20, gap: 6 }}>
        <Txt size={13} color={c.invText} style={{ opacity: 0.7 }}>
          {t("plansTitle")}
        </Txt>
        <Txt size={28} weight={700} color={c.invText}>
          {tier === "free" ? t("planFree") : tier[0].toUpperCase() + tier.slice(1)}
        </Txt>
        {until && tier !== "free" ? (
          <Txt size={13.5} color={c.invText} style={{ opacity: 0.8 }}>
            {lang === "ar" ? `حتى ${until}` : `Until ${until}`}
          </Txt>
        ) : null}
      </View>
      <Section title={lang === "ar" ? "استهلاك اليوم" : "Today's usage"}>
        {loading && !me ? (
          <Row label="…" last />
        ) : (
          kinds
            .filter((k) => (me?.limits[k.key] ?? 0) > 0 || k.key === "message")
            .map((k, i, arr) => {
              const used = me?.used[k.key] ?? 0;
              const limit = me?.limits[k.key] ?? 0;
              return (
                <View key={k.key} style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 8, borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderColor: c.border }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Txt size={14.5} weight={500}>
                      {lang === "ar" ? k.ar : k.en}
                    </Txt>
                    <Txt size={14} muted>
                      {`\u2066${used} / ${limit}\u2069`}
                    </Txt>
                  </View>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
                    <View style={{ width: `${Math.min(100, limit ? (used / limit) * 100 : 0)}%`, height: 6, borderRadius: 3, backgroundColor: c.text }} />
                  </View>
                </View>
              );
            })
        )}
      </Section>
      {tier === "free" ? (
        <Txt size={13.5} muted>
          {lang === "ar" ? `التجربة المجانية ${me?.limits.message ?? 10} رسائل، مرة واحدة لكل حساب.` : `The free trial is ${me?.limits.message ?? 10} messages, one time per account.`}
        </Txt>
      ) : null}
      <Section title={lang === "ar" ? "الباقات" : "Passes"} bare>
        <Passes onBuy={buy} />
      </Section>
      <Txt size={13} muted>
        {t("buyInPiBrowser")}
      </Txt>
    </Screen>
  );
}
