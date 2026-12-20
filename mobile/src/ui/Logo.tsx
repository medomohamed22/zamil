import { Image } from "expo-image";

/** The Zamil "Z" tile (same artwork as the website and the app icon). */
export function Logo({ size = 40 }: { size?: number }) {
  return <Image source={require("../../assets/logo.png")} style={{ width: size, height: size }} contentFit="contain" accessibilityLabel="Zamil" />;
}
