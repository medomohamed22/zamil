import type { ReactNode } from "react";
import { ScrollView, Switch, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLang } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Press } from "./Press";
import { Txt } from "./Txt";
import { radius, useColors } from "./theme";

/** A secondary screen: back arrow + title, scrolling content (centered on tablets). */
export function Screen({ title, children, right, scroll = true }: { title: string; children: ReactNode; right?: ReactNode; scroll?: boolean }) {
  const c = useColors();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const body = <View style={{ maxWidth: 720, width: "100%", alignSelf: "center", paddingHorizontal: 16, gap: 18 }}>{children}</View>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top, borderBottomWidth: 1, borderColor: c.border }}>
        <View style={{ height: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4 }}>
          <IconButton name={lang === "ar" ? "chevron-right" : "chevron-left"} label="Back" onPress={() => router.back()} />
          <Txt size={18} weight={700} style={{ flex: 1 }} numberOfLines={1}>
            {title}
          </Txt>
          {right}
        </View>
      </View>
      {scroll ? (
        <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingBottom: insets.bottom }}>{children}</View>
      )}
    </View>
  );
}

export function Section({ title, bare, children }: { title?: string; /** No box around it: the content has its own. */ bare?: boolean; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      {title ? (
        <Txt size={12.5} weight={600} muted style={{ paddingHorizontal: 4, textTransform: "uppercase", letterSpacing: 0.4 }}>
          {title}
        </Txt>
      ) : null}
      <View style={bare ? undefined : { borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, overflow: "hidden" }}>{children}</View>
    </View>
  );
}

export function Row({
  icon,
  label,
  hint,
  value,
  onPress,
  toggle,
  onToggle,
  danger,
  last,
}: {
  icon?: IconName;
  label: string;
  hint?: string;
  value?: string;
  onPress?: () => void;
  toggle?: boolean;
  onToggle?: (v: boolean) => void;
  danger?: boolean;
  last?: boolean;
}) {
  const c = useColors();
  const lang = useLang();
  const content = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 14, minHeight: 56, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderColor: c.border }}>
      {icon && <Icon name={icon} size={20} color={danger ? c.danger : c.text} />}
      <View style={{ flex: 1 }}>
        <Txt size={15} weight={500} color={danger ? c.danger : undefined}>
          {label}
        </Txt>
        {hint ? (
          <Txt size={12.5} muted>
            {hint}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt size={14} muted numberOfLines={1} style={{ maxWidth: 160 }}>
          {value}
        </Txt>
      ) : null}
      {toggle !== undefined ? (
        <Switch
          value={toggle}
          onValueChange={(v) => {
            haptic.select();
            onToggle?.(v);
          }}
          trackColor={{ true: c.text, false: c.borderStrong }}
          thumbColor={c.bg}
        />
      ) : onPress ? (
        <Icon name={lang === "ar" ? "chevron-left" : "chevron-right"} size={16} color={c.muted} />
      ) : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <Press onPress={onPress} scaleTo={0.99}>
      {content}
    </Press>
  );
}
