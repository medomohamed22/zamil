"use client";

/**
 * Pi Network in the browser.
 *  - In Pi Browser: Pi.authenticate (username, payments, in_app_notifications).
 *  - In any other browser: Pi Sign-in (OAuth implicit flow via accounts.pinet.com),
 *    which gives identity only — payments need Pi Browser.
 * Our session token lives in localStorage (not a cookie: Pi Browser runs apps
 * in an iframe and iOS blocks its cookies).
 */

import { isBeta } from "@/lib/edition";

export interface PiPaymentDTO {
  identifier: string;
  user_uid: string;
  amount: number;
  transaction: null | { txid: string };
}

interface PiSdk {
  init: (o: { version: string; sandbox?: boolean }) => void | Promise<void>;
  authenticate: (
    scopes: string[],
    onIncompletePaymentFound: (p: PiPaymentDTO) => void,
  ) => Promise<{ accessToken: string; user: { uid: string; username?: string } }>;
  createPayment: (
    data: { amount: number; memo: string; metadata: Record<string, unknown> },
    callbacks: {
      onReadyForServerApproval: (paymentId: string) => void;
      onReadyForServerCompletion: (paymentId: string, txid: string) => void;
      onCancel: (paymentId: string) => void;
      onError: (error: Error, payment?: PiPaymentDTO) => void;
    },
  ) => void;
  signIn?: (o: { clientId: string; redirectUri: string; scopes?: string[]; state?: string }) => void;
  openShareDialog?: (title: string, message: string) => void;
  openUrlInSystemBrowser?: (url: string) => Promise<void>;
}

declare global {
  interface Window {
    Pi?: PiSdk;
  }
}

export interface PiAccount {
  uid: string;
  username: string;
}

export const SESSION_KEY = "zamil-pi-session";
const STATE_KEY = "zamil-pi-oauth-state";
const SDK_URL = "https://sdk.minepi.com/pi-sdk.js";

/* ------------------------------ Environment ------------------------------ */

/** True inside the Pi Browser (or the Pi Sandbox), where Pi.authenticate and payments work. */
export function inPiBrowser(): boolean {
  if (isBeta()) return false;
  if (typeof window === "undefined") return false;
  if (/PiBrowser/i.test(navigator.userAgent)) return true;
  // Pi Browser and the Sandbox load apps in an iframe from a Pi domain.
  const ref = document.referrer || "";
  return window.self !== window.top && /(minepi\.com|pinet\.com)/i.test(ref);
}

function sandboxMode(): boolean {
  return process.env.NEXT_PUBLIC_PI_SANDBOX === "true" || /sandbox\.minepi\.com/i.test(document.referrer || "");
}

let sdkPromise: Promise<PiSdk> | null = null;

/** Load pi-sdk.js once and call Pi.init. */
export function loadPiSdk(): Promise<PiSdk> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<PiSdk>((resolve, reject) => {
    const ready = async () => {
      const Pi = window.Pi;
      if (!Pi) return reject(new Error("Pi SDK unavailable"));
      try {
        await Pi.init({ version: "2.0", sandbox: sandboxMode() });
      } catch {
        // init may throw if already initialised.
      }
      resolve(Pi);
    };
    if (window.Pi) return void ready();
    const s = document.createElement("script");
    s.src = SDK_URL;
    s.async = true;
    s.onload = () => void ready();
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error("Pi SDK failed to load"));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

/* ------------------------------ Session ------------------------------ */

export function readSession(): { token: string; user: PiAccount } | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as { token?: string; user?: PiAccount };
    if (!s.token || !s.user?.uid) return null;
    // Our tokens carry their expiry; drop expired ones.
    const payload = JSON.parse(atob(s.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
    return { token: s.token, user: s.user };
  } catch {
    return null;
  }
}

function saveSession(token: string, user: PiAccount) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
  } catch {
    // Private mode: the session lasts for this page only.
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore.
  }
}

export function sessionToken(): string | null {
  return readSession()?.token ?? null;
}

/** Exchange a Pi access token for our session (server verifies it with /v2/me). */
export async function loginWithAccessToken(accessToken: string): Promise<PiAccount> {
  const res = await fetch("/api/pi/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken }),
  });
  const d = (await res.json().catch(() => ({}))) as { token?: string; user?: { uid: string; username: string | null }; error?: string };
  if (!res.ok || !d.token || !d.user) throw new Error(d.error ?? "login_failed");
  const user = { uid: d.user.uid, username: d.user.username ?? "Pioneer" };
  saveSession(d.token, user);
  return user;
}

/** Test edition: username and password. "change" = a first password, a new one must be chosen before going in. */
export async function betaSignIn(login: string, password: string, newPassword?: string): Promise<PiAccount | "change"> {
  const res = await fetch("/api/beta/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password, newPassword }) });
  const d = (await res.json().catch(() => ({}))) as { change?: boolean; token?: string; user?: PiAccount; error?: string };
  if (res.ok && d.change) return "change";
  if (!res.ok || !d.token || !d.user) throw new Error(d.error ?? "login_failed");
  saveSession(d.token, d.user);
  return d.user;
}

/* ------------------------------ Sign-in ------------------------------ */

/** Resolve a payment left unfinished (paid but not completed, or abandoned). */
async function resolveIncomplete(payment: PiPaymentDTO) {
  const token = sessionToken();
  if (!token) return;
  await fetch("/api/pi/incomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ paymentId: payment.identifier }),
  }).catch(() => {});
}

