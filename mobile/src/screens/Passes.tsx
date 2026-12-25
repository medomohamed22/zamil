import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { passFeatures, PASSES, type Limits, type Pass } from "@/lib/planFeatures";
import { api } from "~/lib/api";
import { useLang, useT } from "~/lib/i18n";
import { useMe } from "~/store/me";
import { Button } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

/** The three passes: live price in Pi and everything each one gives, like on the website. */
export function Passes({ onBuy }: { onBuy: () => void }) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const tier = useMe((s) => s.me?.user.tier ?? "free");
  const [pass, setPass] = useState<Pass>(tier === "free" ? "plus" : tier);
  const [data, setData] = useState<{ items: { id: string; days: number; pi: number | null }[]; limits: Record<string, Limits> } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    let alive = true;
    void api<NonNullable<typeof data>>("/api/pi/plans").then((d) => alive && setData(d), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [failed]);
  const name = (p: Pass) => t(p === "weekly" ? "planWeekly" : p === "plus" ? "planPlus" : "planPro");
  if (failed) return <Button label={t("retry")} icon="refresh" variant="outline" onPress={() => setFailed(false)} full />;
  if (!data) return <ActivityIndicator color={c.muted} style={{ marginVertical: 24 }} />;
  const item = data.items.find((x) => x.id === pass);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", backgroundColor: c.surface2, borderRadius: radius.full, padding: 4 }}>
        {PASSES.map((p) => (
          <Press key={p} onPress={() => setPass(p)} accessibilityRole="tab" accessibilityState={{ selected: pass === p }} accessibilityLabel={name(p)} style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: pass === p ? c.bg : "transparent" }}>
            <Txt size={14.5} weight={600} color={pass === p ? c.text : c.muted}>
              {name(p)}
            </Txt>
          </Press>
        ))}
      </View>
      <View style={{ borderRadius: radius.xxl, backgroundColor: c.invBg, padding: 20, gap: 10 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Txt size={18} weight={700} color={c.invText}>
            {name(pass)}
          </Txt>
          <Txt size={13} color={c.invText} style={{ opacity: 0.7 }}>
            {t(item?.days === 7 ? "days7" : "days30")}
          </Txt>
        </View>
        <Txt size={30} weight={700} color={c.invText}>
          {`\u2066${item?.pi ?? "—"} π\u2069`}
        </Txt>
        {passFeatures(lang, pass, data.limits[pass]).map((f) => (
          <View key={f} style={{ flexDirection: "row", gap: 9, alignItems: "flex-start" }}>
            <View style={{ marginTop: 5 }}>
              <Icon name="check" size={15} color={c.invText} />
            </View>
            <Txt size={14} color={c.invText} style={{ flex: 1 }}>
              {f}
            </Txt>
          </View>
        ))}
      </View>
      <Button label={tier === pass ? (lang === "ar" ? "تمديد الباقة" : "Extend this pass") : lang === "ar" ? `اشترك في ${name(pass)}` : `Subscribe to ${name(pass)}`} icon="sparkle" onPress={onBuy} full />
    </View>
  );
}
