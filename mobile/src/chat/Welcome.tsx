import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { router } from "expo-router";
import type { AssistantRow } from "@/lib/assistants";
import { goalAssistant, GOALS, WELCOME_TEXT, type GoalId } from "@/lib/welcome";
import { api } from "~/lib/api";
import { useLang } from "~/lib/i18n";
import { track } from "~/lib/track";
import { useChats } from "~/store/chats";
import { useMe } from "~/store/me";
import { sendMessage } from "~/store/send";
import { Button } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";
import { assistantIcon } from "./StartScreen";

/** A new user's first screen: one question, then examples that start the first chat (same as the website). */
export function Welcome({ name, onDone }: { name?: string; onDone: () => void }) {
  const c = useColors();
  const lang = useLang();
  const s = WELCOME_TEXT[lang];
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 640) - 40;
  const cardW = Math.floor((inner - 10) / 2);
  const tier = useMe((m) => m.me?.user.tier);
  const paid = tier !== undefined && tier !== "free";
  const [goal, setGoal] = useState<GoalId | null>(null);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const page = { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 24 } as const;

  if (!goal) {
    return (
      <ScrollView contentContainerStyle={{ ...page, gap: 22 }} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.duration(400)} style={{ alignItems: "center", gap: 4 }}>
          <Txt size={23} weight={700} style={{ textAlign: "center" }}>
            {`${s.hello}${name ? (lang === "ar" ? ` يا ${name}` : `, ${name}`) : ""} 👋`}
          </Txt>
          <Txt size={23} weight={700} style={{ textAlign: "center" }}>
            {s.ask}
          </Txt>
          <Txt size={14} muted style={{ textAlign: "center" }}>
            {s.hint}
          </Txt>
        </Animated.View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, width: inner, alignSelf: "center" }}>
          {GOALS.map((g, i) => (
            <Animated.View key={g.id} entering={FadeInDown.delay(60 + i * 45).duration(360)} style={{ width: cardW }}>
              <Press
                onPress={() => {
                  track(`welcome_${g.id}`);
                  setGoal(g.id);
                }}
                accessibilityRole="button"
                scaleTo={0.97}
                style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 14, gap: 10, minHeight: 88, justifyContent: "space-between" }}
              >
                <Icon name={assistantIcon(g.icon)} size={20} color={c.text} />
                <Txt size={14.5} weight={600}>
                  {g.title[lang]}
                </Txt>
              </Press>
            </Animated.View>
          ))}
        </View>
        <Press
          onPress={() => {
            track("welcome_skip");
            onDone();
          }}
          accessibilityRole="button"
          style={{ alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 24 }}
        >
          <Txt size={14.5} weight={600} muted>
            {s.skip}
          </Txt>
        </Press>
      </ScrollView>
    );
  }

  const g = GOALS.find((x) => x.id === goal)!;
  const helper = goalAssistant(goal, lang);
  const add = async () => {
    if (!helper) return;
    setState("busy");
    try {
      const row: Omit<AssistantRow, "id"> = { ...helper, skills: [], file_ids: [] };
      const d = await api<{ ok: boolean; id: string }>("/api/studio", { action: "put_assistant", ...row });
      if (!d.ok) throw new Error();
      onDone();
      useChats.getState().newChat({ assistant: { id: d.id, name: row.name, icon: row.icon, description: row.description, starters: row.starters } });
    } catch {
      setState("failed");
    }
  };
  return (
    <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
      <View style={{ width: inner, alignSelf: "center", gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
            <Icon name={assistantIcon(g.icon)} size={22} color={c.invText} />
          </View>
          <Txt size={20} weight={700} style={{ flex: 1 }}>
            {g.title[lang]}
          </Txt>
          <Press onPress={() => setGoal(null)} accessibilityRole="button" style={{ minHeight: 40, justifyContent: "center", borderWidth: 1, borderColor: c.borderStrong, borderRadius: 999, paddingHorizontal: 16 }}>
            <Txt size={13} weight={600}>
              {s.back}
            </Txt>
          </Press>
        </View>
        <Txt size={14.5} weight={600} style={{ marginTop: 10 }}>
          {s.try}
        </Txt>
        {g.examples[lang].map((q, i) => (
          <Animated.View key={q} entering={FadeInDown.delay(i * 50).duration(320)}>
            <Press
              onPress={() => {
                track("welcome_example");
                onDone();
                void sendMessage(q);
              }}
              accessibilityRole="button"
              scaleTo={0.98}
              style={{ minHeight: 56, justifyContent: "center", borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, paddingHorizontal: 16, paddingVertical: 10 }}
            >
              <Txt size={15} weight={600}>
                {q}
              </Txt>
            </Press>
          </Animated.View>
        ))}
        <Txt size={13.5} muted>
          {s.own}
        </Txt>
        {helper && (
          <View style={{ backgroundColor: c.surface2, borderRadius: radius.xl, padding: 16, gap: 4, marginTop: 8 }}>
            <Txt size={14.5} weight={700}>
              {s.assistant.replace("{n}", helper.name)}
            </Txt>
            <Txt size={13.5} muted>
              {helper.description}
            </Txt>
            {!paid && (
              <Txt size={12.5} muted>
                {s.paid}
              </Txt>
            )}
            {state === "failed" && (
              <Txt size={13} color={c.danger} accessibilityRole="alert">
                {s.failed}
              </Txt>
            )}
            <View style={{ marginTop: 8, alignSelf: "flex-start" }}>
              <Button label={paid ? (state === "busy" ? s.adding : s.add) : s.plans} variant={paid ? "solid" : "outline"} busy={state === "busy"} onPress={() => (paid ? void add() : router.push("/plans"))} />
            </View>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
