import { memo, useRef } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import Svg, { Circle } from "react-native-svg";
import { useLang, useT } from "~/lib/i18n";
import { useMe } from "~/store/me";
import { Button } from "~/ui/Button";
import { Press } from "~/ui/Press";
import { Sheet, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

const KINDS: { key: string; en: string; ar: string }[] = [
  { key: "message", en: "Messages", ar: "الرسائل" },
  { key: "image", en: "Images", ar: "الصور" },
  { key: "search", en: "Web searches", ar: "بحث في الويب" },
  { key: "smart", en: "Expert answers", ar: "ردود الخبير" },
  { key: "deep", en: "Deep answers", ar: "ردود عميقة" },
  { key: "app", en: "App actions", ar: "إجراءات التطبيقات" },
];

/** Header ring: how much of today's messages (or the free trial) is used; tap for details. */
export const UsageRing = memo(function UsageRing() {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const me = useMe((s) => s.me);
  const sheet = useRef<SheetRef>(null);
  if (!me) return null;
  const used = me.used.message ?? 0;
  const limit = me.limits.message ?? 0;
  const ratio = limit ? Math.min(1, used / limit) : 0;
  const left = Math.max(0, limit - used);
  const S = 30;
  const R = 12;
  const C = 2 * Math.PI * R;
  const color = ratio >= 1 ? c.danger : ratio >= 0.8 ? "#d97706" : c.text;
  const trial = me.user.tier === "free";
  return (
    <>
      <Press
        onPress={() => {
          void useMe.getState().refresh(true);
          sheet.current?.open();
        }}
        accessibilityLabel={lang === "ar" ? `المتبقي ${left} رسالة` : `${left} messages left`}
        style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
      >
        <Svg width={S} height={S}>
          <Circle cx={S / 2} cy={S / 2} r={R} stroke={c.border} strokeWidth={3} fill="none" />
          <Circle
            cx={S / 2}
            cy={S / 2}
            r={R}
            stroke={color}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${C * ratio} ${C}`}
            transform={`rotate(-90 ${S / 2} ${S / 2})`}
          />
        </Svg>
        <View style={{ position: "absolute", alignItems: "center", justifyContent: "center" }}>
          <Txt size={left > 99 ? 8 : 9.5} weight={700}>
            {String(left)}
          </Txt>
        </View>
      </Press>
      <Sheet ref={sheet}>
        <View style={{ gap: 14 }}>
          <Txt size={17} weight={700}>
            {trial ? t("trialTitle") : lang === "ar" ? "استهلاك اليوم" : "Today's usage"}
          </Txt>
          {KINDS.filter((k) => (me.limits[k.key] ?? 0) > 0).map((k) => {
            const u = me.used[k.key] ?? 0;
            const l = me.limits[k.key] ?? 0;
            return (
              <View key={k.key} style={{ gap: 6 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Txt size={14.5}>{lang === "ar" ? k.ar : k.en}</Txt>
                  <Txt size={14} muted>
                    {`\u2066${u} / ${l}\u2069`}
                  </Txt>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: "hidden" }}>
                  <View style={{ width: `${Math.min(100, l ? (u / l) * 100 : 0)}%`, height: 6, backgroundColor: c.text, borderRadius: 3 }} />
                </View>
              </View>
            );
          })}
          <Txt size={13} muted>
            {trial
              ? lang === "ar"
                ? "التجربة المجانية مرة واحدة. اشترك لتحصل على رسائل يومية وصور وبحث وتطبيقاتك."
                : "The free trial is one-time. Get a pass for daily messages, images, search and your apps."
              : lang === "ar"
                ? "يتجدد الاستهلاك كل يوم."
                : "Usage renews every day."}
          </Txt>
          <Button
            label={t("plansTitle")}
            onPress={() => {
              sheet.current?.close();
              router.push("/plans");
            }}
            full
          />
        </View>
      </Sheet>
    </>
  );
});
