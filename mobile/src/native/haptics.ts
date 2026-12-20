import * as Haptics from "expo-haptics";
import { kv } from "~/lib/kv";

let enabled = kv.get("zamil-haptics") !== "0";
export function setHapticsEnabled(on: boolean) {
  enabled = on;
  kv.set("zamil-haptics", on ? "1" : "0");
}
export function hapticsEnabled() {
  return enabled;
}

/** Light tap (buttons), medium (send), success/warning (done, error). */
export const haptic = {
  tap: () => enabled && void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  send: () => enabled && void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  select: () => enabled && void Haptics.selectionAsync().catch(() => {}),
  success: () => enabled && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  warn: () => enabled && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
};
