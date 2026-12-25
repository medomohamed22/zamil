import { useEffect, useRef, useState } from "react";
import { Alert, I18nManager, Linking, View } from "react-native";
import { reloadAppAsync } from "expo";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import * as IntentLauncher from "expo-intent-launcher";
import * as Application from "expo-application";
import { API_BASE, APP_VERSION } from "~/lib/config";
import { kv } from "~/lib/kv";
import { tr, useLang, useLangStore, useT, type UILang } from "~/lib/i18n";
import { clearMediaCache } from "~/lib/media";
import { hapticsEnabled, setHapticsEnabled } from "~/native/haptics";
import { notificationsAllowed, askNotificationsOnce } from "~/native/notify";
import { applyScreenshotBlock, canUseBiometrics, lockEnabled, screenshotsBlocked, setLockEnabled } from "~/native/security";
import { VOICE_LANGS, voiceLang } from "~/native/speech";
import { useAuth } from "~/store/auth";
import { useChats } from "~/store/chats";
import { useMe } from "~/store/me";
import { clearAllChatsEverywhere } from "~/store/syncController";
import { Row, Screen, Section } from "~/ui/Screen";
import { Sheet, SheetItem, type SheetRef } from "~/ui/Sheet";
import { toast } from "~/ui/Toast";
import { useThemePref, type ThemePref } from "~/ui/theme";

const ADMIN = "medomohamed22";

