import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { api } from "~/lib/api";
import { kv } from "~/lib/kv";
import { tr, useLangStore } from "~/lib/i18n";

/**
 * Notifications. Android channels let people switch each kind off in system
 * settings. "Reply ready" is shown by the app itself when a reply finishes
 * while Zamil is in the background; server pushes (FCM) need Firebase, which
 * is added later (google-services.json) — until then registration just skips.
 */
export const CHANNELS = {
  replies: { en: "Replies", ar: "الردود" },
  approvals: { en: "Approvals", ar: "الموافقات" },
  plan: { en: "Your plan", ar: "باقتك" },
  general: { en: "General", ar: "عام" },
} as const;

Notifications.setNotificationHandler({
  // In the app, the chat already shows the reply: no banner, no sound.
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function setupChannels() {
  if (Platform.OS !== "android") return;
  const lang = useLangStore.getState().lang;
  await Promise.all([
    Notifications.setNotificationChannelAsync("replies", { name: CHANNELS.replies[lang], importance: Notifications.AndroidImportance.DEFAULT }),
    Notifications.setNotificationChannelAsync("approvals", { name: CHANNELS.approvals[lang], importance: Notifications.AndroidImportance.HIGH, vibrationPattern: [0, 120, 80, 120] }),
    Notifications.setNotificationChannelAsync("plan", { name: CHANNELS.plan[lang], importance: Notifications.AndroidImportance.DEFAULT }),
    Notifications.setNotificationChannelAsync("general", { name: CHANNELS.general[lang], importance: Notifications.AndroidImportance.LOW }),
  ]).catch(() => {});
  await Notifications.setNotificationCategoryAsync("approval", [
    { identifier: "approve", buttonTitle: lang === "ar" ? "موافقة" : "Approve", options: { opensAppToForeground: true } },
    { identifier: "deny", buttonTitle: lang === "ar" ? "رفض" : "Reject", options: { opensAppToForeground: true } },
  ]).catch(() => {});
}

export async function notificationsAllowed(): Promise<boolean> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted;
}

/** Ask once, at a useful moment (after a first good reply), never at startup. */
export async function askNotificationsOnce(): Promise<boolean> {
  if (kv.get("zamil-notif-asked") === "1") return notificationsAllowed();
  kv.set("zamil-notif-asked", "1");
  const r = await Notifications.requestPermissionsAsync();
  if (r.granted) void registerPush();
  return r.granted;
}

/** A reply finished while the app was in the background: tell the user. */
export function replyFinished(chatId: string, title: string, text: string) {
  if (AppState.currentState === "active") return;
  if (kv.get("zamil-notif-replies") === "0") return;
  void Notifications.scheduleNotificationAsync({
    content: {
      title: title || "Zamil",
      body: text.replace(/[#*_`>[\]]/g, "").slice(0, 180) || "…",
      data: { chatId },
    },
    trigger: { channelId: "replies" } as Notifications.NotificationTriggerInput,
  }).catch(() => {});
}

/** Server pushes (Firebase): register this phone; skipped until Firebase is set up. */
export async function registerPush() {
  try {
    if (!(await notificationsAllowed())) return;
    const token = await Notifications.getDevicePushTokenAsync();
    if (!token?.data) return;
    if (kv.get("zamil-push-token") === token.data) return;
    await api("/api/app/devices", { token: token.data, platform: "android", lang: useLangStore.getState().lang });
    kv.set("zamil-push-token", token.data);
  } catch {
    // No Firebase yet (google-services.json not added): local notifications still work.
  }
}

export async function unregisterPush() {
  const token = kv.get("zamil-push-token");
  if (!token) return;
  kv.remove("zamil-push-token");
  await api("/api/app/devices", { token, remove: true }).catch(() => {});
}
