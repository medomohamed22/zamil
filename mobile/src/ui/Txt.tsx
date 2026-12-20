import { Text, type TextProps, type TextStyle } from "react-native";
import { isArabicText, useLang } from "~/lib/i18n";
import { fonts, useColors, type Weight } from "./theme";

/**
 * Text in Zamil's fonts: Inter for Latin, IBM Plex Sans Arabic for Arabic
 * (chosen from the text itself, else the UI language), like the website.
 */
export function Txt({
  weight = 400,
  size = 15,
  color,
  muted,
  display,
  style,
  children,
  ...rest
}: TextProps & { weight?: Weight; size?: number; color?: string; muted?: boolean; display?: boolean }) {
  const c = useColors();
  const lang = useLang();
  const sample = typeof children === "string" ? children : Array.isArray(children) ? children.filter((x) => typeof x === "string").join("") : "";
  const arabic = sample ? isArabicText(sample) : lang === "ar";
  const family = display ? fonts.display : (arabic ? fonts.arabic : fonts.latin)[weight];
  const base: TextStyle = {
    fontFamily: family,
    fontSize: size,
    lineHeight: Math.round(size * (arabic ? 1.75 : 1.45)),
    color: color ?? (muted ? c.muted : c.text),
    ...(arabic ? { writingDirection: "rtl" } : {}),
  };
  return (
    <Text {...rest} maxFontSizeMultiplier={1.6} style={[base, style]}>
      {children}
    </Text>
  );
}