export default function Settings() {
  const t = useT();
  const lang = useLang();
  const account = useAuth((s) => s.account);
  const me = useMe((s) => s.me);
  const memoryOn = useChats((s) => s.memoryOn);
  const memories = useChats((s) => s.memories.length);
  const theme = useThemePref();
  const [notif, setNotif] = useState(false);
  const [lock, setLock] = useState(lockEnabled());
  const [bio, setBio] = useState(false);
  const [noShots, setNoShots] = useState(screenshotsBlocked());
  const [haptics, setHaptics] = useState(hapticsEnabled());
  const [voice, setVoice] = useState(voiceLang());
  const themeSheet = useRef<SheetRef>(null);
  const langSheet = useRef<SheetRef>(null);
  const voiceSheet = useRef<SheetRef>(null);

  useEffect(() => {
    void notificationsAllowed().then(setNotif);
    void canUseBiometrics().then(setBio);
    void useMe.getState().refresh();
  }, []);

  const tierName = me ? ({ free: t("planFree"), weekly: "Weekly", plus: "Plus", pro: "Pro" } as Record<string, string>)[me.user.tier] : "";

  const setLang = (l: UILang) => {
    langSheet.current?.close();
    if (l === lang) return;
    useLangStore.getState().setLang(l);
    const needsRestart = I18nManager.isRTL !== (l === "ar");
    I18nManager.forceRTL(l === "ar");
    if (needsRestart) {
      Alert.alert(tr(l, "language"), l === "ar" ? "يعيد زميل تشغيل نفسه لتطبيق اتجاه العربية بالكامل." : "Zamil restarts to finish switching the layout direction.", [
        { text: l === "ar" ? "لاحقًا" : "Later", style: "cancel" },
        { text: l === "ar" ? "إعادة التشغيل" : "Restart now", onPress: () => void reloadAppAsync("language") },
      ]);
    }
  };

  return (
    <Screen title={t("settings")}>
      <Section title={t("account")}>
        <Row icon="key" label={account?.username ?? "—"} value={tierName} />
        <Row icon="sparkle" label={t("plansTitle")} onPress={() => router.push("/plans")} />
        <Row icon="link" label={lang === "ar" ? "التطبيقات المتصلة" : "Connected apps"} onPress={() => router.push("/apps")} last />
      </Section>

      <Section title={lang === "ar" ? "الذاكرة" : "Memory"}>
        <Row icon="brain" label={lang === "ar" ? "الذاكرة" : "Memory"} hint={lang === "ar" ? "يتذكر زميل ما يفيدك بين المحادثات" : "Zamil remembers useful things between chats"} toggle={memoryOn} onToggle={(v) => useChats.getState().setMemoryOn(v)} />
        <Row icon="list" label={lang === "ar" ? "إدارة الذكريات" : "Manage memories"} value={String(memories)} onPress={() => router.push("/memory")} last />
      </Section>

      <Section title={t("settingsApp")}>
        <Row
          icon="info"
          label={t("notifications")}
          hint={t("notificationsHint")}
          toggle={notif}
          onToggle={async (v) => {
            if (v && !(await notificationsAllowed())) {
              kv.remove("zamil-notif-asked");
              const ok = await askNotificationsOnce();
              setNotif(ok);
              if (!ok) await Linking.openSettings();
            } else {
              // Each kind can be switched off in Android's notification settings for Zamil.
              await IntentLauncher.startActivityAsync("android.settings.APP_NOTIFICATION_SETTINGS", {
                extra: { "android.provider.extra.APP_PACKAGE": Application.applicationId ?? "app.zamil.android" },
              }).catch(() => Linking.openSettings());
            }
          }}
        />
        <Row icon="mic" label={t("voiceLanguage")} value={VOICE_LANGS.find((v) => v.code === voice)?.label ?? voice} onPress={() => voiceSheet.current?.open()} />
        <Row icon="moon" label={t("theme")} value={t(theme.pref === "system" ? "themeSystem" : theme.pref === "dark" ? "themeDark" : "themeLight")} onPress={() => themeSheet.current?.open()} />
        <Row icon="globe" label={t("language")} value={lang === "ar" ? "العربية" : "English"} onPress={() => langSheet.current?.open()} />
        <Row
          icon="wave"
          label={t("hapticsOn")}
          toggle={haptics}
          onToggle={(v) => {
            setHapticsEnabled(v);
            setHaptics(v);
          }}
          last
        />
      </Section>

      <Section title={lang === "ar" ? "الأمان" : "Security"}>
        {bio && (
          <Row
            icon="key"
            label={t("biometricLock")}
            hint={t("biometricHint")}
            toggle={lock}
            onToggle={async (v) => {
              if (await setLockEnabled(v, t("unlock"))) setLock(v);
            }}
          />
        )}
        <Row
          icon="eye-off"
          label={t("blockScreenshots")}
          hint={t("blockScreenshotsHint")}
          toggle={noShots}
          onToggle={async (v) => {
            await applyScreenshotBlock(v);
            setNoShots(v);
          }}
          last
        />
      </Section>

      <Section title={t("storage")}>
        <Row
          icon="refresh"
          label={t("clearCache")}
          onPress={() => {
            clearMediaCache();
            toast(t("cacheCleared"));
          }}
        />
        <Row
          icon="trash"
          danger
          label={t("clearHistory")}
          onPress={() =>
            Alert.alert(lang === "ar" ? "مسح كل المحادثات" : "Delete all chats", lang === "ar" ? "سيتم حذفها من كل أجهزتك. لا يمكن التراجع." : "They'll be deleted on all your devices. This can't be undone.", [
              { text: t("cancel"), style: "cancel" },
              { text: lang === "ar" ? "مسح" : "Delete", style: "destructive", onPress: clearAllChatsEverywhere },
            ])
          }
          last
        />
      </Section>

      <Section>
        {account?.username === ADMIN && <Row icon="agents" label={lang === "ar" ? "لوحة الأدمن" : "Admin"} onPress={() => router.push("/admin")} />}
        <Row icon="book" label={t("terms")} onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/terms`)} />
        <Row icon="eye" label={t("privacy")} onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/privacy`)} />
        <Row icon="info" label={t("version")} value={`${APP_VERSION} (${Application.nativeBuildVersion ?? "1"})`} last />
      </Section>

      <Section>
        <Row
          icon="close"
          danger
          label={t("signOut")}
          onPress={() =>
            Alert.alert(t("signOut"), t("signOutConfirm"), [
              { text: t("cancel"), style: "cancel" },
              {
                text: t("signOut"),
                style: "destructive",
                onPress: () => {
                  router.dismissTo("/");
                  void useAuth.getState().signOut();
                },
              },
            ])
          }
          last
        />
      </Section>
      <View style={{ height: 8 }} />

      <Sheet ref={themeSheet}>
        {(["system", "light", "dark"] as ThemePref[]).map((p) => (
          <SheetItem
            key={p}
            icon={p === "dark" ? "moon" : p === "light" ? "sun" : "settings"}
            label={t(p === "system" ? "themeSystem" : p === "dark" ? "themeDark" : "themeLight")}
            selected={theme.pref === p}
            onPress={() => {
              theme.setPref(p);
              themeSheet.current?.close();
            }}
          />
        ))}
      </Sheet>
      <Sheet ref={langSheet}>
        <SheetItem icon="globe" label="العربية" selected={lang === "ar"} onPress={() => setLang("ar")} />
        <SheetItem icon="globe" label="English" selected={lang === "en"} onPress={() => setLang("en")} />
      </Sheet>
      <Sheet ref={voiceSheet}>
        {VOICE_LANGS.map((v) => (
          <SheetItem
            key={v.code}
            icon="mic"
            label={v.label}
            selected={voice === v.code}
            onPress={() => {
              kv.set("zamil-voice-lang", v.code);
              setVoice(v.code);
              voiceSheet.current?.close();
            }}
          />
        ))}
      </Sheet>
    </Screen>
  );
}
