import * as LocalAuthentication from "expo-local-authentication";
import * as ScreenCapture from "expo-screen-capture";
import { kv } from "~/lib/kv";

export const lockEnabled = () => kv.get("zamil-lock") === "1";

export async function canUseBiometrics(): Promise<boolean> {
  const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
  return hw && enrolled;
}

export async function setLockEnabled(on: boolean, prompt: string): Promise<boolean> {
  if (on) {
    if (!(await canUseBiometrics())) return false;
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: prompt });
    if (!r.success) return false;
  }
  kv.set("zamil-lock", on ? "1" : "0");
  return true;
}

export async function unlock(prompt: string): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, disableDeviceFallback: false });
  return r.success;
}

export const screenshotsBlocked = () => kv.get("zamil-no-screens") === "1";

export async function applyScreenshotBlock(on = screenshotsBlocked()) {
  kv.set("zamil-no-screens", on ? "1" : "0");
  if (on) await ScreenCapture.preventScreenCaptureAsync().catch(() => {});
  else await ScreenCapture.allowScreenCaptureAsync().catch(() => {});
}
