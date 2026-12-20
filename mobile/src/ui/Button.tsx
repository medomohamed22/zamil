import { ActivityIndicator, View } from "react-native";
import { Icon, type IconName } from "./Icon";
import { Press } from "./Press";
import { Txt } from "./Txt";
import { radius, useColors } from "./theme";

/** Pill button: "solid" (black/white like the website) or "outline". */
export function Button({
  label,
  onPress,
  variant = "solid",
  icon,
  busy,
  disabled,
  full,
}: {
  label: string;
  onPress: () => void;
  variant?: "solid" | "outline" | "danger";
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  full?: boolean;
}) {
  const c = useColors();
  const solid = variant === "solid";
  const fg = solid ? c.invText : variant === "danger" ? c.danger : c.text;
  return (
    <Press
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        minHeight: 48,
        paddingHorizontal: 22,
        borderRadius: radius.full,
        backgroundColor: solid ? c.invBg : "transparent",
        borderWidth: solid ? 0 : 1,
        borderColor: variant === "danger" ? c.danger : c.borderStrong,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 8,
        opacity: disabled ? 0.4 : 1,
        alignSelf: full ? "stretch" : "auto",
      }}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <View>
        <Txt weight={600} size={15} color={fg}>
          {label}
        </Txt>
      </View>
    </Press>
  );
}

export function IconButton({
  name,
  onPress,
  label,
  size = 40,
  filled,
  disabled,
  color,
}: {
  name: IconName;
  onPress: () => void;
  label: string;
  size?: number;
  filled?: boolean;
  disabled?: boolean;
  color?: string;
}) {
  const c = useColors();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: filled ? c.invBg : "transparent",
        opacity: disabled ? 0.3 : 1,
      }}
    >
      <Icon name={name} size={Math.round(size * 0.5)} color={color ?? (filled ? c.invText : c.text)} />
    </Press>
  );
}