/** Pi Browser: authenticate (asks once for consent) and start our session. */
export async function signInInPiBrowser(): Promise<PiAccount> {
  const Pi = await loadPiSdk();
  let pending: PiPaymentDTO | null = null;
  const auth = await Pi.authenticate(["username", "payments", "in_app_notifications"], (p) => {
    pending = p;
  });
  const user = await loginWithAccessToken(auth.accessToken);
  if (pending) await resolveIncomplete(pending);
  return user;
}

/** Any other browser: Pi Sign-in (redirects to Pi, comes back to /signin/callback). */
export async function signInWithPiRedirect(): Promise<string | null> {
  const clientId = process.env.NEXT_PUBLIC_PI_CLIENT_ID;
  if (!clientId) return "not_configured";
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  const redirectUri = `${window.location.origin}/signin/callback`;
  try {
    const Pi = await loadPiSdk();
    if (Pi.signIn) {
      Pi.signIn({ clientId, redirectUri, scopes: ["username"], state });
      return null;
    }
  } catch {
    // Fall back to the plain OAuth URL.
  }
  const url = new URL("https://accounts.pinet.com/oauth/authorize");
  url.searchParams.set("response_type", "token");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "username");
  url.searchParams.set("state", state);
  window.location.assign(url.toString());
  return null;
}

/** /signin/callback: read the token from the URL fragment, check state, start our session. */
export async function finishPiRedirect(): Promise<PiAccount> {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  history.replaceState(null, "", window.location.pathname);
  if (!expected || params.get("state") !== expected) throw new Error("state_mismatch");
  const error = params.get("error");
  if (error) throw new Error(error);
  const token = params.get("access_token");
  if (!token) throw new Error("no_token");
  return loginWithAccessToken(token);
}

/* ------------------------------ Payments ------------------------------ */

export interface Quote {
  quoteId: string;
  item: string;
  amount: number;
  memo: string;
  expiresAt?: string;
}

export type PayResult =
  | { status: "completed"; item: string }
  | { status: "cancelled" }
  | { status: "error"; error: string };

async function api<T>(path: string, body: unknown): Promise<{ ok: boolean; data: T }> {
  const token = sessionToken();
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T };
}

export async function getQuote(item: string): Promise<Quote> {
  const { ok, data } = await api<Quote & { error?: string }>("/api/pi/quote", { item });
  if (!ok) throw new Error(data.error ?? "quote_failed");
  return data;
}

/** Buy a pass: lock a live price, then run the Pi payment flow (approve → sign → complete). */
export async function buyWithPi(quote: Quote): Promise<PayResult> {
  const Pi = await loadPiSdk();
  return new Promise<PayResult>((resolve) => {
    let settled = false;
    const done = (r: PayResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    Pi.createPayment(
      { amount: quote.amount, memo: quote.memo, metadata: { quoteId: quote.quoteId, item: quote.item } },
      {
        onReadyForServerApproval: (paymentId) => {
          void api<{ ok?: boolean; error?: string }>("/api/pi/approve", { paymentId }).then(({ data }) => {
            if (!data.ok) done({ status: "error", error: data.error ?? "approve_failed" });
          });
        },
        onReadyForServerCompletion: (paymentId, txid) => {
          void api<{ ok?: boolean; item?: string; error?: string }>("/api/pi/complete", { paymentId, txid }).then(({ data }) => {
            done(data.ok ? { status: "completed", item: data.item ?? quote.item } : { status: "error", error: data.error ?? "complete_failed" });
          });
        },
        onCancel: (paymentId) => {
          void api("/api/pi/cancel", { paymentId });
          done({ status: "cancelled" });
        },
        onError: (error, payment) => {
          if (payment) void resolveIncomplete(payment);
          done({ status: "error", error: error?.message ?? "payment_error" });
        },
      },
    );
  });
}

/** Native share sheet in Pi Browser; Web Share / clipboard elsewhere. */
export async function shareText(title: string, message: string): Promise<boolean> {
  if (inPiBrowser()) {
    try {
      const Pi = await loadPiSdk();
      if (Pi.openShareDialog) {
        Pi.openShareDialog(title, message);
        return true;
      }
    } catch {
      // Fall through.
    }
  }
  if (navigator.share) {
    try {
      await navigator.share({ title, text: message });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** Authorization header for our API (empty when signed out). */
export function piAuthHeader(): Record<string, string> {
  const token = sessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Open a sign-in page (e.g. Google, for connecting an app) outside Pi
 * Browser: Google refuses sign-in inside embedded browsers. Elsewhere, a new tab.
 */
export async function openExternal(url: string): Promise<void> {
  if (inPiBrowser()) {
    try {
      const pi = await loadPiSdk();
      if (pi.openUrlInSystemBrowser) {
        await pi.openUrlInSystemBrowser(url);
        return;
      }
    } catch {
      // Fall back to a normal link.
    }
  }
  const w = window.open(url, "_blank", "noopener");
  if (!w) window.location.href = url;
}
