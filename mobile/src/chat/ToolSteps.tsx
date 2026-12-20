import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { FadeIn, LinearTransition, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import type { TodoItem, ToolStep } from "@/lib/agent/types";
import { toolLabel } from "@/lib/client/toolLabels";
import { useLang } from "~/lib/i18n";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

function Spinner({ color }: { color: string }) {
  const r = useSharedValue(0);
  useEffect(() => {
    r.value = withRepeat(withTiming(360, { duration: 900 }), -1);
  }, [r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return (
    <Animated.View style={[{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color, borderTopColor: "transparent" }, style]} />
  );
}

/** The agent's steps (searched the web, made a PDF…), collapsible like the website. */
export function ToolSteps({ steps, live }: { steps: ToolStep[]; live: boolean }) {
  const c = useColors();
  const lang = useLang();
  const [open, setOpen] = useState(live);
  useEffect(() => {
    if (!live) setOpen(false);
  }, [live]);
  const running = steps.filter((s) => s.status === "running");
  const headline = running.length
    ? toolLabel(running[running.length - 1].name, lang, running[running.length - 1].detail).label
    : lang === "ar"
      ? `${steps.length} ${steps.length === 1 ? "خطوة" : "خطوات"}`
      : `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
  return (
    <Animated.View layout={LinearTransition.duration(220)} style={{ marginBottom: 6 }}>
      <Press onPress={() => setOpen((v) => !v)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }} accessibilityRole="button">
        {running.length ? <Spinner color={c.muted} /> : <Icon name="check" size={15} color={c.muted} />}
        <Txt size={13.5} weight={500} muted numberOfLines={1} style={{ flexShrink: 1 }}>
          {headline}
        </Txt>
        <Icon name={open ? "chevron-down" : lang === "ar" ? "chevron-left" : "chevron-right"} size={14} color={c.muted} />
      </Press>
      {open && (
        <Animated.View entering={FadeIn.duration(180)} style={{ gap: 8, paddingStart: 4, borderStartWidth: 1, borderColor: c.border, marginStart: 6 }}>
          {steps.map((s) => {
            const l = toolLabel(s.name, lang, s.detail);
            return (
              <View key={s.id} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", paddingStart: 10 }}>
                <View style={{ marginTop: 3 }}>
                  {s.status === "running" ? <Spinner color={c.muted} /> : <Icon name={s.status === "error" ? "alert" : l.icon} size={14} color={s.status === "error" ? c.danger : c.muted} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={13.5} weight={500}>
                    {l.label}
                  </Txt>
                  {l.showDetail && s.detail ? (
                    <Txt size={12.5} muted numberOfLines={2}>
                      {s.detail}
                    </Txt>
                  ) : null}
                  {s.status === "error" && s.summary ? (
                    <Txt size={12.5} color={c.danger} numberOfLines={3}>
                      {s.summary}
                    </Txt>
                  ) : null}
                </View>
              </View>
            );
          })}
        </Animated.View>
      )}
    </Animated.View>
  );
}

export function TodoList({ todos }: { todos: TodoItem[] }) {
  const c = useColors();
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 12, gap: 8, marginBottom: 8 }}>
      {todos.map((td, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
          <View
            style={{
              width: 18,
              height: 18,
              borderRadius: 9,
              marginTop: 2,
              borderWidth: 1.5,
              borderColor: td.status === "completed" ? c.text : c.borderStrong,
              backgroundColor: td.status === "completed" ? c.text : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {td.status === "completed" && <Icon name="check" size={12} color={c.bg} strokeWidth={2.6} />}
            {td.status === "in_progress" && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.text }} />}
          </View>
          <Txt size={14} style={{ flex: 1, textDecorationLine: td.status === "completed" ? "line-through" : "none" }} muted={td.status === "completed"}>
            {td.content}
          </Txt>
        </View>
      ))}
    </View>
  );
}
