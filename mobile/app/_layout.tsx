import "~/lib/polyfills";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from "@expo-google-fonts/inter";
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from "@expo-google-fonts/ibm-plex-sans-arabic";
import { PlayfairDisplay_600SemiBold } from "@expo-google-fonts/playfair-display";
import { useAuth } from "~/store/auth";
import { flushSaves } from "~/store/chats";
import { useColors } from "~/ui/theme";
import { ToastHost } from "~/ui/Toast";
import { LockGate } from "~/screens/LockGate";
import { setupChannels } from "~/native/notify";
import { useNotificationRouting } from "~/native/notificationRouting";
import { useShareIntake } from "~/native/shareIntake";
import { StudioHost } from "~/native/studio";
import { useQuickActions } from "~/native/quickActions";

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

export default function RootLayout() {
  const c = useColors();
  const status = useAuth((s) => s.status);
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
    PlayfairDisplay_600SemiBold,
  });
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    void useAuth.getState().init().finally(() => setBooted(true));
    void setupChannels();
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") flushSaves();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.bg);
  }, [c.bg]);

  const ready = fontsLoaded && booted && status !== "loading";
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  useNotificationRouting();
  useShareIntake();
  useQuickActions();

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <BottomSheetModalProvider>
            <StatusBar style={c.dark ? "light" : "dark"} />
            <LockGate>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: c.bg },
                  animation: "slide_from_right",
                  animationDuration: 260,
                }}
              >
                <Stack.Screen name="index" options={{ animation: "fade" }} />
                <Stack.Screen name="voice" options={{ presentation: "fullScreenModal", animation: "fade_from_bottom" }} />
                <Stack.Screen name="studio" options={{ animation: "fade" }} />
                <Stack.Screen name="viewer" options={{ presentation: "transparentModal", animation: "fade" }} />
              </Stack>
            </LockGate>
            <StudioHost />
            <ToastHost />
          </BottomSheetModalProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
