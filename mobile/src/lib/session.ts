import * as SecureStore from "expo-secure-store";
import { API_BASE } from "./config";

/** Signed-in Pi account, as shown in the app. */
export interface Account {
  uid: string;
  username: string;
}

interface Stored {
  token: string;
  user: Account;
}

const KEY = "zamil-session";
let cache: Stored | null | undefined;

/** The session token lives in the Android Keystore (SecureStore), never in plain storage. */
export async function loadSession(): Promise<Stored | null> {
  if (cache !== undefined) return cache;
  // The emulator's mock server has no Pi sign-in: start signed in as a made-up user.
  if (API_BASE.startsWith("http://localhost:")) return (cache = { token: "test", user: { uid: "test", username: "tester" } });
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const s = raw ? (JSON.parse(raw) as Stored) : null;
    cache = s && s.token && s.user?.uid && !expired(s.token) ? s : null;
  } catch {
    cache = null;
  }
  return cache;
}

function expired(token: string): boolean {
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(globalThis.atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { exp?: number };
    return !payload.exp || payload.exp * 1000 < Date.now();
  } catch {
    return true;
  }
}

export function currentSession(): Stored | null {
  return cache ?? null;
}

export async function saveSession(token: string, user: Account) {
  cache = { token, user };
  await SecureStore.setItemAsync(KEY, JSON.stringify(cache));
}

/** Sign out here and revoke this token on the server. */
export async function clearSession() {
  const token = cache?.token;
  cache = null;
  await SecureStore.deleteItemAsync(KEY).catch(() => {});
  if (token) {
    void fetch(`${API_BASE}/api/pi/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  }
}

export function authHeader(): Record<string, string> {
  return cache?.token ? { Authorization: `Bearer ${cache.token}` } : {};
}

/** Exchange a Pi access token for our session (the server checks it with Pi). */
export async function loginWithAccessToken(accessToken: string): Promise<Account> {
  const res = await fetch(`${API_BASE}/api/pi/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken }),
  });
  const d = (await res.json().catch(() => ({}))) as { token?: string; user?: { uid: string; username: string | null }; error?: string };
  if (!res.ok || !d.token || !d.user) throw new Error(d.error ?? "login_failed");
  const user = { uid: d.user.uid, username: d.user.username ?? "Pioneer" };
  await saveSession(d.token, user);
  return user;
}
