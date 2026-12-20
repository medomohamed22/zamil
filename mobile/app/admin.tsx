import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { api } from "~/lib/api";
import { useLang } from "~/lib/i18n";
import { Screen, Section } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

type Stats = {
  users?: { total?: number; new_today?: number; active_today?: number; with_notifications?: number };
  tiers?: Record<string, number>;
  usage_today?: Record<string, number>;
  payments?: { completed_all?: number; pi_all?: number };
  piUsd?: number;
};

/** Admin numbers (only for the admin account; the server checks too). */
export default function Admin() {
  const c = useColors();
  const lang = useLang();
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api<Stats>("/api/admin/stats", {}).then(setS, () => setErr(true));
  }, []);
  const cell = (label: string, value: number | string | undefined) => (
    <View key={label} style={{ width: "50%", padding: 14, gap: 4 }}>
      <Txt size={12.5} muted>
        {label}
      </Txt>
      <Txt size={22} weight={700}>
        {value ?? "—"}
      </Txt>
    </View>
  );
  return (
    <Screen title={lang === "ar" ? "لوحة الأدمن" : "Admin"}>
      {!s && !err && <ActivityIndicator color={c.text} />}
      {err && <Txt muted>{lang === "ar" ? "غير مسموح أو تعذّر التحميل" : "Not allowed or couldn't load"}</Txt>}
      {s && (
        <>
          <Section title={lang === "ar" ? "المستخدمون" : "Users"}>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {cell(lang === "ar" ? "الإجمالي" : "Total", s.users?.total)}
              {cell(lang === "ar" ? "جدد اليوم" : "New today", s.users?.new_today)}
              {cell(lang === "ar" ? "نشطون اليوم" : "Active today", s.users?.active_today)}
              {cell(lang === "ar" ? "الإشعارات" : "Notifications on", s.users?.with_notifications)}
            </View>
          </Section>
          <Section title={lang === "ar" ? "الباقات" : "Plans"}>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{Object.entries(s.tiers ?? {}).map(([k, v]) => cell(k, v))}</View>
          </Section>
          <Section title={lang === "ar" ? "استهلاك اليوم" : "Usage today"}>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{Object.entries(s.usage_today ?? {}).map(([k, v]) => cell(k, v))}</View>
          </Section>
          <Section title={lang === "ar" ? "المدفوعات" : "Payments"}>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {cell(lang === "ar" ? "مكتملة" : "Completed", s.payments?.completed_all)}
              {cell("Pi", s.payments?.pi_all)}
              {cell("PI/USD", s.piUsd?.toFixed(4))}
            </View>
          </Section>
        </>
      )}
    </Screen>
  );
}
