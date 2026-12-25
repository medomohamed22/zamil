import { useState } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { haptic } from "~/native/haptics";

/**
 * A pressable that shrinks a little when pressed (like the website's button press) with a light tap.
 * Plain on purpose: there are dozens on screen, and an animation engine behind each one made lists heavy.
 */
export function Press({
  style,
  scaleTo = 0.96,
  haptics = true,
  onPress,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle>; scaleTo?: number; haptics?: boolean }) {
  const [down, setDown] = useState(false);
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        setDown(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setDown(false);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptics) haptic.tap();
        onPress?.(e);
      }}
      style={down ? [style, { transform: [{ scale: scaleTo }], opacity: 0.75 }] : style}
    >
      {children}
    </Pressable>
  );
}
