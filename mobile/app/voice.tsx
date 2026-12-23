import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import * as Speech from "expo-speech";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { visibleText } from "@/lib/client/chatState";
import { detectSpeechLangCode } from "~/native/speechLang";
import { useLang, useT } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { keepSetup, micAllowed, nextSetup, recognizerOptions, resetSetups, speechErrorText } from "~/native/speech";
import { sendMessage } from "~/store/send";
import { useChats } from "~/store/chats";
import { IconButton } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { track } from "~/lib/track";

type Phase = "idle" | "listening" | "thinking" | "speaking";

/** Talk with Zamil: listen → send → read the answer aloud → listen again (Android's own speech engines). */
export default function VoiceScreen() {
  useEffect(() => track("voice"), []);
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const text = useRef("");
  const alive = useRef(true);
  const waitingFor = useRef<string | null>(null);
  const retrying = useRef(false);
  const level = useSharedValue(0);
  const breathe = useSharedValue(1);
  const sending = useChats((s) => s.sendingId !== null);
  const lastReply = useChats((s) => {
    const chat = s.chats.find((c) => c.id === s.activeId);
    const m = chat?.messages[chat.messages.length - 1];
    return m?.role === "agent" && !m.streaming ? m : null;
  });

  useSpeechRecognitionEvent("result", (e) => {
    text.current = e.results[0]?.transcript ?? "";
    setHeard(text.current);
    if (text.current) keepSetup();
  });
  useSpeechRecognitionEvent("volumechange", (e) => {
    level.value = withSpring(Math.max(0, Math.min(1, (e.value + 2) / 12)), { damping: 14 });
  });
  useSpeechRecognitionEvent("end", () => {
    if (!alive.current || retrying.current) return;
    level.value = withTiming(0);
    const said = text.current.trim();
    if (said) {
      waitingFor.current = lastReply?.id ?? "none";
      setPhase("thinking");
      haptic.send();
      void sendMessage(said);
    } else setPhase("idle");
  });
  useSpeechRecognitionEvent("error", (e) => {
    if (!alive.current || retrying.current) return;
    if (!text.current && nextSetup(e.error)) {
      retrying.current = true;
      setTimeout(() => alive.current && begin(), 350);
      return;
    }
    setPhase("idle");
    const msg = speechErrorText(e.error, lang);
    if (msg) setHeard(msg);
  });

  async function listen() {
    Speech.stop();
    if (!(await micAllowed())) {
      setHeard(t("micPermission"));
      return;
    }
    text.current = "";
    setHeard("");
    setPhase("listening");
    resetSetups();
    begin();
  }

  function begin() {
    retrying.current = false;
    try {
      ExpoSpeechRecognitionModule.start({ ...recognizerOptions(false), volumeChangeEventOptions: { enabled: true, intervalMillis: 80 } });
    } catch {
      setPhase("idle");
      setHeard(speechErrorText("unknown", lang) ?? "");
    }
  }

  useEffect(() => {
    alive.current = true;
    breathe.value = withRepeat(withTiming(1.06, { duration: 1400 }), -1, true);
    void listen();
    return () => {
      alive.current = false;
      ExpoSpeechRecognitionModule.abort();
      Speech.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new reply: read it aloud, then listen again.
  useEffect(() => {
    if (phase !== "thinking" || sending || !lastReply || lastReply.id === waitingFor.current) return;
    waitingFor.current = null;
    const say = visibleText(lastReply.text ?? "").replace(/[#*_`>|[\]()]/g, " ").replace(/https?:\/\/\S+/g, "").slice(0, 3000);
    setPhase("speaking");
    setHeard(say.slice(0, 220));
    Speech.speak(say, {
      language: detectSpeechLangCode(say),
      rate: 1.0,
      onDone: () => {
        if (alive.current) void listen();
      },
      onStopped: () => {
        if (alive.current) setPhase("idle");
      },
      onError: () => {
        if (alive.current) setPhase("idle");
      },
    });
  }, [phase, sending, lastReply]);

  // Failed or refused send: don't stay on "thinking".
  useEffect(() => {
    if (phase !== "thinking") return;
    const id = setTimeout(() => alive.current && setPhase("idle"), sending ? 150_000 : 4_000);
    return () => clearTimeout(id);
  }, [phase, sending]);

  const ring = useAnimatedStyle(() => ({ transform: [{ scale: (phase === "listening" ? 1 + level.value * 0.35 : breathe.value) }] }));
  const label = phase === "listening" ? t("listening") : phase === "thinking" ? t("thinking") : phase === "speaking" ? t("speaking") : t("tapToTalk");

  return (
    <View style={{ flex: 1, backgroundColor: "#000", paddingTop: insets.top, paddingBottom: insets.bottom + 24, alignItems: "center", justifyContent: "space-between" }}>
      <View style={{ alignSelf: "flex-end", padding: 8 }}>
        <IconButton name="close" label="Close" color="#fff" onPress={() => router.back()} />
      </View>
      <View style={{ alignItems: "center", gap: 28, paddingHorizontal: 28 }}>
        <Press
          onPress={() => {
            if (phase === "speaking") {
              Speech.stop();
              void listen();
            } else if (phase === "idle") void listen();
            else if (phase === "listening") ExpoSpeechRecognitionModule.stop();
          }}
          accessibilityLabel={label}
          scaleTo={0.94}
        >
          <Animated.View style={[{ width: 180, height: 180, borderRadius: 90, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" }, ring]}>
            <Icon name={phase === "speaking" ? "volume" : phase === "thinking" ? "sparkle" : "mic"} size={56} color="#000" />
          </Animated.View>
        </Press>
        <Txt size={20} weight={600} color="#fff">
          {label}
        </Txt>
        <Txt size={16} color="rgba(255,255,255,0.7)" style={{ textAlign: "center", minHeight: 60 }} numberOfLines={4}>
          {heard}
        </Txt>
      </View>
      <View style={{ height: 40 }} />
    </View>
  );
}
