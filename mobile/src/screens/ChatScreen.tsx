import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, useWindowDimensions, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { Drawer } from "react-native-drawer-layout";
import { router } from "expo-router";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import NetInfoOffline from "./OfflineBanner";
import type { ChatMessage } from "@/lib/agents";
import { nameFromMemories } from "@/lib/client/chatState";
import { welcomeKey } from "@/lib/welcome";
import { useLang, useT } from "~/lib/i18n";
import { ApprovalSheet } from "~/chat/ApprovalSheet";
import { Composer, type ComposerHandle } from "~/chat/Composer";
import { MessageRow } from "~/chat/MessageRow";
import { StartScreen } from "~/chat/StartScreen";
import { Welcome } from "~/chat/Welcome";
import { UsageRing } from "~/chat/UsageRing";
import { kv } from "~/lib/kv";
import { track } from "~/lib/track";
import { askNotificationsOnce } from "~/native/notify";
import { sendMessage } from "~/store/send";
import { useActiveChat, useChats } from "~/store/chats";
import { useAuth } from "~/store/auth";
import { useMe } from "~/store/me";
import { useUi } from "~/store/ui";
import { IconButton } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";
import { Sidebar } from "./Sidebar";

const WIDE = 840;

/** The main screen: chat (messages + composer) with the history drawer; two panes on tablets. */
export function ChatScreen() {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [drawer, setDrawer] = useState(false);
  const chat = useActiveChat();
  const sending = useChats((s) => s.sendingId !== null);
  const memories = useChats((s) => s.memories);
  const composer = useRef<ComposerHandle>(null);
  const list = useRef<FlashListRef<ChatMessage>>(null);
  const messages = chat?.messages ?? [];
  const projects = useChats((s) => s.projects);
  /** Who or what this chat belongs to, under its title. */
  const under = chat?.assistant?.name ?? projects.find((p) => p.id === chat?.projectId)?.name;
  const [showJump, setShowJump] = useState(false);
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(jumpTimer.current), []);

  // Back button: close the drawer first, then leave an open chat for a new one.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (drawer) {
        setDrawer(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [drawer]);

  // Usage (trial limit etc.) after each reply; notifications are offered after the first good one.
  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !sending) {
      void useMe.getState().refresh(true);
      const last = messages[messages.length - 1];
      if (last?.role === "agent" && !last.error && last.text) void askNotificationsOnce();
    }
    wasSending.current = sending;
  }, [sending, messages]);
  useEffect(() => {
    void useMe.getState().refresh();
    track("open");
  }, []);
  // Requests from other screens: "edit this image" from the viewer, files shared from other apps.
  const prefill = useUi((s) => s.prefill);
  useEffect(() => {
    if (prefill) composer.current?.prefill(prefill.text, prefill.hint);
  }, [prefill]);
  const shared = useUi((s) => s.shared);
  useEffect(() => {
    if (!shared) return;
    useChats.getState().setActive(null);
    if (shared.files.length) composer.current?.addFiles(shared.files);
    if (shared.text) composer.current?.setText(shared.text);
    useUi.getState().setShared(null);
  }, [shared]);

  // First visit: ask what Zamil is for (once per account, and never to someone who has chats).
  const uid = useAuth((s) => s.account?.uid);
  const cloud = useAuth((s) => s.cloud);
  const isEmpty = useChats((s) => s.memories.length === 0 && !s.chats.some((x) => x.messages.length > 0));
  const [welcomed, setWelcomed] = useState(() => !uid || kv.get(welcomeKey(uid)) !== null);
  const endWelcome = useCallback(() => {
    if (uid) kv.set(welcomeKey(uid), "1");
    setWelcomed(true);
  }, [uid]);
  useEffect(() => {
    if (!welcomed && !isEmpty) endWelcome();
  }, [welcomed, isEmpty, endWelcome]);
  const showWelcome = !welcomed && isEmpty && cloud !== "failed" && !chat?.assistant;

  const onEdit = useCallback((m: ChatMessage) => composer.current?.prefill(m.text ?? ""), []);
  const onSuggestion = useCallback((text: string) => void sendMessage(text), []);

  const header = (
    <View style={{ height: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4 }}>
      {!wide && <IconButton name="menu" label={t("menu")} onPress={() => setDrawer(true)} />}
      <View style={{ flex: 1, alignItems: wide ? "flex-start" : "center", paddingHorizontal: 8 }}>
        {chat?.title && messages.length ? (
          <>
            <Txt size={15.5} weight={600} numberOfLines={1} style={{ lineHeight: 24 }}>
              {chat.title}
            </Txt>
            {under && (
              <Press onPress={() => router.push(chat.assistant ? "/assistants" : "/projects")} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" }}>
                <Icon name={chat.assistant ? "agents" : "folder"} size={12} color={c.muted} />
                <Txt size={12} muted weight={500} numberOfLines={1} style={{ lineHeight: 18, flexShrink: 1 }}>
                  {under}
                </Txt>
              </Press>
            )}
          </>
        ) : (
          <Txt display size={23} numberOfLines={1}>
            Zamil
          </Txt>
        )}
      </View>
      <UsageRing />
      <IconButton name="compose" label={t("newChat")} onPress={() => useChats.getState().setActive(null)} disabled={!chat} />
    </View>
  );

  const body = (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }} keyboardVerticalOffset={0}>
      <View style={{ paddingTop: insets.top, borderBottomWidth: messages.length ? 1 : 0, borderColor: c.border }}>{header}</View>
      <NetInfoOffline />
      <View style={{ flex: 1 }}>
        {messages.length === 0 && showWelcome ? (
          cloud === "ready" && <Welcome name={nameFromMemories(memories)} onDone={endWelcome} />
        ) : messages.length === 0 ? (
          <StartScreen name={nameFromMemories(memories)} assistant={chat?.assistant} onPick={(text, hint) => composer.current?.prefill(text, hint)} />
        ) : (
          <FlashList
            ref={list}
            key={chat?.id}
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={({ item, index }) => <MessageRow message={item} isLast={index === messages.length - 1} onEdit={onEdit} onSuggestion={onSuggestion} />}
            contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 }}
            maintainVisibleContentPosition={{ startRenderingFromBottom: true, autoscrollToBottomThreshold: 0.2 }}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const away = contentSize.height - contentOffset.y - layoutMeasurement.height > 400;
              // Gone 3 seconds after the last movement, so it never covers the text being read.
              clearTimeout(jumpTimer.current);
              setShowJump(away);
              if (away) jumpTimer.current = setTimeout(() => setShowJump(false), 3_000);
            }}
            scrollEventThrottle={64}
          />
        )}
        {showJump && messages.length > 0 && (
          <Animated.View entering={FadeIn} exiting={FadeOut} style={{ position: "absolute", bottom: 16, alignSelf: "center" }}>
            <Press
              onPress={() => list.current?.scrollToEnd({ animated: true })}
              accessibilityRole="button"
              accessibilityLabel={t("jumpToLatest")}
              style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: c.dark ? c.surface2 : c.bg, borderWidth: 1, borderColor: c.border, elevation: 5, shadowColor: "#000" }}
            >
              <Icon name="arrow-down" size={20} color={c.text} />
            </Press>
          </Animated.View>
        )}
      </View>
      <View style={{ paddingBottom: insets.bottom, maxWidth: 820, width: "100%", alignSelf: "center" }}>
        <Composer ref={composer} />
      </View>
      <ApprovalSheet />
    </KeyboardAvoidingView>
  );

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg }}>
        <View style={{ width: 320, borderEndWidth: 1, borderColor: c.border }}>
          <Sidebar onClose={() => {}} />
        </View>
        <View style={{ flex: 1 }}>{body}</View>
      </View>
    );
  }
  return (
    <Drawer
      open={drawer}
      onOpen={() => setDrawer(true)}
      onClose={() => setDrawer(false)}
      drawerType="slide"
      swipeEdgeWidth={48}
      drawerStyle={{ width: Math.min(width * 0.84, 360), backgroundColor: c.bg }}
      overlayStyle={{ backgroundColor: c.overlay }}
      renderDrawerContent={() => <Sidebar onClose={() => setDrawer(false)} />}
    >
      {body}
    </Drawer>
  );
}
