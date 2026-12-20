import { useColorScheme } from "react-native";
import { create } from "zustand";
import { kv } from "~/lib/kv";

/** Same palette as the website (Tailwind black/white/neutral). */
const light = {
  bg: "#ffffff",
  text: "#000000",
  muted: "#737373", // neutral-500
  faint: "#a3a3a3", // neutral-400
  surface: "#fafafa", // neutral-50
  surface2: "#f5f5f5", // neutral-100
  border: "rgba(0,0,0,0.10)",
  borderStrong: "rgba(0,0,0,0.15)",
  invBg: "#000000",
  invText: "#ffffff",
  danger: "#dc2626",
  success: "#16a34a",
  overlay: "rgba(0,0,0,0.4)",
  codeBg: "#f5f5f5",
};
const dark: typeof light = {
  bg: "#000000",
  text: "#ffffff",
  muted: "#a3a3a3",
  faint: "#737373",
  surface: "#0a0a0a", // neutral-950
  surface2: "#171717", // neutral-900
  border: "rgba(255,255,255,0.15)",
  borderStrong: "rgba(255,255,255,0.20)",
  invBg: "#ffffff",
  invText: "#000000",
  danger: "#f87171",
  success: "#4ade80",
  overlay: "rgba(0,0,0,0.6)",
  codeBg: "#171717",
};
export type Colors = typeof light;

export type ThemePref = "system" | "light" | "dark";

interface ThemeState {
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

export const useThemePref = create<ThemeState>((set) => ({
  pref: (kv.get("zamil-theme") as ThemePref | null) ?? "system",
  setPref: (pref) => {
    kv.set("zamil-theme", pref);
    set({ pref });
  },
}));

export function useColors(): Colors & { dark: boolean } {
  const scheme = useColorScheme();
  const pref = useThemePref((s) => s.pref);
  const isDark = pref === "dark" || (pref === "system" && scheme === "dark");
  return { ...(isDark ? dark : light), dark: isDark };
}

export const radius = { sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, full: 999 };
export const space = (n: number) => n * 4;

/** Font families loaded in the root layout (same fonts as the website). */
export const fonts = {
  latin: { 400: "Inter_400Regular", 500: "Inter_500Medium", 600: "Inter_600SemiBold", 700: "Inter_700Bold" },
  arabic: {
    400: "IBMPlexSansArabic_400Regular",
    500: "IBMPlexSansArabic_500Medium",
    600: "IBMPlexSansArabic_600SemiBold",
    700: "IBMPlexSansArabic_700Bold",
  },
  display: "PlayfairDisplay_600SemiBold",
  mono: "monospace",
} as const;
export type Weight = 400 | 500 | 600 | 700;
