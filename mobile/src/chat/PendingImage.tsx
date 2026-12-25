import { memo, useEffect, useMemo } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";
import { useT } from "~/lib/i18n";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

const STEP = 14;
const DOT = 2.1;

/** A sheet with a grid of round holes, as one path. */
function sheetPath(size: number): string {
  const n = Math.floor(size / STEP);
  const first = (size - (n - 1) * STEP) / 2;
  let d = `M0 0H${size}V${size}H0Z`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d += `M${first + x * STEP - DOT} ${first + y * STEP}a${DOT} ${DOT} 0 1 0 ${2 * DOT} 0a${DOT} ${DOT} 0 1 0 ${-2 * DOT} 0Z`;
  return d;
}

/** A soft spot of ink. Drawn once; only its place changes. */
const Spot = memo(function Spot({ size, color, id }: { size: number; color: string; id: string }) {
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={1} />
          <Stop offset="0.35" stopColor={color} stopOpacity={0.75} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
    </Svg>
  );
});

/**
 * While a picture is being made: a big square of dots with two soft spots wandering behind them, so the
 * dots darken and fade like a picture coming up. Light on the phone: everything is drawn once and only
 * the two spots move, without the app's own code taking part.
 */
export function PendingImage({ half = false }: { half?: boolean }) {
  const c = useColors();
  const t = useT();
  const { width } = useWindowDimensions();
  const full = Math.min(width - 32, 480);
  const size = Math.floor(half ? (full - 8) / 2 : full);
  const sheet = useMemo(() => sheetPath(size), [size]);
  const a = useSharedValue(0);
  const b = useSharedValue(0);
  useEffect(() => {
    const ease = Easing.inOut(Easing.sin);
    // Two rhythms that don't line up: the pattern never seems to repeat.
    a.value = withRepeat(withTiming(1, { duration: 3_400, easing: ease }), -1, true);
    b.value = withRepeat(withTiming(1, { duration: 4_700, easing: ease }), -1, true);
  }, [a, b]);
  const big = size * 0.78;
  const small = size * 0.58;
  const one = useAnimatedStyle(() => ({ transform: [{ translateX: (-0.16 + 0.55 * a.value) * size }, { translateY: (-0.12 + 0.5 * b.value) * size }, { scale: 0.9 + 0.2 * b.value }] }));
  const two = useAnimatedStyle(() => ({ transform: [{ translateX: (0.56 - 0.62 * b.value) * size }, { translateY: (0.55 - 0.45 * a.value) * size }, { scale: 1.1 - 0.2 * a.value }] }));
  const at = { position: "absolute", left: 0, top: 0 } as const;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("creatingImage")}
      style={{ direction: "ltr", width: size, height: size, borderRadius: radius.xxl, overflow: "hidden", backgroundColor: c.dark ? "#2e2e2e" : "#dedede" }}
    >
      <Animated.View style={[at, one]} renderToHardwareTextureAndroid>
        <Spot size={big} color={c.text} id="spotA" />
      </Animated.View>
      <Animated.View style={[at, two]} renderToHardwareTextureAndroid>
        <Spot size={small} color={c.text} id="spotB" />
      </Animated.View>
      <View style={at} renderToHardwareTextureAndroid>
        <Svg width={size} height={size}>
          <Path d={sheet} fill={c.surface2} fillRule="evenodd" />
        </Svg>
      </View>
      {/* Covers the hairline where the round corners cut the sheet. */}
      <View style={{ position: "absolute", inset: -1, borderWidth: 2.5, borderColor: c.surface2, borderRadius: radius.xxl + 1 }} />
      {!half && (
        <View style={{ position: "absolute", bottom: 14, alignSelf: "center", backgroundColor: c.bg, borderRadius: radius.full, paddingHorizontal: 16, paddingVertical: 6 }}>
          <Txt size={13.5} weight={600}>
            {t("creatingImage")}
          </Txt>
        </View>
      )}
    </View>
  );
}
